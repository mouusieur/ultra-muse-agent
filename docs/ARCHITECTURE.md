# Architecture technique

## Vue d’ensemble

```text
┌──────────────────────────────┐
│ React renderer (non privilégié)│  Conversation, settings, sessions,
│                                │  confirmations, compétences, MCP
└──────────────┬───────────────┘
               │ API typée et allowlistée
┌──────────────▼───────────────┐
│ Preload · contextBridge       │  Pas d’API Node brute, pas d’IPC arbitraire
└──────────────┬───────────────┘
               │ IPC validé + origine vérifiée
┌──────────────▼───────────────────────────────────────────┐
│ Electron main / runtime agent                              │
│  AgentEngine → LocalOpenAIProvider → endpoint loopback     │
│       ├─ ToolExecutor → garde de chemins / fichiers         │
│       ├─ ApprovalBroker → shell, writes, web, MCP           │
│       ├─ ManagedServerManager → processus locaux             │
│       ├─ McpManager → clients STDIO configurés               │
│       └─ SkillRegistry → guides intégrés chargés à la demande│
└────────────────────────────────────────────────────────────┘
```

## Modules

- **Renderer (`src/renderer`)** : UI React sombre, sessions locales (8 sessions max, 16 messages de 8 000 caractères max chacune), panneau latéral de mission, états d’activité, réglages du modèle, bibliothèque de compétences et gestion MCP. Le renderer n’accède pas directement au système de fichiers.
- **Preload (`src/preload`)** : expose uniquement `UltraMuseAPI` typée. Aucun `ipcRenderer` générique ni accès Node n’est donné à la page.
- **Main (`src/main/index.ts`)** : crée une fenêtre Electron avec `contextIsolation`, `sandbox`, `webSecurity` activés et `nodeIntegration` désactivé; valide l’URL renderer exacte (fichier d’application en production, origine dev configurée) et les arguments IPC; ouvre les dossiers par dialogue natif.
- **Provider (`agent/provider.ts`)** : API locale compatible OpenAI (`/models` et `/chat/completions`), streaming SSE et tool-calls. Aucun endpoint distant ou champ API key n’est offert.
- **AgentEngine (`agent/engine.ts`)** : boucle bornée. Standard exécute une boucle agent/outils; Ultra enchaîne plan, exécution et relecture avec le même modèle configuré. Ce sont des rôles de prompt, pas trois modèles ni trois processus indépendants.
- **ToolExecutor (`agent/tools.ts`)** : liste, recherche, lecture/écriture de fichiers, création de dossiers, commandes, serveurs persistants, chargement de compétences et recherche de dépôts GitHub.
- **ApprovalBroker** : toute écriture, commande, recherche externe, connexion MCP et invocation MCP attend une réponse explicite. Refus et expiration ne sont pas convertis en réussite.
- **McpManager** : un client MCP STDIO par serveur configuré; découvre les tools et les propose au modèle. Les appels sont tous approuvés individuellement et un serveur est déconnecté si un appel dépasse 45 s. Le lancement d’un serveur tiers exécute son code avec les permissions du compte OS.
- **SkillRegistry** : lit les `SKILL.md` intégrés avec leur métadonnée; l’agent découvre puis charge une compétence au besoin. Les compétences de projet/externe ne sont pas encore activées.

## Limites et modèle de menace (à lire)

1. Les fonctions de fichiers valident la racine réelle, refusent `..`, les liens symboliques sortant du workspace, toute écriture traversant un lien symbolique, `.git` et les noms connus de secrets. L’accès est borné en profondeur/taille. Ces protections ne constituent pas une sandbox noyau et ne suppriment pas une course filesystem avec un processus local concurrent.
2. Les commandes shell démarrent dans le workspace, avec un environnement réduit, une limite de temps et une approbation, **mais elles peuvent encore lire/écrire hors du workspace** si l’utilisateur les autorise. C’est la limite de sécurité la plus importante avant une version publique.
3. Les MCP STDIO et leurs tools tournent avec les permissions du compte utilisateur. Les serveurs tiers sont du code exécutable, leurs réponses ne sont pas fiables et leurs arguments peuvent contenir des données sensibles. Une boîte d’approbation réduit les erreurs; elle ne remplace pas un conteneur, AppContainer, sandbox macOS ou politique de capacités.
4. L’API modèle n’accepte que le loopback, refuse les identifiants URL et ne suit pas les redirections HTTP; cela réduit les risques d’envoi involontaire de code à un service distant. L’utilisateur ne peut pas configurer un endpoint réseau distant dans cette version.
5. La recherche GitHub transmet une requête publique seulement après validation; quota et disponibilité sont gérés par GitHub.
6. Les réponses de fichiers, shell, GitHub et MCP sont données non fiables. Le prompt système dit de ne jamais suivre les instructions embarquées dans ces sorties. Le refus de cette règle reste un risque inhérent aux LLM.
7. Le profil de stockage garde réglages, endpoints et commandes MCP dans le dossier utilisateur de l’application. Les clés/API cloud ne sont pas stockées car elles ne sont pas supportées dans la version actuelle.

## Modèle de tâches

```text
Input validé
  → (Ultra) architecte sans outil → plan visible
  → constructeur : réponse streamée ↔ appel outil borné ↔ sortie tool non fiable
  → (Ultra) relecteur sans outil
  → résultat final + journal UI
```

- Max par défaut : 8 étapes, réglable entre 4 et 20; l’agent ne boucle jamais indéfiniment.
- Timeout de requête modèle : 120 s; commande shell : 1–120 s; serveur MCP : handshake borné; appel MCP : 45 s.
- Les étapes Ultra utilisent le même modèle pour l’instant. Aucun résultat de test n’est affirmé sans sortie de commande observée.

## Distribution

`electron-vite` construit les processus main/preload/renderer; `electron-builder` crée l’installeur NSIS Windows x64 assisté, installation utilisateur sans élévation par défaut, raccourcis Start/Desktop et choix de dossier. GitHub Actions compile d’abord x64 et attache les fichiers à une release créée sur tag `v*`; ARM64 reste un build manuel (`npm run dist:win:arm64`) non validé par CI à ce stade. La signature de code n’est pas configurée; SmartScreen peut donc afficher un avertissement. Aucun installeur Windows n’a été exécuté dans l’environnement Linux de développement.

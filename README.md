# Ultra Muse Agent

<p align="right"><img src="assets/icon.png" alt="Icône Ultra Muse Agent" width="112"></p>

**Un atelier de travail local-first pour planifier, construire et vérifier dans vos projets.**
Interface sombre, tâches visibles, outils concrets et confirmation avant les actions sensibles.

> **État : alpha technique** — la préversion [`v0.1.0-alpha.2`](https://github.com/mouusieur/ultra-muse-agent/releases/tag/v0.1.0-alpha.2) est publiée avec un installeur NSIS Windows x64. La précédente `v0.1.0-alpha.1` avait échoué à la publication; le workflow corrigé a depuis passé le packaging et la publication. Le binaire n’est pas signé et n’a pas été installé/lancé sur une VM Windows propre. Ne présentez pas cette version comme un agent « illimité » ou prêt pour une exécution autonome sans supervision.

[![Build desktop](https://github.com/mouusieur/ultra-muse-agent/actions/workflows/build.yml/badge.svg)](https://github.com/mouusieur/ultra-muse-agent/actions/workflows/build.yml) · [Téléchargements](https://github.com/mouusieur/ultra-muse-agent/releases) · [Plan produit](docs/PLAN-PRODUIT.md) · [Recherche](docs/RECHERCHE.md) · [Architecture & sécurité](docs/ARCHITECTURE.md)

## Présentation

Ultra Muse est une application de bureau pour travailler dans un dossier que vous choisissez : demander un plan, inspecter des fichiers, produire des changements, lancer une commande ou un serveur, puis voir ce que l’agent a réellement fait.

- **Local d’abord :** Ollama, LM Studio, llama.cpp ou un autre endpoint OpenAI-compatible sur `localhost` — sans clé API pour l’inférence locale.
- **Standard ou Ultra :** boucle directe, ou architecte → constructeur → relecture avec un nombre d’étapes réglable et borné.
- **Fichiers & commandes :** lecture/recherche/création/écriture, création de dossiers, tests, commandes et serveurs locaux.
- **Contrôle visible :** demande d’accord avant écriture, shell, serveur, recherche GitHub et chaque appel MCP.
- **Compétences intégrées :** cinq guides au format Agent Skills, chargés à la demande.
- **MCP STDIO :** ajoutez un serveur local, inspectez ses outils, puis connectez-le et autorisez les appels un par un.
- **UI de travail :** jusqu’à 8 sessions récentes stockées localement (messages bornés), conversation Markdown, activité et panneau de mission.

### Télécharger

**[Télécharger Ultra Muse Agent v0.1.0-alpha.2 pour Windows x64 (.exe)](https://github.com/mouusieur/ultra-muse-agent/releases/download/v0.1.0-alpha.2/Ultra-Muse-Agent-0.1.0-win-x64.exe)** · [Notes de version et autres téléchargements](https://github.com/mouusieur/ultra-muse-agent/releases)

Cette préversion a été publiée après réussite de la CI Windows x64 et du job de publication GitHub Release. L’installeur n’est pas signé faute de certificat; Windows SmartScreen peut afficher un avertissement. L’installation et le lancement restent à vérifier sur une VM Windows propre.

## Modèles gratuits sans clé : ce qui est réellement garanti

Les serveurs **locaux** évitent une clé d’API et une facture par requête. Ils ne sont pas « gratuits » au sens du matériel : vitesse, qualité, taille de contexte et consommation dépendent de votre ordinateur. Ultra Muse ne télécharge ni ne livre de poids de modèles.

| Moteur local | Endpoint par défaut | Notes |
|---|---|---|
| [Ollama](https://docs.ollama.com/api/authentication) | `http://127.0.0.1:11434/v1` | L’API locale ne requiert pas d’authentification; les offres cloud sont distinctes. |
| [LM Studio](https://lmstudio.ai/docs/developer/openai-compat) | `http://127.0.0.1:1234/v1` | API locale compatible OpenAI; le serveur peut aussi être configuré pour exiger un token. |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) | `http://127.0.0.1:8080/v1` | Inférence locale GGUF; tool-calling dépend du modèle/template et de la version. |
| Endpoint local personnalisé | Loopback seulement | `localhost`, `127.0.0.1` ou `::1`; aucun endpoint distant n’est accepté dans cette version. |

Les offres cloud « gratuites » changent de modèles, quotas, conditions et disponibilité : aucune n’est codée comme fournisseur illimité. La recherche GitHub publique sans clé est incluse, mais soumise aux limites de l’API. Le prototype recherche des **dépôts**, pas tout le code GitHub ni tout le web. Une recherche web générale peut être ajoutée via un serveur MCP choisi par l’utilisateur; elle demandera une approbation.

## Démarrer en développement

### Prérequis

- Node.js **22.12 ou plus récent** et npm.
- Un runtime local (par exemple Ollama, LM Studio ou llama.cpp) et un modèle compatible avec les appels d’outils.
- Git et un workspace de test sans données sensibles.

```bash
npm ci
npm run dev
```

Dans Ultra Muse, choisissez un workspace, ouvrez **Réglages → Moteur de modèle**, sélectionnez le runtime, testez la connexion et choisissez un modèle. Les modèles ne sont pas fournis avec l’application.

Pour lancer l’aperçu UI navigateur sans runtime Electron :

```bash
npm run preview:ui
```

Cet aperçu utilise une API factice : il ne peut pas exécuter de missions réelles.

### Construire l’installeur Windows `.exe`

Sur Windows x64 avec Node 22 :

```powershell
npm ci
npm test
npm run dist:win
```

Le script produit l’installeur x64. Un script expérimental distinct est disponible pour Windows ARM64 (`npm run dist:win:arm64`), non encore validé par la CI. Les artefacts NSIS sont écrits dans `release/`. L’assistant d’installation permet de choisir un dossier, installe par utilisateur et crée les raccourcis Menu Démarrer/Bureau. Les animations de produit vivent dans l’application; l’installateur utilise l’assistant NSIS standard. La CI Windows publie aussi un artefact de build pour les commits de branche; un tag `v*` crée une GitHub Release avec les `.exe`.

Autres plateformes, lorsque testées localement : `npm run dist:linux` et `npm run dist` sur macOS.

## Sécurité — lire avant d’autoriser

Les outils de fichiers sont confinés au workspace sélectionné, refusent `..`, les symlinks sortants et les écritures qui passent par un symlink, `.git` et des noms connus de fichiers secrets. Les appels shell démarrent dans ce workspace, ont un délai borné et héritent d’un environnement réduit.

**Cependant, il n’y a pas encore de sandbox OS pour le shell ni les serveurs MCP.** Une commande ou un MCP approuvé peut agir avec les permissions de votre compte et accéder à d’autres dossiers. Une confirmation n’est pas une barrière technique. N’autorisez que les commandes et extensions dont vous comprenez l’effet, et utilisez un compte/projet de test sans secrets.

Consultez [l’architecture et le modèle de menace](docs/ARCHITECTURE.md) avant d’utiliser les commandes/MCP. L’isolation système, les diffs/rollback, le sandboxing MCP distant et la signature des releases sont des étapes bloquantes avant une diffusion grand public.

## Compétences

Les compétences intégrées sont sous `skills/built-in/` : planification, revue, design front-end, audit sécurité et vérification. Elles ne téléchargent pas de scripts tiers. La spécification Agent Skills est documentée dans la [recherche](docs/RECHERCHE.md). Les compétences externes ne sont pas importées automatiquement.

## Tests et qualité

```bash
npm test
npm run typecheck
npm run build
```

Le journal de vérification et les scores honnêtes de cette alpha sont dans [docs/QUALITY-LOG.md](docs/QUALITY-LOG.md). La release `v0.1.0-alpha.2` a passé tests, build, packaging NSIS x64 et publication dans GitHub Actions; l’installation et le lancement restent à valider sur VM Windows propre. Le binaire n’est pas signé.

## Feuille de route & prompt maître

- [Plan produit et étapes de sécurité](docs/PLAN-PRODUIT.md)
- [Prompt maître réécrit](docs/PROMPT-AGENT-ULTRA.md)
- [Recherche et références vérifiées](docs/RECHERCHE.md)
- [Architecture technique](docs/ARCHITECTURE.md)
- [Journal d’auto-évaluation](docs/QUALITY-LOG.md)

## Licence

MIT. Voir [LICENSE](LICENSE). Les licences des modèles, runtimes et serveurs MCP installés par l’utilisateur restent celles de leurs auteurs.

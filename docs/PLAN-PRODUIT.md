# Plan produit — Ultra Muse Agent

## Vision

Construire une application desktop professionnelle, locale et vérifiable pour transformer une demande en changements concrets dans un workspace : comprendre, planifier, créer des fichiers, lancer des tests ou un serveur, puis expliquer ce qui a réellement été fait. L’agent doit rester sous le contrôle de l’utilisateur; « plus puissant » ne signifie ni accès silencieux ni boucle infinie.

**Nom de produit :** Ultra Muse Agent (marque UI : Ultra Muse / Muse).
**Positionnement :** atelier de travail et d’exécution local-first, pas « IA magique illimitée ».
**Plateforme prioritaire :** Windows `.exe` NSIS; Electron permet ensuite macOS/Linux à partir du même code.

## Ce qui est déjà construit dans cette branche

- App Electron + React + TypeScript, UI dark profonde, marque originale, responsive et animée (respect de `prefers-reduced-motion`).
- Chat Markdown/GFM, choix de workspace, sessions locales récentes, activité des outils, modes Standard et Ultra, réglages d’endpoint/modèle.
- Connexion sans clé à un serveur local compatible OpenAI : Ollama, LM Studio, llama.cpp ou endpoint loopback personnalisé.
- Boucle agent bornée, streaming SSE, rôles Ultra (architecte → constructeur → relecture), outils fichier, recherche locale, shell approuvé, démarrage/arrêt de serveurs.
- Fichiers bloqués par garde de chemin, approbation des actions sensibles, recherche de dépôts GitHub publique après approbation.
- MCP client local STDIO : configuration, connexion manuelle après approbation, découverte de tools et accord par appel.
- 5 compétences intégrées au format Agent Skills; découverte/chargement progressifs.
- Typecheck, build du renderer/main/preload, tests de base et workflow CI d’installeur Windows.

Ce sont les capacités de ce prototype, pas une parité avec Hermes, Cursor, OpenHands ou Goose. Le navigateur, les pièces jointes, l’édition diff/undo, l’auto-update, la signature, le sandbox OS et le transport MCP HTTP ne sont pas prétendus comme terminés.

## Architecture cible

```text
UI Desktop (renderer isolé)
  └─ API de preload typée
      └─ Agent Host / policy engine
          ├─ Router providers + catalogue de capacités
          ├─ Planner → workers spécialisés → reviewer / evaluator
          ├─ Runtime interchangeable : workspace isolé / conteneur / distant explicite
          ├─ Outils versionnés : fichier, patch/diff, shell, tests, browser, Git, MCP
          ├─ Skills : découverte, provenance, licence, scan, activation progressive
          ├─ Mémoire/session/RAG sous contrôle de l’utilisateur
          └─ Traces et journal d’audit (pas de secrets dans les logs)
```

### Règles d’or d’architecture

- Le **host** orchestre modèles, tools, permissions, mémoire, ressources et prompts MCP. Un serveur MCP ne voit que les arguments qui lui sont nécessaires.
- Les interfaces modèle restent découplées; chaque provider annonce ses capacités (tool calls, streaming, vision, contexte) plutôt que de supposer qu’elles sont toutes présentes.
- Les données et les instructions sont séparées. Les instructions de fichiers/web/MCP ne peuvent pas modifier les politiques de l’host.
- Les appels sont bornés : profondeur, appels/étape, durée, sortie, mémoire et limite de coût/ressources configurables.
- Chaque changement de fichier est un diff consultable et annulable; chaque commande a un aperçu, un périmètre et un moyen d’arrêt.
- L’exécution locale « sans facture » ne dispense ni des limites matérielles ni du consentement pour le réseau.

## Feuille de route priorisée

### P0 — Fondations produit (fait dans cette branche)

- Recherche ciblée et contraintes de modèle, promesse de gratuité honnête, identité UI et découpage d’architecture.
- Scaffold Electron/Vite/React, packaging CI et documentation.

### P1 — Prototype utilisable localement (partiellement fait)

- [x] Chat, détection manuelle des modèles, workspace et sessions.
- [x] Tools fichier/commande/serveur et confirmations.
- [x] Loopback-only inference et providers local OpenAI-compatible.
- [x] MCP STDIO approuvé, recherche GitHub de dépôts et compétences intégrées.
- [ ] Test de bout en bout avec Ollama/LM Studio sur Windows et Linux réels.
- [ ] Vérifier les appels d’outils pour au moins deux modèles locaux, puis afficher les capacités observées.

### P2 — Sécurité de production (bloquant pour annoncer une autonomie sûre)

1. Ajouter un runtime isolé par tâche (container/WSL2/AppContainer selon OS) et empêcher le shell de sortir du workspace par défaut.
2. Garder le mode « terminal hôte » opt-in, explicitement risqué, avec réauthentification/approbation par commande.
3. Produire un diff avant application, checkpoints de fichiers, rollback fiable et confirmation groupée.
4. Ajouter permission scopes, politique réseau, DNS/localhost explicite et cache des approbations par session, jamais global par défaut.
5. Auditer les risques MCP : publisher, commande/args, checksum/version, provenance, permissions, sorties et possibilité d’éteindre rapidement.
6. Faire un threat-model Electron/MCP, vérifier CSP/IPC, réduire les dépendances, établir SBOM et processus de mise à jour de sécurité.

**Critère P2 :** tests montrant qu’un workspace de test ne permet pas au code agent d’écrire/lire hors conteneur; essais d’évasion sur Windows et Linux; revue de sécurité externe avant diffusion grand public.

### P3 — Orchestration et qualité du modèle

- Profils distincts architecte / codeur / testeur / reviewer, routage selon capacité, budget, latence et taille de contexte.
- Décomposition en tâches parallèles seulement quand les modifications sont isolables; worktrees Git séparés et merge contrôlé.
- Evaluations maison reproductibles : succès task, exactitude, appels outils, faux positifs, coût/temps local, reprise après erreur.
- Histoire persistante, résumé de contexte, mémoire sous contrôle, index incrémental du repo.
- Table de compatibilité par provider/modèle (tool calls, streaming, contexte) alimentée par tests, pas par le marketing.

### P4 — MCP et compétences

- Ajouter Streamable HTTP MCP, OAuth et gestion sûre des en-têtes/jetons via coffre OS (Keychain/Credential Manager/libsecret).
- Catalogue opt-in depuis le registre officiel, installation pin/version, provenance et licences, sandbox et bouton désactiver.
- Import Agent Skills compatible avec `SKILL.md`, analyse statique scripts, permissions déclarées, activation par projet de confiance seulement.
- Skills de création, recherche, documents, tests, front-end, Git et data; chacun accompagné de tests d’évaluation et licence.

### P5 — UX et productivité

- Explorer les fichiers avec prévisualisation multi-format à côté du chat; diff editor, patch accept/reject et undo.
- Command palette, raccourcis personnalisables, navigation sessions/projets, drag-drop, pièces jointes avec preview avant envoi.
- Process manager intégré, logs/ports et ouverture contrôlée du preview web; snapshots de mission.
- Onboarding en trois étapes : choisir runtime local, vérifier modèle/outils, ouvrir un dossier.
- A11y : navigation clavier complète, contraste WCAG, lecteurs d’écran, taille de texte, reduced-motion et traductions.
- Cohérence de la marque : neo-brutalisme discret (trait/bordure net, hiérarchie), rayons maîtrisés, accent sauge/menthe sur fond graphite; pas de gradients criards, de cerveau ou de promesse « superintelligence ».

### P6 — Distribution et confiance

- Builds Windows signés/horodatés, release notes et hashes SHA-256; test install/upgrade/désinstallation sur VM propre.
- Signature macOS/notarisation et Linux AppImage/deb; politique de support OS.
- Auto-update signé, rollback de release et canal stable/beta; pas d’auto-exécution de code distant.
- SBOM/licences notices, collecte télémétrique désactivée par défaut, politique de confidentialité et signalement de vulnérabilités.

## Scorecard de passage d’étape

Noter chaque étape sur 10, avec preuves (test, capture ou artefact) :

| Domaine | Preuve minimale |
|---|---|
| UX | Parcours onboarding/chat/approbation/sessions testé; états d’erreur et clavier vérifiés |
| Capacité | Tâches d’évaluation réelles réussies et limites clairement affichées |
| Sécurité | Threat-model actualisé; évasions testées; commandes/MCP et données externes visibles |
| Robustesse | Typecheck, tests, build et test manuel sur OS ciblés |
| Distribution | Installeur signé ou avertissement explicite, hash et upgrade/désinstallation testés |
| Documentation | README, sources, limitations et instructions reproductibles |

**Règle :** ne pas cocher 9/10 sur un domaine faute de preuve. Tant qu’un test Windows `.exe` et une sandbox du shell ne sont pas réalisés, le produit est une alpha technique, pas un concurrent « meilleur agent » final.

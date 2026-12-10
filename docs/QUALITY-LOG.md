# Journal d’auto-évaluation

## Itération 1 — cadrage & premier socle

- Constat : le dépôt initial ne contenait qu’un `README.md`; l’installateur et le runtime agent n’existaient pas.
- Recherche ciblée : Hermes Desktop, Goose, OpenHands, MCP, Agent Skills, Ollama, LM Studio, llama.cpp, Electron Security et NSIS.
- Décision : le seul mode « sans clé / sans quota API » défendable comme promesse est l’inférence locale. Pas de scraping exhaustif ni d’API cloud gratuite codée en dur.
- Livré : shell desktop, provider loopback, tâches bornées, rôles Ultra, outils workspace, confirmations, MCP STDIO, compétences, recherche GitHub publique, UI et workflow Windows.

## Itération 2 — revue sécurité/robustesse

Problèmes relevés puis corrigés :

- Les endpoints modèles sont restreints au loopback, les requêtes ne suivent pas les redirections et ne sont pas mises en cache.
- L’IPC n’accepte que l’origine Vite configurée en développement ou le `index.html` renderer exact du paquet.
- Le chemin workspace résout les liens symboliques pour la lecture, refuse leurs sorties et refuse les écritures qui traversent un symlink; `.git` et noms de secrets sont filtrés côté outils fichier.
- Le shell n’hérite que d’un environnement réduit, a une durée maximale, démarre dans le workspace et attend une approbation.
- Les tools MCP demandent une approbation individuellement; leur handshake et leurs appels sont bornés.
- Les sorties d’outils sont traitées comme non fiables; les résultats et approbations sont visibles.
- Les sessions récentes sont persistées localement (8 × 16 messages maximum, texte borné); le markdown d’agent est rendu sans HTML brut.
- Le premier runner Windows a révélé une différence de chemin 8.3 (`RUNNER~1` / `runneradmin`) dans une assertion de test; les fixtures comparent maintenant les chemins canonisés via `realpath`.
- Les actions GitHub externes du workflow sont épinglées sur leurs SHA de release (checkout, setup-node, upload/download artifact).
- Les dépendances de test ont été actualisées après `npm audit`; les vulnérabilités restantes de la chaîne electron-builder sont des dépendances de build, à réévaluer avant distribution.

## Preuves exécutées dans cet environnement

- `npm test` — 12 tests passés dans 4 fichiers (endpoints loopback/redirect, garde de chemins/symlinks, validation IPC renderer et bornes des sessions).
- `npm run typecheck` — passé.
- `npm run build` — passé pour les artefacts Electron/Vite (main, preload, renderer).
- `npm run preview:ui` — serveur Vite actif sur le port 4173; un `curl` local a reçu HTTP 200. Aucun Chromium/Firefox n’est installé ici : l’interface n’a pas été inspectée visuellement dans cette session.
- `npm audit --omit=dev` — 0 vulnérabilité dans l’arbre de dépendances runtime. L’audit complet signale encore 12 vulnérabilités dans la chaîne de build Electron (11 modérées, 1 élevée); aucune mise à jour majeure forcée n’a été appliquée.
- Première CI Windows : un test de chemin échouait à cause de l’alias 8.3; correction appliquée et tests Windows passés. Une seconde tentative a encore échoué au packaging multi-architecture; les logs détaillés sont hébergés hors des domaines accessibles depuis ce sandbox, donc la cause exacte reste inconnue.
- CI Windows x64 isolée, run [48661730687](https://github.com/mouusieur/ultra-muse-agent/actions/runs/48661730687) : tests, build desktop, packaging NSIS x64 et upload d’artefact réussis. L’artefact Actions est temporaire (14 jours), non signé et pas encore une GitHub Release.
- Le tag `v0.1.0-alpha.1` a généré le `.exe`, mais son job `publish-release` a échoué; aucun Release permanent n’a été créé. Les logs détaillés n’étant pas accessibles depuis ce sandbox, la cause racine n’est pas affirmée. La PR #3 a déplacé la publication sur Ubuntu et fourni explicitement `GH_REPO`/`--repo`; cette correction a été validée par le tag `v0.1.0-alpha.2` (détails ci-dessous).
- Non exécuté localement : démarrage Electron natif ni installation/lancement du `.exe` sur VM Windows propre; l’environnement local est Linux.

## Itération 3 — publication de la préversion

- La PR [#3](https://github.com/mouusieur/ultra-muse-agent/pull/3) a été fusionnée dans `main` (`bdc8aa5`). Les checks de pull request ont passé tests, build et packaging Windows x64.
- Le tag inédit `v0.1.0-alpha.2` a exécuté le workflow [48667506508](https://github.com/mouusieur/ultra-muse-agent/actions/runs/48667506508) avec succès : tests, build, packaging NSIS x64, transfert de l’artefact, puis publication de la GitHub Release.
- Release publique de préversion : [v0.1.0-alpha.2](https://github.com/mouusieur/ultra-muse-agent/releases/tag/v0.1.0-alpha.2). Pièce jointe vérifiée : `Ultra-Muse-Agent-0.1.0-win-x64.exe` (126 471 032 octets).
- **Score du pipeline de publication : 9/10.** La chaîne tag → build Windows → Release et le téléchargement permanent sont confirmés. L’évaluation globale de distribution reste à 8/10 tant que l’installation/lancement sur VM propre et la signature ne sont pas vérifiés.

## Score actuel — alpha de cette branche, pas release finale

| Domaine | Score provisoire | Pourquoi / prochaine preuve |
|---|---:|---|
| UX/UI | 7.5/10 | Direction visuelle cohérente, responsive et états de session; pas de navigateur graphique pour une revue visuelle, ni test utilisateur, explorateur, diff/rollback ou preview serveur. |
| Architecture | 8/10 | Main/preload/renderer séparés, provider abstrait, agent borné, MCP; Ultra partage un modèle et le runtime isolé est à faire. |
| Sécurité | 7/10 | Garde-fous applicatifs, approvals, protection renderer/redirects; le shell et MCP restent des processus hôte sans sandbox noyau. Bloquant avant un agent autonome sûr. |
| Tests/build | 8.5/10 | 12 tests unitaires, typecheck/build Linux et package Windows x64 CI réussis; pas de test provider/MCP bout-en-bout, démarrage Electron ni intégration runtime réelle. |
| Distribution | 8/10 | Release préversion publique avec `.exe` x64 confirmé; installation/lancement VM et signature restent à faire. |
| Documentation/recherche | 9/10 | Sources officielles, limites des offres sans clé, plan et prompt maître; quotas/licences à revalider à chaque release. |

**Conclusion honnête :** la moyenne de preuve n’atteint pas 9/10. Plutôt que de maquiller le score, cette branche est livrée comme fondation Alpha et la checklist P2/P6 du plan produit reste un gate avant une vraie version publique. La prochaine itération doit prioriser le sandbox Windows/Linux et une validation `.exe` sur runner/VM réel.

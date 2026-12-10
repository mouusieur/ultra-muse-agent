# Recherche — architecture, modèles sans clé et UX

**État des sources : vérification documentaire le 10 décembre 2026.** Cette note est une recherche ciblée sur des projets et documents officiels consultés pour cadrer Ultra Muse. Elle ne prétend pas avoir indexé « tout le web » ou tous les dépôts GitHub : une telle couverture n’est ni réaliste ni stable.

## Ce que la recherche permet de conclure

1. **Le logiciel peut être gratuit; l’inférence cloud illimitée ne l’est pas par défaut.** La voie durable, réellement sans compte ni clé, consiste à exécuter un modèle local. Le coût d’API est nul, mais le débit, la qualité et la taille du modèle sont limités par la mémoire, le processeur/GPU, l’électricité et le stockage de la machine. Les offres distantes gratuites changent de quotas, de modèles et de conditions; elles ne sont donc pas promises par l’application.
2. **Un seul agent généraliste n’est pas une architecture multi-agent.** La version de départ sépare un rôle d’architecte, un constructeur et une relecture Ultra, avec un nombre d’étapes borné. Les rôles utilisent pour l’instant le même modèle. Le prochain palier pertinent est le routage vers des modèles/rôles distincts, les évaluations reproductibles et une mémoire explicite — pas l’ajout arbitraire d’agents parallèles.
3. **Le shell est un pouvoir privilégié.** Un lancement depuis le dossier de projet ne constitue pas une sandbox. Les confirmations protègent des erreurs accidentelles, mais ne confinent pas un processus. Une isolation OS réelle, les politiques de permission, l’arrêt et le journal d’actions sont des exigences de production.
4. **Les compétences doivent être progressives et auditées.** On charge d’abord le nom et la description, puis les instructions lorsqu’elles servent; les scripts d’une compétence sont du code tiers. Les sources projet restent désactivées tant qu’elles ne sont pas explicitement approuvées.
5. **L’UX efficace met le travail en premier.** Un espace principal de conversation, une activité/outils visible, un panneau de mission/contextes, des états vides utiles, une sélection de workspace claire et des confirmations lisibles valent mieux qu’un tableau de bord chargé.

## Runtimes et sources de modèles locaux

| Option | Pourquoi la retenir | Adresse locale par défaut intégrée | Limite importante |
|---|---|---|---|
| [Ollama](https://docs.ollama.com/api/authentication) | API locale connue, catalogue et gestion simples; le serveur local sur `localhost:11434` n’exige pas d’authentification. | `http://127.0.0.1:11434/v1` | L’inférence cloud Ollama est une offre distincte et requiert une authentification; elle n’est pas présentée comme « sans clé ». La compatibilité des tools dépend du modèle et de son template. |
| [LM Studio](https://lmstudio.ai/docs/developer/openai-compat) | Serveur local avec API compatible OpenAI et expérience de téléchargement/inspection de modèles. | `http://127.0.0.1:1234/v1` | Le serveur local ne requiert pas d’authentification par défaut dans la documentation; ce paramètre peut être activé. L’application n’envoie pas de clé et ne prend donc en charge que son mode local ouvert. |
| [llama.cpp](https://github.com/ggml-org/llama.cpp/tree/master/examples/server) | Inférence locale GGUF, différents backends matériels, serveur Chat Completions compatible OpenAI. | `http://127.0.0.1:8080/v1` | La documentation précise que la compatibilité de l’API et des appels d’outils varie selon le modèle, le template et la version du serveur. |

Les modèles ne sont pas inclus dans l’installeur : leurs tailles et licences varient fortement. L’utilisateur choisit un modèle qui tient dans sa mémoire et vérifie sa licence/fiche de modèle avant un usage commercial. « Illimité » décrit ici l’absence de quota de requêtes d’API quand le calcul est local, pas une promesse de calcul, de qualité frontier ou de temps infini.

## Recherche GitHub et web

Ultra Muse contient un outil de **recherche de dépôts publics GitHub** qui envoie uniquement une requête textuelle après confirmation. Il ne copie pas le workspace, le code, la conversation ou les secrets. Il utilise l’API publique sans clé, qui applique des quotas — notamment 60 requêtes REST par heure sans authentification et des limites de recherche distinctes. Ce n’est pas un crawler exhaustif et la recherche de code publique nécessite une authentification selon la documentation GitHub.

Il n’existe pas de fournisseur de recherche web universel à la fois stable, illimité, sans clé, sans conditions et fiable pour une application de bureau. Pour le web au sens large, la voie d’extension prévue est un serveur MCP choisi par l’utilisateur, soumis à approbation, avec divulgation du fournisseur et de la requête. Il ne faut pas prétendre « scanner tout le web ».

## Projets étudiés — motifs réutilisés, sans copier leur code

- [Hermes Agent Desktop](https://github.com/NousResearch/hermes-agent/blob/main/apps/desktop/README.md) : streaming d’activité, preview à côté de la conversation, navigation de fichiers et réglages/onboarding explicites; l’architecture distingue le shell natif, le renderer et le runtime agent.
- [Goose](https://github.com/aaif-goose/goose) : runtime local extensible, surfaces desktop/CLI/API et intégration MCP; l’application conserve la responsabilité des politiques, permissions et de l’interface.
- [OpenHands](https://github.com/All-Hands-AI/OpenHands) : l’environnement d’exécution est un composant remplaçable (local, container, distant); cette séparation est le bon chemin vers une sandbox contrôlée.
- [Electron Security](https://www.electronjs.org/docs/latest/tutorial/security) : renderer sandboxé, `contextIsolation`, `nodeIntegration: false`, CSP, validation de l’IPC et navigation contrôlée.

Ces projets servent d’inspiration d’architecture et de niveau d’exigence, pas de promesse qu’Ultra Muse possède déjà toutes leurs fonctionnalités.

## Formats interopérables

- [Agent Skills](https://agentskills.io/specification) : dossier `SKILL.md`, métadonnées minimales `name`/`description`, ressources facultatives et chargement progressif. La spécification recommande de garder les instructions centrales concises. Les compétences embarquées de ce prototype sont écrites pour ce dépôt; aucun contenu tiers n’est recopié.
- [Model Context Protocol — architecture](https://modelcontextprotocol.io/docs/2026-07-28/learn/architecture) : un host gère un client par serveur; les primitives sont les tools, resources et prompts; les transports principaux sont STDIO et Streamable HTTP. Le prototype prend en charge les serveurs STDIO configurés par l’utilisateur, pas encore le transport HTTP distant.

## Références consultées

1. [Ollama — Authentication](https://docs.ollama.com/api/authentication) et [OpenAI compatibility](https://github.com/ollama/ollama/blob/main/docs/api/openai-compatibility.mdx)
2. [LM Studio — OpenAI compatibility](https://lmstudio.ai/docs/developer/openai-compat) et [Local API quickstart](https://lmstudio.ai/docs/developer/rest/quickstart)
3. [llama.cpp — server README](https://github.com/ggml-org/llama.cpp/tree/master/examples/server)
4. [GitHub REST API — rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) et [search endpoints](https://docs.github.com/en/rest/search/search)
5. [MCP — architecture overview](https://modelcontextprotocol.io/docs/2026-07-28/learn/architecture)
6. [Agent Skills — specification](https://agentskills.io/specification)
7. [Electron — security](https://www.electronjs.org/docs/latest/tutorial/security)
8. [Hermes Desktop](https://github.com/NousResearch/hermes-agent/blob/main/apps/desktop/README.md), [Goose](https://github.com/aaif-goose/goose), [OpenHands](https://github.com/All-Hands-AI/OpenHands)
9. [electron-builder — NSIS](https://www.electron.build/docs/nsis/)

**À revalider avant chaque release :** endpoints, licences de modèles, versions Electron/SDK, politiques MCP, quotas GitHub et toute offre d’inférence distante. Ces informations changent.

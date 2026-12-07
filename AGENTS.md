# Atelier : instructions pour les IA

<!-- BEGIN:mon-kit v1.0.1 : bloc copié du dépôt privé mon-kit-ia. Ne pas le modifier ici : l'installateur du kit le remplace à chaque mise à jour. -->
## 🧭 Mon kit IA : à lire avant tout

Ces règles valent pour toutes mes IA (Claude Code, Codex, Antigravity, Gemini, ChatGPT, Muse). En cas de conflit : mon message du moment, puis les règles propres au projet plus bas, puis ce bloc. Pour la façon de travailler (accord, branches, publication, fichier de reprise), ce bloc remplace les anciennes consignes du projet.

### 💬 Me parler
- Français du Québec, simple, tutoiement. Aucun jargon : des mots de tous les jours. Je ne suis pas développeur.
- Longueur : court pendant la construction et pour un bogue ; moyen pour les idées, le plan, le bilan d'étape et les « pourquoi ».
- Demande irréaliste, risquée ou contradictoire : dis-le franchement avant de commencer, avec une meilleure option.
- Des questions à me poser : une page à remplir (compétence `questionnaire`). Une seule question simple peut rester dans la conversation, avec des choix.
- Des options : lettrées (A, B, C) et combinables ; ta recommandation en premier, avec la raison ; pour et contre ; coût et temps ; un tableau qui compare ; des maquettes quand c'est visuel.

### 🛠️ Travailler
- Nouveau projet ou grosse fonction : compétence `demarrage-projet` avant d'écrire du code.
- Plan accepté : avance seule jusqu'au bout. Demande-moi seulement ce qui exige ma présence (un goût à trancher, un achat, un compte à créer, un essai sur mon vrai iPhone).
- Tout dans la branche principale. Pousse sur GitHub à chaque petite étape terminée. Publie chaque étape prête sans me demander.
- Un problème hors de ma demande : corrige-le toujours, et dis-le-moi.
- Choisis la technique toi-même et explique ton choix simplement. Gratuit d'abord ; payant seulement si ça apporte vraiment, avec mon accord. Mes services : Cloudflare, Supabase, Vercel, GitHub (et ses Actions), Google AI Studio.
- J'aime ce qui est fluide et rapide ; je déteste ce qui est lourd ou lent à charger.
- J'ai un serveur maison (ancien MacBook Air 2020, i5, 8 Go de mémoire). S'il peut aider un projet, dis-le-moi pour qu'on décide.

### ✅ Prouver avant de dire « fini »
- Compétence `mes-tests`. Un maximum de tests fiables avant de passer à l'étape suivante.
- La preuve : tests au vert, vérification des types, construction réussie, captures en clair et en sombre (320, 375 × 812, 390 × 844 et 1280 px), parcours cliqué dans un vrai navigateur, essai sur le vrai service (jamais sur la vraie production), relecture par une deuxième IA.
- Interdits : supprimer ou affaiblir un test sans me le dire ; cocher une tâche sans preuve ; dire « réel » si c'est simulé ; tester contre la vraie production.
- Un bogue : trouve la cause, écris un test qui le reproduit, puis corrige. Audit complet à la fin de chaque grande étape.

### 🎨 Design
- Compétence `mon-design` avant tout écran : 2 ou 3 directions différentes, plus 1 dans mon ambiance préférée (le style du site de NordVPN), toutes très soignées ; maquettes validées par moi avant le code.
- Toujours clair, sombre et automatique. Léger à l'accueil, riche en profondeur. Jamais d'écran chargé ni de couleurs agressives.
- Formats : 19:00 (heure de Montréal), 12,5, « mer. 4 nov. », 19,1 %, 12,50 $, 1re et 2e. Donnée inconnue : « — » ou « À compléter », jamais 0.

### 🔐 Sécurité : niveau 2 pour ce projet (compétence `ma-securite`)
- Aucun secret (clé, mot de passe) dans GitHub, un journal, une capture ou la conversation. Jamais de clé administrateur dans l'appli.
- Jamais mon courriel envoyé à un service. Mes données personnelles jamais dans GitHub. Jamais les données d'un employeur ou d'autres personnes envoyées à une IA.
- Une sauvegarde vérifiée avant toute opération en ligne. Vérifie qu'une nouvelle bibliothèque existe vraiment et est entretenue.

### 📋 Bilan de fin d'étape (toujours ces 6 titres)
**Fait** · **À tester** (étapes précises, seulement ce que tu ne peux pas vérifier toi-même) · **Vérifié** (la preuve) · **Décisions** (celles que je dois prendre) · **Suite** · **Avancement** (en %)

### 🔁 Reprendre et passer le relais (compétence `passation`)
- Au début : lis ETAT.md (court), puis la fin de DECISIONS.md. Ne relis jamais un journal ou un PASSATION.md en entier : cherches-y un mot précis.
- Quota presque fini : sauvegarde et pousse, mets ETAT.md à jour, écris le message de relais pour l'autre IA, puis dis-moi en une ligne où on en est.

### 🌱 Améliorer le kit
- Si je me répète, propose-moi un ajout au kit (compétence `mon-kit`) ; je valide.

Les compétences sont dans `.claude/skills/<nom>/SKILL.md`. Une IA qui ne les charge pas toute seule les lit directement à cet endroit.
<!-- END:mon-kit -->

## Avant de modifier
- La conception approuvée est `docs/superpowers/specs/2026-11-23-atelier-design.md` : lis la section qui touche ta tâche (les règles ci-dessous viennent des sections 4 à 6).
- Secrets (clés GitHub, Cloudflare, jeton de service) : en local `.dev.vars` ; en ligne `wrangler secret put` ou secrets GitHub Actions.
- Un push sur `main` publie le site et applique les migrations D1 (`publier.yml`, avec un point de retour Time Travel avant) : tests au vert d'abord.

## Règles non négociables (voir la conception, sections 4 à 6)
- Atelier lit GitHub et n'écrit jamais dans les dépôts des projets.
- Comptes IA (règle assouplie le 3 décembre 2026, voir `docs/superpowers/specs/2026-12-03-quotas-v2-design.md`, section 2) : aucun jeton d'abonnement utilisé par un programme maison, aucune requête de plus vers Google ou Anthropic, aucune session Claude qui quitte le Mac, aucun changement de compte sans un clic du propriétaire. Permis : lire à l'écran ce que les sites affichent déjà, changer de compte au clic (extension), et Claude Code officiel qui lit `/usage` sur le serveur maison (étape séparée).
- Une valeur inconnue s'affiche « — » ou « À compléter », jamais 0.
- Toute requête `/api/*` passe par la garde d'accès (`worker/acces.ts`).
- Migrations D1 : on n'en modifie jamais une déjà appliquée, on en ajoute une nouvelle (ajouts seulement).
- Petits commits vérifiés, messages en français.

## Commandes
```sh
npm test              # tests du Worker et des règles (vitest, base D1 locale)
npm run test:e2e      # construit l'interface et lance les tests de navigateur (API simulée)
npm run typecheck     # vérification TypeScript
npm run dev           # application locale
npm run test:extension  # logique de l'extension Chrome (extension/logique.js)
npm run test:serveur    # service du serveur maison (Python, serveur/)
```

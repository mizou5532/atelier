# Atelier — Quotas IA, version 2 (document de conception)

_Rédigé le 3 décembre 2026, à partir de la conversation avec le propriétaire. État : **approuvé le 3 décembre 2026** (« oui et commence le projet »)._
_Complète la conception d'origine (`2026-11-23-atelier-design.md`, sections 3.8, 4, 7 et 9.6), qui reste valable pour tout le reste._

---

## 1. Pourquoi

Le propriétaire a **quatre comptes IA** : deux comptes Claude et deux comptes Google (Antigravity). Ses mots : « j'ai quatre quotas à suivre et ça me mélange beaucoup », « en un coup d'œil, je sais tous mes quotas », « vraiment un maximum d'informations ». Il veut aussi pouvoir **cliquer sur un compte pour ouvrir le site directement sur ce compte-là**.

Atelier a déjà une page Quotas (depuis le 23 novembre), mais en pratique elle reste vide :

- **Claude** se remplit seulement par la barre d'état de Claude Code sur le Mac ou le PC. Or le propriétaire travaille maintenant **uniquement sur le web** (Claude Code sur claude.ai, Antigravity Remote) et parfois dans les apps. **Testé le 3 décembre :** dans une session Claude Code sur le web, la barre d'état ne se lance jamais. Le script de barre d'état n'a d'ailleurs jamais été installé.
- **Google** se remplit à la main, et un seul compte Google est prévu. Il y en a maintenant deux.
- Aujourd'hui, pour changer de compte, il **se déconnecte et se reconnecte** chaque fois, sur Claude comme sur Google.

Il veut aussi être averti des **resets offerts par les compagnies**. Ses mots : « parfois, il y a des resets qui sont donnés par les compagnies […] ils font les annonces sur Twitter […] quand il y a un reset de programmé, je reçois soit une notification, soit dans l'interface, ça me le dit, quand ça va être quand, ou si ça a déjà été fait. **Très important cela.** » C'est fréquent :
- Anthropic (@ClaudeDevs sur X) a remis tout le monde à zéro le 1er juin, les 10 et 16 juillet 2026, puis a offert le 10 novembre un reset complet **à réclamer soi-même avant le 10 décembre**;
- Antigravity a eu 7 resets Gemini en novembre 2026, annoncés surtout par Varun Mohan sur X.

Le propriétaire veut une solution **gratuite** (3 décembre) : pas d'accès payant à X.

**Réussite :** sur son Mac ou son iPhone, Atelier montre ses 4 comptes. Pour chacun, il voit ce qui reste sur 5 h et sur la semaine, quand ça revient et depuis quand le chiffre est lu, sans rien taper. Sur le Mac, un clic sur un compte ouvre le bon site, connecté au bon compte.

## 2. Ce qui change dans les règles (décision du propriétaire, 3 décembre)

La règle du 23 novembre disait : « Atelier ne touche jamais aux comptes IA. Il n'utilise aucune connexion ni aucun jeton d'abonnement Claude ou Google, et il ne change jamais de compte automatiquement. » Le 3 décembre, le propriétaire a répondu **oui** à trois assouplissements :

1. **Lecture à l'écran permise.** L'extension Chrome du propriétaire peut lire ce que Claude et Antigravity **lui affichent déjà** (et les réponses que la page a déjà reçues). Elle ne doit jamais envoyer une seule requête de plus à Google ou à Anthropic.
2. **Changement de compte au clic permis, toujours déclenché par le propriétaire.** Pour Google, c'est un simple lien. Pour Claude, l'extension garde les sessions de ses deux comptes **dans Chrome, sur le Mac seulement**, et les échange au clic.
3. **Claude Code sur le serveur maison qui lit `/usage`.** C'est une étape à part, la dernière. Claude l'avait déconseillée « pour l'instant » ; le propriétaire peut encore la retirer en approuvant ce document (voir 15).

**Reste interdit, sans exception :**
- utiliser un jeton d'abonnement dans un programme maison (interroger les services de Google ou d'Anthropic avec la connexion du propriétaire);
- faire travailler une IA hors des outils officiels;
- faire sortir du Mac les sessions Claude gardées (vers Atelier, le serveur ou ailleurs);
- changer de compte sans un clic du propriétaire.

À faire avec la construction : mettre à jour la règle dans `AGENTS.md`, et ajouter un renvoi vers ce document à la section 4 de la conception d'origine.

## 3. Objectifs

1. **Quatre comptes :** Claude 1, Claude 2, Google 1 et Google 2.
2. **Le maximum d'information affichée par les sites :**
   - Claude : la session de 5 h et la semaine (et la semaine par modèle, par exemple « Sonnet seulement », si la page la montre), avec les heures de réinitialisation.
   - Google (Antigravity) : deux groupes de modèles, **Gemini** et **Claude et GPT**. Chacun a une limite de 5 h et une limite par semaine, avec le délai avant la réinitialisation.
3. **Sans saisie :** les chiffres arrivent tout seuls quand le propriétaire ouvre « View Usage » dans Antigravity ou sa page Usage sur claude.ai. Si la page charge ces chiffres d'elle-même en arrière-plan (à vérifier, étape 0), ils arrivent même sans ouvrir ces menus.
4. **Ouvrir le bon compte d'un clic** depuis Atelier sur le Mac. Sur l'iPhone, c'est un lien simple vers le site.
5. **Ce qui existe reste :**
   - « ce qui reste » en %, avec le compte à rebours et l'heure de Montréal;
   - « plein » tout seul après la réinitialisation;
   - « à confirmer » au-delà de 24 h;
   - la saisie à la main, en secours.
6. **Veille des resets annoncés (très important pour le propriétaire)** :
   - Atelier sait quand un reset général a été **fait**, est **prévu** (et quand), ou est **à réclamer** soi-même avant une date limite.
   - Il le montre dans un bandeau et l'envoie en **notification** sur l'iPhone.
   - Il confirme ensuite le reset avec les chiffres des comptes du propriétaire.

## 4. Non-objectifs (pas dans cette version)

- Une extension pour Safari, l'iPhone ou Firefox. **Chrome sur le Mac seulement.** La même extension marchera aussi dans Chrome sur le PC, si le besoin vient.
- Une publication sur le Chrome Web Store. L'extension est privée et s'installe à la main.
- Les autres notifications (« un quota est revenu », « ce projet s'endort »). Seules les annonces de resets envoient des notifications dans cette version.
- Lire X (Twitter) directement : l'accès officiel est payant depuis 2026, et le propriétaire veut rester gratuit.
- L'historique de consommation.
- Les quotas de l'app Gemini (gemini.google.com/usage), qui sont séparés de ceux d'Antigravity. Ils pourront s'ajouter plus tard avec la même méthode de lecture à l'écran.

## 5. Anti-objectifs (échec même si « ça marche »)

- Un compte du propriétaire est suspendu ou mis en danger : une requête de plus vers Google ou Anthropic, ou un jeton utilisé hors des outils officiels.
- Atelier invente un chiffre. Une valeur inconnue s'affiche « — », jamais 0.
- Les sessions Claude quittent le Mac.
- L'extension change quoi que ce soit dans les sites : elle ne clique jamais et ne modifie jamais la page. Si sa lecture échoue, elle ne fait rien et le signale sur son icône.
- L'extension lit autre chose que les quotas, comme le contenu des conversations.
- L'installation ou l'entretien demande des gestes de développeur. Le propriétaire n'est pas développeur : chaque geste est guidé pas à pas.

## 6. Contraintes

- **Même recette qu'Atelier :** React + Vite, Hono dans le Worker, D1, zod, vitest et Playwright, en TypeScript.
- **L'extension :** Chrome, Manifest V3, sans dépendance externe à l'exécution. Son code vit dans le dépôt `atelier`, dans le dossier `extension/`.
- **Règles d'Atelier :**
  - interface en français du Québec, heures sur 24 h à l'heure de Montréal;
  - migrations D1 qui ne font qu'ajouter;
  - garde d'accès sur tout `/api/*`;
  - petits commits vérifiés, en français;
  - secrets jamais dans Git ni dans une conversation.
- **Coût :** 0 $ de plus. La veille des resets utilise des sources gratuites seulement (décision du 3 décembre).
- **Le cadenas :** l'extension écrit dans Atelier avec le **jeton de service Access « atelier-quotas »**. Il était prévu depuis le 23 novembre, mais n'a jamais été créé. Ce jeton ne permet **que** d'écrire des chiffres de quota.

## 7. Façons envisagées

### Lire les quotas

| Façon | Décision |
|---|---|
| **A. Une extension Chrome qui lit ce que les sites affichent (sans requête de plus)** | **Choisie** (3 décembre) |
| B. Le serveur maison, connecté aux comptes, interroge Google et Anthropic avec les jetons | **Refusée** : c'est interdit par les deux, et Google suspend des comptes pour ça en 2026 |
| C. Claude Code officiel sur le serveur maison, qui lit `/usage` | **Acceptée en dernière étape, séparée** (voir 9.6) |
| D. La barre d'état de Claude Code (le choix du 23 novembre) | **Gardée**, mais elle ne couvre pas le web (testé le 3 décembre) |
| E. La saisie à la main | **Gardée en secours** |
| F. Des outils tout faits (CodexBar, onWatch) | **Refusés** : ils utilisent les jetons (façon B), et leur doc ne dit pas qu'ils gèrent deux comptes Google |

### Changer de compte

| Façon | Décision |
|---|---|
| Google : un lien par le sélecteur de comptes de Google (les deux comptes ajoutés dans le même profil Chrome) | **Choisie** |
| Claude : l'extension garde les sessions des deux comptes et les échange au clic | **Choisie** |
| Claude : deux profils Chrome | Refusée : un lien ne peut pas choisir dans quel profil s'ouvrir |
| Firefox et ses conteneurs | Refusée : le propriétaire est sur Chrome |

### Veille des resets annoncés

| Façon | Décision |
|---|---|
| L'API officielle de X (environ 2 à 5 $ US par mois) | **Refusée** par le propriétaire : il veut rester gratuit |
| **Les sites de suivi communautaires, gratuits et lisibles par un programme, recoupés entre eux** | **Choisie** (3 décembre) |
| Reddit, les sites de nouvelles et le forum de Google, lus par l'IA d'Atelier | En réserve, si les sites de suivi ne suffisent pas |
| **Les chiffres du propriétaire** (un quota qui remonte avant l'heure prévue) | **Choisie**, pour confirmer et repérer les resets non annoncés |

## 8. Ce que le propriétaire voit

### 8.1 La page Quotas (esquisse, chiffres inventés)

```
Quotas IA
★ Pour Claude : Claude 2   ·   ★ Pour Gemini : Google 1

CLAUDE 1   tom@…                         [Ouvrir]
  Session 5 h   reste 22 %  ↻ 14 h 30 (dans 1 h 10)   lu il y a 3 min
  Semaine       reste 48 %  ↻ jeu. 10 h
CLAUDE 2   …                             [Ouvrir]
  Session 5 h   plein
  Semaine       reste 71 %  ↻ lun. 8 h
GOOGLE 1   …                             [Ouvrir]
  Gemini         5 h : plein · semaine : reste 79 % ↻ mar. 21 h (dans 5 j 12 h)
  Claude et GPT  5 h : plein · semaine : reste 99 % ↻ sam. 5 h
  lu il y a 2 h (en ouvrant View Usage)
GOOGLE 2   …                             [Ouvrir]
  —  pas encore lu : ouvre View Usage dans Antigravity avec ce compte
```

- Chaque ligne indique sa source : « lu à l'écran », « barre d'état », « serveur » ou « à la main ».
- **Les bulles de l'accueil :** 4 bulles. Pour Google, la bulle montre le groupe Gemini; le détail est dans la page.
- **« ★ le plus libre » devient deux étoiles** : une pour Claude (entre Claude 1 et Claude 2), une pour Gemini (entre Google 1 et Google 2). La règle reste la même : le plus de marge sur 5 h, puis sur la semaine.

### 8.2 Le bouton « Ouvrir »

- **Sur le Mac, avec l'extension :**
  - Claude : l'extension remet la session du compte choisi, puis ouvre `claude.ai/code`.
  - Google : le lien ouvre Antigravity Remote sur le compte choisi.
- **Sans l'extension (iPhone) :** un lien simple vers le site. Le propriétaire change de compte lui-même.

### 8.3 L'icône de l'extension

Un petit panneau montre :
- « Atelier relié ✓ », ou ce qui manque;
- la dernière lecture de chaque compte;
- « Lecture impossible sur cette page » si un site a changé;
- pour Claude, l'état des sessions gardées : « Claude 1 — prête ✓ » ou « reconnecte-toi une fois ».

Les réglages se font une seule fois : l'adresse d'Atelier et le jeton « atelier-quotas », collés dans la page d'options de l'extension.

### 8.4 Les resets annoncés

En haut de l'accueil et de la page Quotas, un bandeau par annonce récente (esquisse) :

```
🎁 Claude : reset à réclamer avant le mer. 10 déc. 17 h (dans 6 j)
   Pour Claude 1 et Claude 2 → claude.ai, Réglages, Usage   [Ouvrir Claude 1] [Ouvrir Claude 2]
✅ Antigravity : reset Gemini fait le mer. 26 nov. 14 h — arrivé sur Google 1 ✓, Google 2 : pas encore lu
🕒 Claude : reset prévu le ven. 5 déc. 12 h (annoncé il y a 2 h)
   Prévision : prochain reset Claude probable dans environ 9 jours (estimation de claudereset.org, pas une annonce)
```

- Chaque annonce montre sa source (lien vers la publication d'origine) et l'heure de Montréal.
- **Une annonce « faite » disparaît du bandeau après 48 h.** Elle reste dans l'historique, sur la page Quotas.
- **Une annonce « à réclamer » reste tant que la date limite n'est pas passée.** Le propriétaire peut cocher « Réclamé » par compte, pour la retirer.
- **Les prévisions** sont toujours écrites comme des estimations, avec leur source, et ne déclenchent jamais de notification.

**Les notifications (iPhone et Mac)**
- Une notification à chaque **nouvelle** annonce : reset fait, prévu, ou à réclamer.
- Un rappel **24 h avant** la fin d'un reset à réclamer, s'il n'est pas coché « Réclamé » sur tous les comptes concernés.
- Une notification quand un reset **arrive vraiment** sur un compte, s'il était annoncé.
- Aucune notification la nuit (23 h à 7 h, heure de Montréal) : elle attend 7 h, sauf un rappel de fin de reset à réclamer.

## 9. Comment ça marche

### 9.1 L'extension : lire les quotas

**Antigravity** (`antigravity.google.com`)
- L'extension surveille la page. Quand le panneau **Usage** apparaît (menu du modèle → « View Usage »), elle en lit le texte : les groupes (« Gemini Models », « Claude and GPT models »), « Weekly limit », « 5h limit », « NN% left » et « Resets in 5d 12h » ou « Resets in 3h 20m ».
- Elle calcule l'heure de réinitialisation à partir de l'heure de lecture. La précision est celle du site (à l'heure près pour « 5d 12h »).
- Un « 100% left » sans délai veut dire « plein ». Le reset est inconnu : on ne l'invente pas.
- La lecture doit tolérer une interface en français si Google la traduit un jour.
- **À vérifier à l'étape 0 :** si la page reçoit déjà ces chiffres dans ses propres réponses réseau, l'extension les lit là (c'est plus précis), sans jamais déclencher de requête.

**claude.ai**
- L'extension lit les chiffres de la page Usage (Réglages → Usage), ou les réponses que la page a déjà reçues : session de 5 h, semaine, semaine par modèle, avec utilisation et réinitialisation.
- L'étape 0 vérifie où ces chiffres sont disponibles, et si d'autres pages de claude.ai (par exemple Claude Code sur le web) les reçoivent aussi.

**Reconnaître le compte**
- L'extension prend le courriel du compte connecté, tel que la page l'affiche ou l'a reçu.
- Atelier associe chaque courriel à un compte **une seule fois**, avec la carte « Nouveau compte détecté » qui existe déjà pour Claude et qui sera élargie à Google.
- Si aucun courriel n'est lisible, le panneau de l'extension demande : « Ce compte, c'est lequel ? »

**Envoyer à Atelier**
- L'extension envoie un `POST` avec le jeton « atelier-quotas ».
- Au plus un envoi par minute et par compte, seulement si les chiffres ont changé, plus un signe de vie toutes les 15 minutes, comme le script de barre d'état.
- Le contenu envoyé : le courriel et les chiffres. **Jamais de témoin (cookie), de session ou de jeton.**

**Discrétion**
- L'extension n'a accès qu'à claude.ai, antigravity.google.com, accounts.google.com (pour le lien de compte) et à l'adresse d'Atelier.
- Elle ne lit que le panneau ou les données d'usage.

### 9.2 Atelier : ce qui change

- **Une migration (ajouts seulement) :**
  - le compte « Google 2 »;
  - « Google (Antigravity) » renommé « Google 1 »;
  - le courriel et l'adresse d'ouverture de chaque compte;
  - l'association des courriels élargie aux comptes Google.
- **Une route d'entrée pour les lectures à l'écran.** Elle reçoit le type de compte, le courriel et les fenêtres, avec pour chacune le groupe, la fenêtre, le %, la réinitialisation ou « inconnue », et la source.
- **La garde d'accès** permet au jeton de service exactement ces routes d'écriture de quotas : `POST /api/quotas/claude` et la nouvelle. Rien d'autre.
- **Les noms des fenêtres :**
  - Claude : `session`, `semaine`, et `semaine · <modèle>` s'il y a lieu;
  - Google : `Gemini · 5 h`, `Gemini · semaine`, `Claude et GPT · 5 h`, `Claude et GPT · semaine`.
- **La page Quotas et les bulles** suivent 8.1 : deux étoiles, la source et la fraîcheur de chaque ligne, le bouton « Ouvrir ».
- **« Ouvrir » sans l'extension** reste un lien. Avec l'extension, Atelier lui envoie un message. L'extension n'accepte les messages que de l'adresse d'Atelier.

### 9.3 Changer de compte Claude (extension)

**Le fonctionnement**
- Quand le propriétaire est connecté à claude.ai avec un compte, l'extension note le courriel. Elle garde une copie des témoins de session de claude.ai pour ce compte, dans le stockage local de l'extension, **sur le Mac seulement**.
- Au clic sur « Ouvrir Claude 2 », l'extension met d'abord à jour la copie du compte actif. Elle remplace ensuite les témoins de session de claude.ai par ceux de Claude 2, puis ouvre `claude.ai/code`.

**La première fois**
- Le propriétaire se connecte une fois normalement à chaque compte. L'extension garde chaque session.

**Les règles d'usage, à expliquer au propriétaire**
- Ne plus utiliser « Se déconnecter » sur claude.ai : ça détruit la session gardée. On change de compte avec Atelier ou avec l'extension.
- Une session expirée s'affiche « reconnecte-toi une fois ».
- Un seul compte Claude à la fois dans Chrome : changer de compte bascule tous les onglets claude.ai. Les sessions Claude Code sur le web continuent de tourner dans le nuage (à vérifier à l'étape 0).

**La sécurité**
- Ces témoins sont la clé des comptes.
- Ils ne quittent jamais le stockage local de l'extension.
- Ils ne sont jamais envoyés à Atelier, et jamais écrits dans un fichier ni un journal.

### 9.4 Changer de compte Google

- **Ce que le propriétaire fait une fois, guidé :** il ajoute ses deux comptes Google dans le même profil Chrome (sa photo en haut à droite → « Ajouter un compte »).
- **Le lien d'Atelier** passe par le sélecteur de comptes de Google avec le courriel du compte, puis arrive sur `https://antigravity.google.com/remote`. L'étape 0 vérifie quelle forme de lien Antigravity respecte : le sélecteur de comptes, ou `authuser=`.

### 9.5 La veille des resets annoncés

**Les sources (gratuites, sans clé)**
- **Claude :**
  - `claude-resets.com/api/resets` (JSON). Ce flux est déjà utilisé par l'outil libre AI Usage Clock (licence MIT). Pour chaque événement : `id`, `date`, `kind`, `resetType` (`banked` = à réclamer, sinon fait), `scope`, `verification`, `note` et `url`.
  - LimitReset (JSON, données sous licence CC BY 4.0 : on le cite comme source) et claudereset.org (JSON, avec une prévision) en second.
- **Antigravity :** agy-resets.com, nextreset.org, agyhub.dev et antigravityreset.com, selon ceux qui offrent un flux lisible (étape 0). Ils suivent surtout Varun Mohan (@_mohansolo) et l'équipe d'Antigravity sur X.
- **Vérification à l'étape 0, depuis Atelier :** l'adresse et le format exacts de chaque flux. Le réseau de la session de conception bloquait ces sites. On garde au moins **deux sources par produit** quand c'est possible.

**Le fonctionnement**
- La minuterie existante (toutes les 15 minutes) lit les sources. Cette étape est séparée de la synchronisation GitHub : si une partie échoue, l'autre continue.
- Chaque source a son petit **lecteur**, qui transforme son format en annonces communes : produit (Claude ou Antigravity), type (`fait`, `prevu`, `a_reclamer` ou `prevision`), date de l'annonce, date du reset ou date limite, portée (forfaits et groupes de modèles), lien vers la publication d'origine et source.
- **Recoupement :** deux sources qui parlent du même reset (même produit, même type, dates à moins de 6 h d'écart, ou même lien d'origine) donnent **une seule** annonce, avec plusieurs sources. Une annonce vue par une seule source porte la mention « une seule source ».
- **Portée :** on garde seulement ce qui touche les forfaits du propriétaire. Pour Claude, c'est Pro et Max (et « tout le monde ») : il faudra noter le forfait de chaque compte dans Atelier. Pour Antigravity, c'est le forfait AI Pro, ou « tout le monde ».
- **Pas d'IA nécessaire** si les sources donnent des champs structurés. Si une source ne donne que du texte, l'IA d'Atelier (Gemini) peut le classer, mais ce texte est traité comme une donnée, jamais comme une consigne.
- **Confirmation par les chiffres du propriétaire :**
  - après un reset annoncé comme fait, quand un quota d'un compte concerné remonte (par exemple de 30 % à 100 % qui reste, avant l'heure normale), Atelier note « arrivé sur Claude 1 »;
  - un quota qui remonte avant l'heure prévue **sans** annonce donne « reset surprise repéré sur Claude 1 ».
- **Une source muette ou cassée :** Atelier la marque « source injoignable depuis… » dans la page Quotas. Il ne plante jamais, et ne donne jamais un faux « aucun reset ».

**Les notifications**
- Ce sont des notifications web (Web Push), gratuites. Elles sont reçues par l'app Atelier installée sur l'écran d'accueil de l'iPhone (iOS 16.4 ou plus récent) et par Chrome sur le Mac.
- Atelier a besoin pour ça d'un petit service worker et d'une paire de clés VAPID. La clé privée est un secret du Worker, jamais dans Git.
- Le propriétaire active les notifications une fois, par un bouton dans Réglages, sur chaque appareil.
- **Repli si les notifications web ne marchent pas sur l'iPhone** (par exemple si l'app installée ne garde pas le cadenas) : un courriel au propriétaire, envoyé par Cloudflare à son adresse vérifiée, sans frais. On le vérifie à l'étape 0.
- Le texte d'une notification est court et ne contient pas de lien externe. Un toucher ouvre la page Quotas d'Atelier.

**La sécurité**
- Les données des sources viennent de l'extérieur. Atelier ne les affiche jamais comme du HTML.
- Les liens d'origine ne sont gardés que s'ils sont en `https` et pointent vers une adresse connue : x.com, twitter.com, claude.ai, clau.de, anthropic.com, google.com, antigravity.google, blog.google, ou le site de la source.

### 9.6 Étape séparée : Claude Code sur le serveur maison (à confirmer)

**Où**
- Un service Docker sur le serveur maison (MacBook Air 2020 sous Ubuntu, Docker, Tailscale), à côté des services de l'IPTV, par exemple dans `~/services/atelier-quotas/`.

**La mise en place**
- Deux connexions Claude Code, une par compte, chacune dans son propre dossier.
- Le propriétaire les fait une seule fois par SSH, guidé pas à pas.

**Le fonctionnement**
- Toutes les 15 minutes, pour chaque compte, le service lance Claude Code et tape `/usage`. Il lit l'écran (session de 5 h, semaine, réinitialisations), quitte Claude Code, puis envoie les chiffres à Atelier avec le jeton « atelier-quotas », par la même route que la barre d'état.
- Le service **ne lit jamais les fichiers de connexion** de Claude Code. Il lit seulement ce que Claude Code affiche.

**Les vérifications avant de l'allumer**
- Sur quelques heures, avec un compte au repos, mesurer que lancer Claude Code et taper `/usage` ne consomme rien et ne démarre pas la fenêtre de 5 h. Si l'un ou l'autre arrive, on abandonne cette étape.

**Si une mise à jour change l'écran de Claude Code**
- Atelier affiche « lecture impossible ». Il n'invente jamais un chiffre.

**Le risque, rappelé au propriétaire**
- Depuis février 2026, Anthropic réserve la connexion des abonnements à Claude Code et claude.ai. Ici, c'est bien Claude Code, mais piloté par un programme. Le risque est faible, mais pas nul. Le propriétaire a dit oui le 3 décembre.

## 10. Données de départ

- **Les comptes :** Claude 1, Claude 2, Google 1 (l'ancien « Google (Antigravity) ») et Google 2.
- **Les courriels :** chaque courriel est associé à un compte par le propriétaire, à la première lecture.
- **Les adresses d'ouverture :** `https://claude.ai/code` pour Claude, `https://antigravity.google.com/remote` pour Google.

## 11. Sécurité

- **Le jeton « atelier-quotas »** est un jeton de service Cloudflare Access, accepté seulement sur les routes d'écriture de quotas. Il est rangé dans les options de l'extension (Mac) et, pour l'étape 9.6, dans un fichier `.env` du serveur, hors de Git.
- **Les sessions Claude** restent dans le stockage local de l'extension, sur le Mac.
- **L'extension :**
  - permissions minimales (voir 9.1);
  - elle accepte les messages de la page d'Atelier seulement;
  - aucun code chargé de l'extérieur.
- **Remarque trouvée le 3 décembre :** le dépôt GitHub `atelier` est **public**, alors que la conception d'origine le voulait privé (section 12). On y lit le courriel du propriétaire (`wrangler.jsonc`) et la liste de ses projets (`migrations/0002_depart.sql`). La décision appartient au propriétaire. Si le dépôt reste public, ce document et l'extension ne doivent contenir aucun courriel ni secret.

## 12. Installation (gestes du propriétaire, guidés)

1. Créer le jeton de service « atelier-quotas » dans Cloudflare Zero Trust, l'autoriser sur l'application Access d'Atelier, et mettre son identifiant dans `ACCES_SERVICE_ID`.
2. Ajouter ses deux comptes Google dans son profil Chrome.
3. Installer l'extension : télécharger le dossier depuis la page Quotas d'Atelier (derrière le cadenas), puis `chrome://extensions` → « Mode développeur » → « Charger l'extension non empaquetée ». Coller l'adresse d'Atelier et le jeton dans les options.
4. Se connecter une fois à chaque compte Claude sur claude.ai, et ouvrir « View Usage » une fois avec chaque compte Google.
5. Pour les notifications : sur l'iPhone, ouvrir l'app Atelier installée → Réglages → « Recevoir les notifications de resets » et accepter. Faire la même chose dans Chrome sur le Mac.

Pour les mises à jour de l'extension : un bouton « Télécharger la dernière version » dans Atelier, puis « Recharger » dans `chrome://extensions`.

## 13. Ordre de construction

0. **Vérifications rapides, avec le propriétaire (environ 15 minutes).** Une petite « sonde » d'extension, qui ne fait que noter localement ce qu'elle voit, vérifie :
   - le texte du panneau Usage d'Antigravity, et si la page reçoit ces chiffres d'elle-même;
   - où claude.ai expose les chiffres d'usage et le courriel du compte;
   - le lien de compte Google vers Antigravity;
   - l'échange de session sur claude.ai avec deux comptes, et le fait que les sessions web continuent de tourner.

   Atelier, déjà en ligne, vérifie aussi les flux des sites de suivi des resets (adresse, format et fraîcheur), et la réception d'une notification web sur l'iPhone.

   **Si une vérification échoue :** le compte concerné passe en saisie à la main dans Atelier, comme le 23 novembre. Une source de resets qui échoue est remplacée par une autre; et si les notifications web échouent, on passe au courriel.
1. **Atelier :**
   - les 4 comptes, les groupes Google, la nouvelle route et la garde élargie;
   - l'association des courriels Google;
   - les deux étoiles, et « Ouvrir » sous forme de liens simples.
1 bis. **La veille des resets** : lecteurs des sources, recoupement, bandeau et historique, notifications et confirmation par les chiffres. Elle passe en premier parce qu'elle ne dépend pas de l'extension et que le propriétaire la juge très importante.
2. **L'extension, volet lecture :** Antigravity et claude.ai, l'envoi à Atelier, le panneau d'état, et le téléchargement depuis Atelier.
3. **L'extension, volet changement de compte :** les sessions Claude gardées, et « Ouvrir » relié à l'extension.
4. **(Séparée, à confirmer) Claude Code sur le serveur maison** (9.6).

À chaque étape :
- tests vitest pour les lecteurs de texte (sur des exemples de texte des panneaux enregistrés), les routes et la garde;
- tests Playwright pour la page Quotas;
- fiche `ETAT.md` à jour.

## 14. Laissé au constructeur

- La méthode de lecture exacte : la réponse réseau déjà reçue par la page, ou le texte affiché, selon l'étape 0; les sélecteurs.
- Le nom et le format exacts de la nouvelle route, le schéma de la migration et la table d'association des courriels.
- La construction de l'extension : JavaScript simple, ou TypeScript compilé par Vite.
- La liste exacte des témoins de claude.ai à échanger. Ceux de Cloudflare ne sont pas touchés.
- La forme du lien de compte Google.
- L'outil qui pilote Claude Code à l'étape 4 (pseudo-terminal) et la fréquence finale.
- Pour la veille des resets :
  - la liste finale des sources et leurs lecteurs;
  - la règle exacte de recoupement;
  - le chiffrement des notifications web (Web Crypto, sans dépendance si possible);
  - le schéma des tables (annonces, sources, abonnements aux notifications, « Réclamé » par compte).

## 15. Choix faits par Claude (à vérifier par le propriétaire en lisant)

- **Ton « oui » a été compris comme un oui aux trois points, y compris Claude Code sur le serveur (9.6).** Je te l'avais déconseillé pour l'instant. Il est en dernière étape et séparé : dis-le si tu voulais dire non pour celui-là.
- « Google (Antigravity) » devient « Google 1 ».
- Les groupes s'appellent « Gemini » et « Claude et GPT », comme dans Antigravity.
- Deux étoiles, « Pour Claude » et « Pour Gemini », au lieu d'une seule.
- La bulle Google de l'accueil montre le groupe Gemini.
- Au plus un envoi par minute et par compte; le serveur (étape 4) lit toutes les 15 minutes.
- Chrome sur le Mac seulement; aucune publication sur le Chrome Web Store; l'extension se télécharge depuis Atelier.
- Une vérification de l'étape 0 qui échoue fait passer le compte concerné en saisie à la main.
- **Veille des resets :**
  - une annonce « faite » quitte le bandeau après 48 h; une annonce « à réclamer » reste jusqu'à la date limite, avec une case « Réclamé » par compte;
  - un rappel 24 h avant la date limite;
  - pas de notification entre 23 h et 7 h, sauf le rappel de fin;
  - les prévisions sans notification;
  - deux sources par produit quand c'est possible;
  - le forfait de chaque compte noté dans Atelier, pour filtrer les annonces;
  - les notifications web d'abord, le courriel en repli.

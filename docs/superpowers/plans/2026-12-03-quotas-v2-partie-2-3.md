# Quotas IA v2, parties 2 et 3 (extension Chrome, service du serveur maison) — plan de construction

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal :**
- L'extension Chrome lit les quotas affichés par claude.ai et Antigravity, les envoie à Atelier et ouvre le bon compte d'un clic.
- Le service du serveur maison lit `/usage` de Claude Code pour chaque compte Claude.

**Architecture :**
- **L'extension** est en Manifest V3, en JavaScript simple, sans étape de construction.
  - Sur claude.ai, un script dans la page observe les réponses que la page reçoit déjà (`/api/organizations/{org}/usage` et `/api/account`), sans jamais émettre de requête.
  - Sur Antigravity, un observateur lit le texte du panneau « Usage » quand il s'ouvre.
  - Le service d'arrière-plan envoie à Atelier avec la session Access du propriétaire (`credentials: "include"`). Un jeton de service peut être réglé en secours dans les options.
  - Il échange les témoins de claude.ai pour changer de compte, et passe par le sélecteur de comptes de Google pour Google.
- **Le service du serveur** est en Python (bibliothèque standard seulement) dans Docker, avec Claude Code installé. Il pilote `claude` dans un pseudo-terminal, tape `/usage`, lit l'écran et envoie à Atelier avec le jeton de service.

**Spec :** `docs/superpowers/specs/2026-12-03-quotas-v2-design.md` (sections 8.2, 8.3, 9.1, 9.3, 9.4 et 9.6). Le propriétaire a délégué toutes les décisions le 3 décembre (« prends les décisions à ma place »).

## Global Constraints

- Les contraintes globales de la partie 1 s'appliquent.
- **L'extension :**
  - aucune requête vers Google ou Anthropic;
  - aucun témoin ni jeton envoyé à Atelier;
  - sessions Claude dans `chrome.storage.local` seulement;
  - permissions : `storage`, `cookies`, `tabs`; hôtes : `https://claude.ai/*`, `https://antigravity.google.com/*`, `https://atelier.hamzahlal86.workers.dev/*`.
- **Le service du serveur :** il ne lit jamais les fichiers de connexion de Claude Code, seulement l'écran. Fréquence de 15 minutes. Une lecture illisible n'envoie rien.
- **Les fenêtres Claude :** `session`, `semaine`, `semaine · Sonnet`, `semaine · Opus`.

## Review Focus

1. **La page claude.ai** utilise une réponse d'usage sans `five_hour` : la fenêtre manque, et rien n'est inventé (test de la tâche 2).
2. **Le panneau Antigravity** affiche « 100% left » sans reset : la fenêtre est « pleine », avec une réinitialisation inconnue (test de la tâche 2).
3. **Changement de compte Claude** vers un compte jamais vu : pas d'échange de témoins; l'extension ouvre la page de connexion (test de la tâche 3).
4. **La session Atelier expirée** (redirection vers la connexion Access) : l'icône dit « reconnecte-toi à Atelier », sans planter (test de la tâche 3).
5. **L'écran `/usage` d'une autre version de Claude Code** (texte coloré, ordre différent, « % left ») : lecture tolérante, sinon rien n'est envoyé (test de la tâche 5).

---

### Task 1: Atelier — resets gratuits par compte, liens avec courriel, jeton du serveur, téléchargement de l'extension

**Files:** `migrations/0013_resets_compte.sql`, `worker/routes/quotas.ts`, `worker/index.ts`, `worker/routes/reglages.ts`, `src/pages/Quotas.tsx`, `src/pages/Reglages.tsx`, `src/composants/BandeauResets.tsx`, `.github/workflows/publier.yml`, `tests/quotas-v2.test.ts`, `tests/e2e/quotas.spec.mjs`

**Interfaces :**
- `POST /api/quotas/lecture` accepte `resetsDisponibles?: { expire_le: number | null }[]` (Claude, au plus 20). Ils sont gardés dans `resets_compte(compte_id PRIMARY KEY, nombre INTEGER, prochaine_fin TEXT, maj_le TEXT)`. Quand `nombre` passe de 0 (ou absent) à ≥ 1, Atelier planifie « Reset gratuit disponible sur {compte} ».
- `QuotaVue` + `resetsDisponibles: { nombre: number; prochaineFin: string | null } | null`.
- Les liens « Ouvrir » portent `data-courriel`.
- Garde : l'identité de service est acceptée si `verdict.service` égale `ACCES_SERVICE_ID` (variable) **ou** le secret `SERVEUR_JETON_ID`.
- Réglages (propriétaire) :
  - `GET /api/reglages/serveur` → `{ jetonId: string | null, jetonSecret: string | null }` (les secrets du Worker `SERVEUR_JETON_ID` et `SERVEUR_JETON_SECRET`, pour l'installation sur le serveur);
  - section « Extension Chrome » (lien `/atelier-extension.zip` et 4 étapes);
  - section « Service du serveur maison » (commande d'installation et jeton à copier, masqué jusqu'au clic sur « Afficher »).
- La publication crée `dist/client/atelier-extension.zip` (`cd extension && zip -qr ../dist/client/atelier-extension.zip .`) avant `wrangler deploy`.
- [ ] Tests d'abord (route et e2e), puis le code, puis `npm test && npm run test:e2e && npm run typecheck`, puis commit.

### Task 2: Extension — logique pure (lecteurs et décisions)

**Files:** `extension/logique.js`, `tests/extension.test.ts`

**Interfaces** (`globalThis.AtelierLogique`, fichier chargé par `importScripts` dans le service d'arrière-plan et comme script de contenu) :
- `lireUsageClaude(json): { fenetres: { fenetre: string; reste: number; reinit_le: number | null }[]; resetsDisponibles: { expire_le: number | null }[] }`
- `trouverCourriel(json): string | null` : clé `email_address` (profondeur 4 au plus).
- `lirePanneauAntigravity(texte: string, maintenant: number): { fenetre: string; reste: number; reinit_le: number | null }[]`. Groupes : « Gemini » et « Claude and GPT » → `Gemini · …` et `Claude et GPT · …`. Libellés « Weekly limit » et « 5h limit » (et leurs équivalents français). « NN% left ». Délai « Resets in 5d 12h » (j, h, m).
- `courrielDansTexte(texte): string | null`
- `doitEnvoyer(precedent: { empreinte: string; quand: number } | undefined, empreinte: string, maintenant: number): boolean` : 1 minute minimum, signe de vie toutes les 15 minutes.
- `temoinsDeSession(temoins: chrome.cookies.Cookie[]): chrome.cookies.Cookie[]` : sans les témoins de Cloudflare (`__cf*`, `cf_*`, `_cfuvid`).
- `adresseCompteGoogle(courriel: string, suite: string): string` : `https://accounts.google.com/AccountChooser?Email=…&continue=…`.
- [ ] Tests d'abord (avec le texte exact du panneau, d'après la capture du propriétaire), puis la logique, puis commit.

### Task 3: Extension — manifeste, scripts de page, arrière-plan, fenêtre et options

**Files:** `extension/manifest.json`, `extension/claude-page.js` (monde MAIN), `extension/claude-relais.js`, `extension/antigravity.js`, `extension/atelier.js`, `extension/fond.js`, `extension/fenetre.html`, `extension/fenetre.js`, `extension/options.html`, `extension/options.js`, `extension/icone-128.png`, `tests/e2e/extension.spec.mjs`

- `fond.js` reçoit `{ type: "lecture", source: "claude" | "antigravity", courriel, fenetres, resetsDisponibles? }`, `{ type: "compte-claude", courriel }` et `{ type: "ouvrir", compteType, courriel, adresse }`.
- L'état est gardé dans `chrome.storage.local` : `etat.atelier` (`ok` / `reconnecter` / `erreur`, avec l'heure), `lectures[compte]`, `sessionsClaude[courriel]`, `claudeActif` et `googleActif`.
- **Test e2e :**
  - Chromium charge une copie de l'extension; l'adresse d'Atelier est remplacée par un serveur local de test.
  - Les pages `https://claude.ai/...` et `https://antigravity.google.com/...` sont simulées par `context.route`.
  - On vérifie que la page claude.ai qui charge son usage provoque un `POST /api/quotas/lecture` (origine `ecran`, bon courriel, fenêtres), et que l'ouverture du panneau Antigravity provoque un envoi Google.
- [ ] Tests d'abord, puis le code, puis commit.

### Task 4: Service du serveur — lecteur de l'écran `/usage`

**Files:** `serveur/lecteur_usage.py`, `serveur/test_lecteur_usage.py`

- `lire_ecran(texte: str, maintenant: datetime) -> dict | None` → `{ "courriel": str | None, "fenetres": [{ "fenetre", "reste", "reinit_le" }] }`. Elle retire les codes ANSI, reconnaît `% used` et `% left`, et lit les réinitialisations « Resets 5am (Europe/Vienna) », « Resets Dec 2 at 12am (Europe/Vienna) », « Resets 11am », « Resets Nov 27 », « Resets in 2h » (fuseau par défaut : `America/Toronto`).
- [ ] Tests d'abord (exemples réels d'écrans de Claude Code), puis le code (`python3 -m unittest`), puis commit.

### Task 5: Service du serveur — pilote, envoi, Docker et installation

**Files:** `serveur/service.py`, `serveur/Dockerfile`, `serveur/compose.yml`, `serveur/installer.sh`, `serveur/LISEZMOI.md`, `serveur/test_service.py`

- `service.py` : `boucle()` toutes les 15 minutes; `lire_compte(dossier) -> str` (pseudo-terminal, `claude` avec `CLAUDE_CONFIG_DIR`, `/usage`, 45 s au plus); `envoyer(lecture, cfg)` (`POST /api/quotas/lecture`, origine `serveur`, en-têtes `CF-Access-Client-Id` et `CF-Access-Client-Secret`). La commande `connecter <compte>` sert à la première connexion.
- `installer.sh` demande le jeton (saisie cachée), écrit `.env` (`chmod 600`), construit l'image, guide la connexion des deux comptes, puis `docker compose up -d`.
- [ ] Tests (envoi simulé, lecture d'un faux `claude`), puis commit.

### Task 6: Préparation en ligne, passation et fiche

- Clé VAPID créée et posée comme secret du Worker. Jeton de service « atelier-serveur » créé, ajouté au cadenas (politique « Service Auth » limitée à ce jeton) et posé comme secrets `SERVEUR_JETON_ID` et `SERVEUR_JETON_SECRET`. Ces valeurs passent par l'API Cloudflare sans jamais être affichées.
- `PASSATION.md`, `ETAT.md`, `AGENTS.md` (commandes de l'extension et du serveur).
- Relecture finale de la branche.

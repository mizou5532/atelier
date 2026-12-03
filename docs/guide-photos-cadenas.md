# Laisser Atelier photographier tes sites protégés (Pistes et les autres)

Tes sites `…workers.dev` sont fermés par un cadenas Cloudflare Access : on demande ton courriel.
Le photographe d'Atelier n'a pas de courriel. On lui donne donc un **jeton de service** :
une clé qui ouvre le cadenas, seulement pour lui.

- Le jeton ne part **que** vers le site photographié, jamais vers un autre (polices, statistiques…).
- Les photos restent dans Atelier, lui-même fermé par ton cadenas.
- Atelier ne se photographie pas lui-même.

Environ 5 minutes. **Ne colle jamais le jeton dans une conversation**, seulement dans les écrans indiqués.

## 1. Créer le jeton (Cloudflare Zero Trust)
1. Ouvre https://one.dash.cloudflare.com et choisis ton compte.
2. Va dans **Access → Service credentials → Service Tokens** (selon la version : « Service Auth → Service Tokens »).
3. **Create Service Token** : nom `atelier-photos`, durée **Non-expiring** (ou 1 an).
4. Copie le **Client ID** et le **Client Secret** dans un endroit sûr. Le secret ne s'affiche qu'une fois.

## 2. Ouvrir le cadenas de chaque site au jeton
Pour **chaque** site à photographier (Pistes, puis les futurs) :
1. **Access → Applications** → l'application du site (ex. `pistes.hamzahlal86.workers.dev`) → **Edit**.
2. Onglet **Policies → Add a policy** : nom `Photos d'Atelier`, **Action : Service Auth**.
3. **Include → Service Token → `atelier-photos`** → **Save**.

Ta règle existante (ton courriel) reste en place : toi, tu te connectes comme avant.

## 3. Donner le jeton à Atelier (GitHub)
1. https://github.com/mizou5532/atelier → **Settings → Secrets and variables → Actions**.
2. **New repository secret** : `ATELIER_PHOTO_ID` = le Client ID.
3. **New repository secret** : `ATELIER_PHOTO_SECRET` = le Client Secret.
4. **Actions → Publier Atelier → Run workflow** (ou attends la prochaine mise en ligne).

## 4. Vérifier
Dans Atelier, ouvre la fiche de Pistes → **Reprendre la photo du site**.
Si le message parle encore de cadenas, vérifie l'étape 2 (la règle « Service Auth » de ce site).

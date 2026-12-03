# Service du serveur maison d'Atelier

Il lit les quotas de tes deux comptes Claude toutes les 15 minutes avec **Claude Code officiel** (la commande `/usage`), et les envoie à Atelier. Il ne lit jamais les fichiers de connexion de Claude Code : seulement ce que Claude Code affiche, et le courriel du compte.

## Installer (une seule fois)

Sur ton Mac, dans le Terminal :

```bash
ssh volcan@serveur
```

```bash
git clone https://github.com/mizou5532/atelier.git ~/services/atelier-src && ~/services/atelier-src/serveur/installer.sh
```

Le script te guide :
1. Il demande le jeton du serveur (Client ID et Client Secret), à créer d'abord dans Cloudflare Zero Trust comme expliqué dans Atelier : Réglages → Service du serveur maison.
2. Il construit le service.
3. Il ouvre Claude Code pour chaque compte : tape `/login`, choisis ton abonnement, ouvre le lien sur ton Mac avec le **bon** compte, colle le code, puis `/exit`.
4. Il fait un essai, puis démarre le service.

## Au quotidien

- Voir ce qu'il fait : `docker logs -f atelier-quotas`
- Une lecture d'essai sans rien envoyer : `cd ~/services/atelier-src/serveur && docker compose run --rm lecteur python3 /app/service.py essai claude1`
- Reconnecter un compte : `docker compose run --rm lecteur python3 /app/service.py connecter claude1`
- Arrêter : `docker compose down` · Mettre à jour : `git pull && docker compose up -d --build`

## Vérifier qu'il ne consomme rien

Quand tu n'utilises pas Claude pendant une heure, la « session 5 h » d'Atelier ne doit pas bouger d'une lecture à l'autre. Si elle monte toute seule, arrête le service (`docker compose down`) et dis-le à ton IA.

## Le risque, en clair

Depuis février 2026, Anthropic réserve la connexion des abonnements à Claude Code et claude.ai. Ici, c'est bien Claude Code, mais lancé par un programme : le risque est faible, pas nul. Tu as dit oui le 3 décembre 2026.

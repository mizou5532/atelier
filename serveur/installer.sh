#!/usr/bin/env bash
# Installe le service du serveur maison d'Atelier (à lancer sur le serveur, une seule fois).
set -euo pipefail
cd "$(dirname "$0")"

command -v docker >/dev/null || { echo "Docker est requis sur ce serveur."; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "« docker compose » est requis."; exit 1; }

if [ ! -f .env ]; then
  echo "1) Le jeton du serveur : dans Atelier, Réglages → Service du serveur maison → « Afficher le jeton »."
  read -rp "   Colle l'identifiant (se termine par .access) : " JETON_ID
  read -rsp "   Colle le secret (il ne s'affiche pas) : " JETON_SECRET; echo
  umask 077
  printf 'ATELIER_URL=https://atelier.hamzahlal86.workers.dev\nJETON_ID=%s\nJETON_SECRET=%s\n' "$JETON_ID" "$JETON_SECRET" > .env
  echo "   Jeton gardé dans serveur/.env (lisible par toi seulement)."
fi

mkdir -p donnees
# Le service tourne avec l'utilisateur 1000 (« node ») dans le conteneur.
chown 1000:1000 donnees 2>/dev/null || sudo chown 1000:1000 donnees

echo "2) Construction du service (quelques minutes la première fois)…"
docker compose build

for compte in claude1 claude2; do
  if docker compose run --rm lecteur python3 /app/service.py essai "$compte" >/dev/null 2>&1; then
    echo "3) $compte est déjà connecté."
    continue
  fi
  echo
  echo "3) Connexion de $compte (ton compte Claude ${compte#claude})."
  echo "   Claude Code va s'ouvrir. Accepte le dossier de travail, tape /login et choisis l'abonnement Claude (Pro ou Max)."
  echo "   Ouvre le lien affiché sur ton Mac, connecte-toi au BON compte, colle le code ici, puis tape /exit."
  read -rp "   Appuie sur Entrée quand tu es prêt… " _
  docker compose run --rm lecteur python3 /app/service.py connecter "$compte" || true
done

echo
echo "4) Essai d'une lecture (rien n'est envoyé) :"
docker compose run --rm lecteur python3 /app/service.py essai claude1 || echo "   Lecture impossible pour l'instant : regarde « docker logs atelier-quotas » plus tard."

docker compose up -d
echo
echo "C'est en marche : tes quotas Claude arrivent dans Atelier toutes les 15 minutes."
echo "Pour voir ce qu'il fait : docker logs -f atelier-quotas"

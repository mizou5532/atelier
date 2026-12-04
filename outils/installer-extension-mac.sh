#!/bin/bash
# Atelier – quotas : installe l'extension Chrome dans un dossier fixe et la garde à jour toute seule (macOS).
# Installation, une seule fois, dans le Terminal :
#   curl -fsSL https://raw.githubusercontent.com/mizou5532/atelier/main/outils/installer-extension-mac.sh | bash
# Ensuite, macOS relance ce script avec --mise-a-jour toutes les 30 minutes, en arrière-plan (aucune fenêtre),
# et l'extension se recharge d'elle-même quand une nouvelle version est arrivée dans le dossier.
# Écrit pour le bash de macOS (version 3.2).
set -euo pipefail

SUPPORT="$HOME/Library/Application Support"
DOSSIER="$SUPPORT/AtelierExtension"
SCRIPT="$SUPPORT/AtelierExtension-mise-a-jour.sh"
ARCHIVE="https://github.com/mizou5532/atelier/archive/refs/heads/main.zip"
CE_SCRIPT="https://raw.githubusercontent.com/mizou5532/atelier/main/outils/installer-extension-mac.sh"
MANIFESTE="https://raw.githubusercontent.com/mizou5532/atelier/main/extension/manifest.json"
ETIQUETTE="com.atelier.extension-mise-a-jour"
PLIST="$HOME/Library/LaunchAgents/$ETIQUETTE.plist"

version() { [ -f "$1/manifest.json" ] && sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$1/manifest.json" | head -1; return 0; }

mettre_a_jour() {
  local tmp source locale distante
  locale="$(version "$DOSSIER")"
  # D'abord la version en ligne (un tout petit fichier) : on ne télécharge tout que s'il y a du nouveau.
  distante="$(curl -fsSL -H 'Cache-Control: no-cache' "$MANIFESTE" 2>/dev/null | sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' | head -1 || true)"
  if [ -n "$distante" ] && [ "$distante" = "$locale" ]; then echo "$locale"; return 0; fi
  tmp="$(mktemp -d)"
  if ! curl -fsSL "$ARCHIVE" -o "$tmp/atelier.zip" || ! unzip -q "$tmp/atelier.zip" -d "$tmp"; then
    rm -rf "$tmp"; echo "Téléchargement impossible (connexion Internet ?)." >&2; return 1
  fi
  source="$(ls -d "$tmp"/*/extension 2>/dev/null | head -1 || true)"
  if [ -z "$source" ] || [ ! -f "$source/manifest.json" ]; then
    rm -rf "$tmp"; echo "Dossier « extension » introuvable dans l'archive." >&2; return 1
  fi
  distante="$(version "$source")"
  if [ "$distante" != "$locale" ]; then
    mkdir -p "$DOSSIER"
    find "$DOSSIER" -mindepth 1 -delete
    cp -R "$source"/. "$DOSSIER"/
  fi
  rm -rf "$tmp"
  echo "$distante"
}

if [ "${1:-}" = "--mise-a-jour" ]; then
  mettre_a_jour >/dev/null 2>&1 || true   # silencieux : on réessaie dans 30 minutes
  exit 0
fi

echo
echo "Installation de l'extension Atelier – quotas…"
mkdir -p "$SUPPORT"
VERSION="$(mettre_a_jour)" || { echo "  Ça n'a pas marché : vérifie ta connexion Internet, puis recolle la commande."; exit 1; }
echo "  Version $VERSION copiée dans : $DOSSIER"

curl -fsSL "$CE_SCRIPT" -o "$SCRIPT"
chmod +x "$SCRIPT"

if [ "$(uname)" = "Darwin" ]; then
  mkdir -p "$HOME/Library/LaunchAgents"
  cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$ETIQUETTE</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$SCRIPT</string><string>--mise-a-jour</string></array>
  <key>StartInterval</key><integer>1800</integer>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
PLIST
  launchctl bootout "gui/$(id -u)/$ETIQUETTE" >/dev/null 2>&1 || true
  launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null || launchctl load -w "$PLIST"
  echo "  Mises à jour automatiques activées (toutes les 30 minutes, en arrière-plan)."
  printf '%s' "$DOSSIER" | pbcopy
fi

echo
echo "Dernière étape (une seule fois), dans Chrome :"
echo "  1. Va à chrome://extensions et retire l'ancienne « Atelier – quotas » si elle est là."
echo "  2. Active « Mode développeur » (en haut à droite)."
echo "  3. Clique « Charger l'extension non empaquetée ». Dans la fenêtre, appuie sur Cmd+Maj+G,"
echo "     colle le chemin (déjà copié), Entrée, puis « Sélectionner »."
echo "     Chemin : $DOSSIER"
echo
[ "$(uname)" = "Darwin" ] && open -a "Google Chrome" >/dev/null 2>&1 || true

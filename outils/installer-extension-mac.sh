#!/bin/bash
# Atelier – quotas : installe l'extension Chrome dans un dossier fixe et la garde à jour toute seule (macOS).
# Installation, une seule fois, dans le Terminal :
#   curl -fsSL https://raw.githubusercontent.com/mizou5532/atelier/main/outils/installer-extension-mac.sh | bash
# Ensuite, macOS relance ce script avec --mise-a-jour toutes les 30 minutes,
# et l'extension se recharge d'elle-même quand une nouvelle version est arrivée dans le dossier.
set -euo pipefail

SUPPORT="$HOME/Library/Application Support"
DOSSIER="$SUPPORT/AtelierExtension"
SCRIPT="$SUPPORT/AtelierExtension-mise-a-jour.sh"
ARCHIVE="https://github.com/mizou5532/atelier/archive/refs/heads/main.zip"
CE_SCRIPT="https://raw.githubusercontent.com/mizou5532/atelier/main/outils/installer-extension-mac.sh"
ETIQUETTE="com.atelier.extension-mise-a-jour"
PLIST="$HOME/Library/LaunchAgents/$ETIQUETTE.plist"

version() { [ -f "$1/manifest.json" ] && sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$1/manifest.json" | head -1; return 0; }

mettre_a_jour() {
  local tmp source
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN
  curl -fsSL "$ARCHIVE" -o "$tmp/atelier.zip"
  unzip -q "$tmp/atelier.zip" -d "$tmp"
  source="$(ls -d "$tmp"/*/extension 2>/dev/null | head -1)"
  [ -n "$source" ] && [ -f "$source/manifest.json" ] || { echo "Dossier « extension » introuvable dans l'archive." >&2; return 1; }
  if [ "$(version "$source")" != "$(version "$DOSSIER")" ]; then
    mkdir -p "$DOSSIER"
    find "$DOSSIER" -mindepth 1 -delete
    cp -R "$source"/. "$DOSSIER"/
  fi
  version "$source"
}

if [ "${1:-}" = "--mise-a-jour" ]; then
  mettre_a_jour >/dev/null 2>&1 || true   # silencieux : on réessaie dans 30 minutes
  exit 0
fi

echo
echo "Installation de l'extension Atelier – quotas…"
mkdir -p "$SUPPORT"
VERSION="$(mettre_a_jour)"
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
  echo "  Mises à jour automatiques activées (toutes les 30 minutes)."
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

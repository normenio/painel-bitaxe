#!/usr/bin/env bash
# Instala (ou atualiza) a extensão Painel Bitaxe no usuário atual.
set -euo pipefail
UUID="painel-bitaxe@normenio.github.io"
SRC="$(cd "$(dirname "$0")" && pwd)/$UUID"
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"

mkdir -p "$DEST"
cp -r "$SRC"/. "$DEST"/
glib-compile-schemas "$DEST/schemas"
echo "Instalada em $DEST"

if ! gnome-extensions enable "$UUID" 2>/dev/null; then
  # O GNOME ainda não conhece a extensão: entra na lista e liga na próxima sessão.
  LIST=$(gsettings get org.gnome.shell enabled-extensions)
  case "$LIST" in
    *"'$UUID'"*) ;;
    "@as []"|"[]") gsettings set org.gnome.shell enabled-extensions "['$UUID']" ;;
    *) gsettings set org.gnome.shell enabled-extensions "${LIST%]}, '$UUID']" ;;
  esac
fi
echo "Ativada. No Wayland, saia da sessão e entre de novo para carregar esta versão."

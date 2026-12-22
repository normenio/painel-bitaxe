#!/usr/bin/env bash
# Gera o zip para enviar ao extensions.gnome.org, na pasta indicada (padrão: esta).
set -euo pipefail
UUID="painel-bitaxe@normenio.github.io"
OUT="$(realpath "${1:-.}")"
cd "$(dirname "$0")"
gjs -m testes/testar.js 2>/dev/null
gnome-extensions pack --force --out-dir="$OUT" \
  --extra-source=bitaxe.js --extra-source=historico.js --extra-source=graficos.js \
  --extra-source=i18n.js --extra-source=icons \
  --schema=schemas/org.gnome.shell.extensions.painel-bitaxe.gschema.xml "$UUID"
echo "Pacote: $OUT/$UUID.shell-extension.zip"

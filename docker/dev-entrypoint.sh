#!/bin/sh
set -e

# Sincroniza os volumes de node_modules com o lockfile (rápido: usa o store da imagem).
# O install só roda quando as dependências mudaram ou o volume é novo (-V). Sem isso, todo
# reinício do container reescreve ~1 a 2 GB de node_modules e o disco virtual do Docker cresce.
MARCA=/app/node_modules/.deps-hash
HASH=$(cat pnpm-lock.yaml pnpm-workspace.yaml package.json apps/*/package.json packages/*/package.json | sha256sum | cut -d' ' -f1)
if [ ! -f "$MARCA" ] || [ "$(cat "$MARCA")" != "$HASH" ]; then
  pnpm install --frozen-lockfile --offline
  echo "$HASH" > "$MARCA"
fi
# A API (CJS) e o web importam o build do shared.
pnpm --filter @torres/shared build

exec "$@"

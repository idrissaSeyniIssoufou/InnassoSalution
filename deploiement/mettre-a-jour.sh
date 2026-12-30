#!/usr/bin/env bash
# Sauvegarde, récupère la dernière version, puis relance.
set -euo pipefail
cd "$(dirname "$0")"
./sauvegarder.sh
git pull --ff-only
docker compose up -d --build
docker image prune -f >/dev/null
docker compose ps

#!/usr/bin/env bash
# Copie la base, les photos et les réglages dans sauvegardes/, et garde les 14 dernières.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
dossier="sauvegardes/$(date +%Y-%m-%d_%Hh%M%S)"
mkdir -p "$dossier.encours"
docker compose exec -T db pg_dump -U innasso -Fc innasso > "$dossier.encours/base.dump"
docker compose exec -T api tar -C /files -cf - . > "$dossier.encours/fichiers.tar"
cp .env "$dossier.encours/reglages.env"
mv "$dossier.encours" "$dossier"
find sauvegardes -mindepth 1 -maxdepth 1 -type d -name '20*' ! -name '*.encours' | sort | head -n -14 | xargs -r rm -rf
echo "Sauvegarde faite : $dossier"

#!/usr/bin/env bash
# Remplace toutes les données par celles d'une sauvegarde : ./restaurer.sh sauvegardes/AAAA-MM-JJ_...
set -euo pipefail
cd "$(dirname "$0")"
source_=${1:?Indiquer le dossier de la sauvegarde}
[ -s "$source_/base.dump" ] && [ -s "$source_/fichiers.tar" ] || { echo "Sauvegarde incomplète."; exit 1; }
read -rp "Les données actuelles seront remplacées par $source_. Écrire OUI pour continuer : " ok
[ "$ok" = OUI ] || exit 1
docker compose stop api
docker compose exec -T db dropdb -U innasso --force --if-exists innasso
docker compose exec -T db createdb -U innasso -T template0 innasso
docker compose exec -T db pg_restore -U innasso -d innasso --exit-on-error < "$source_/base.dump"
docker compose run --rm -T --no-deps --entrypoint sh api -c 'find /files -mindepth 1 -delete && tar -C /files -xf -' < "$source_/fichiers.tar"
docker compose up -d
echo "Données restaurées."

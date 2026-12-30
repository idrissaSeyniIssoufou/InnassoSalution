#!/usr/bin/env bash
# Première installation : pose trois questions, crée les mots de passe, puis lance tout.
set -euo pipefail
cd "$(dirname "$0")"

if [ -e .env ]; then
  echo "Déjà installé. Pour mettre à jour : ./mettre-a-jour.sh"
  exit 1
fi
read -rp "Nom de domaine (exemple : innassosolution.com) : " domaine
[[ "$domaine" =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || { echo "Nom de domaine incorrect."; exit 1; }
read -rp "Téléphone de l'administrateur (exemple : +22790123456) : " telephone
telephone=${telephone// /}
[[ "$telephone" =~ ^\+[0-9]{8,15}$ ]] || { echo "Numéro incorrect. Il commence par + et l'indicatif du pays."; exit 1; }
read -rsp "Mot de passe pour la période d'essai (12 caractères au minimum) : " essai; echo
[ ${#essai} -ge 12 ] || { echo "Mot de passe trop court."; exit 1; }

docker compose version >/dev/null
empreinte=$(printf '%s\n%s\n' "$essai" "$essai" | docker run --rm -i caddy:2-alpine caddy hash-password 2>/dev/null | grep '^\$' | tail -1)
[ -n "$empreinte" ] || { echo "Le mot de passe n'a pas pu être protégé."; exit 1; }

umask 077
cat > .env <<FIN
DOMAINE=$domaine
ADMIN_PHONE=$telephone
# prive : mot de passe commun. public : ouvert à tous.
ACCES=prive
ESSAI_MOT_DE_PASSE='$empreinte'
# log : les codes de connexion restent dans le journal, aucun SMS ne part.
SMS=log
# Ne jamais changer ni partager les deux lignes suivantes.
DB_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 32)
FIN

docker compose up -d --build
echo
echo "C'est lancé. Dans une minute ou deux : https://$domaine et https://admin.$domaine"
echo "Nom d'utilisateur de la période d'essai : essai"

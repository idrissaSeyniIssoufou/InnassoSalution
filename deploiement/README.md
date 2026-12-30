# Mise en ligne

Un seul serveur suffit pour commencer. Il héberge le site, le back-office, l'API et la base.

| Adresse | Contenu |
| --- | --- |
| `https://votre-domaine` | le site des clients et des prestataires |
| `https://admin.votre-domaine` | le back-office |
| `https://votre-domaine/api` | l'API, aussi utilisée par l'application mobile |

## Ce qu'il faut

- Un serveur (VPS) sous Ubuntu 24.04, avec 2 processeurs, 4 Go de mémoire et 40 Go de disque.
- Un nom de domaine, avec trois enregistrements `A` vers l'adresse IP du serveur : `@`, `www` et `admin`.
- Les ports 80 et 443 ouverts.

## Installer

Attendre que les trois adresses mènent au serveur, puis s'y connecter en SSH :

```bash
curl -fsSL https://get.docker.com | sh
```

```bash
git clone -b claude/great-pasteur-c989tt https://github.com/idrissaSeyniIssoufou/InnassoSalution.git
```

```bash
cd InnassoSalution/deploiement && ./installer.sh
```

Le script demande le domaine, le téléphone de l'administrateur et un mot de passe d'essai. Il crée les autres mots de passe, obtient les certificats HTTPS et lance tout.

## Période d'essai

Au départ, le site demande le nom `essai` et le mot de passe choisi. Aucun SMS ne part. Pour lire un code de connexion, dans ce dossier :

```bash
docker compose logs api --tail 20
```

## Sauvegarder

Chaque nuit à 2 h, en gardant les 14 dernières copies :

```bash
(crontab -l 2>/dev/null; echo "0 2 * * * $PWD/sauvegarder.sh >> $PWD/sauvegardes.log 2>&1") | crontab -
```

Les copies restent sur le serveur. Il faut aussi en garder une ailleurs, à l'abri : elles contiennent des pièces d'identité et les mots de passe.

Pour revenir à une copie : `./restaurer.sh sauvegardes/…`

## Mettre à jour

```bash
./mettre-a-jour.sh
```

## Ouvrir au public

Seulement quand tout ceci est fait :

- [ ] l'envoi des SMS est branché dans l'API, et `SMS` ne vaut plus `log` ;
- [ ] le téléphone, l'e-mail et l'adresse sont remplis sur le site ;
- [ ] les conditions et la confidentialité sont validées par un juriste ;
- [ ] les sauvegardes sont copiées hors du serveur et une restauration a été essayée ;
- [ ] quelqu'un confirme chaque jour les paiements par mobile money.

Mettre alors `ACCES=public` dans `.env`, puis :

```bash
docker compose up -d
```

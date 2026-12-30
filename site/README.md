# Site InnassoSolution

Le site public, pour les clients et les prestataires (Angular 22). Il parle à la même API que l'application mobile.

## Lancer

L'API doit tourner sur `http://localhost:8080` (voir `../docker-compose.yml`).

```bash
npm ci
npm start
```

Le site s'ouvre sur `http://localhost:4200`. En développement, le code de connexion s'affiche dans le journal de l'API : aucun SMS ne part.

## Vérifier

```bash
npm test -- --watch=false
npm run build
```

## Organisation

- `src/app/api.ts` : appels à l'API, session et types.
- `src/app/ui.ts` : dates (heure de Niamey), montants et composants communs.
- `src/app/lang.ts` : textes français et anglais de l'accueil. Les autres pages sont en français.
- `src/app/pages/` : `home`, `login`, `search` (recherche, profil, réservation), `request` (demandes et devis), `booking` (missions, paiement, problème), `messages`, `pro` et `profile` (espace prestataire), `account`, `info` (aide et conditions).

## Mise en ligne

Servir `dist/site/browser` avec un serveur web qui relaie `/api` vers l'API et renvoie `index.html` pour les autres adresses.

À faire avant l'ouverture :

- compléter le téléphone, l'e-mail et l'adresse (`CONTACT` dans `src/app/pages/info.ts`) ;
- faire écrire et valider le texte de la page Conditions par un juriste (même fichier) ;
- brancher l'envoi des SMS et le mobile money dans l'API.

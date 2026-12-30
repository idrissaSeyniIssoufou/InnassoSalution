# InnassoSolution, back-office

Administration de la plateforme : dossiers des prestataires, utilisateurs, catalogue des métiers,
demandes et missions, litiges, paiements et indicateurs. Angular 22, sans autre bibliothèque.

## Démarrer

À la racine du dépôt, lancer l'API et la base avec `docker compose up`, puis ici :

```bash
npm install
```

```bash
npm start
```

Ouvrir http://localhost:4300 et se connecter avec le numéro administrateur de développement,
`+22790000000`. Le code SMS s'écrit dans le journal de l'API.

## Vérifier

```bash
npm test -- --watch=false
```

```bash
npm run build
```

## Mettre en ligne

Le dossier `dist/backoffice/browser` est un site statique. Le serveur web doit :

- renvoyer `index.html` pour les adresses inconnues ;
- relayer `/api` vers l'API, sous la même adresse et en HTTPS. En développement, `proxy.conf.json` s'en charge.

## À savoir

- La connexion dure le temps de l'onglet : le poste peut être partagé.
- Les pièces d'identité et les photos de litige sont chargées avec le jeton, jamais par une adresse publique.
- Confirmer un paiement mobile money ou un retrait se fait à la main, après vérification du compte marchand.
- Clore un litige envoie l'explication aux deux personnes. Un remboursement n'est pas automatique : la règle reste à définir.

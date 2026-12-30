# Application mobile InnassoSolution

Une seule application Android et iOS (Flutter) pour les clients et les prestataires : le rôle choisi à l'inscription décide des onglets.

## Lancer en local

Démarrer l'API depuis la racine du dépôt :

```bash
docker compose up --build
```

Émulateur Android :

```bash
flutter run
```

Simulateur iOS :

```bash
flutter run --dart-define=API_URL=http://localhost:8080
```

Le code de connexion s'affiche dans le journal du service `api`.

## Vérifier

```bash
flutter analyze && flutter test
```

## Version publiée

L'adresse de l'API doit être en `https`, sinon l'application refuse de démarrer.

```bash
flutter build appbundle --dart-define=API_URL=https://adresse-de-l-api
```

La clé de signature Android se décrit dans `android/key.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`). Ce fichier et la clé ne vont jamais dans le dépôt. Sans lui, la version est signée avec la clé de test, que le Play Store refuse.

## Organisation

| Fichier | Contenu |
|---|---|
| `lib/api.dart` | Appels à l'API, session, données |
| `lib/ui.dart` | Charte graphique et composants communs |
| `lib/auth.dart`, `lib/account.dart` | Connexion, compte, notifications |
| `lib/client.dart` | Recherche, demandes, devis, réservation |
| `lib/booking.dart` | Missions, messages, paiement, avis, litiges |
| `lib/provider.dart` | Demandes reçues, devis, gains, profil et justificatifs |

## Limites actuelles

- Les messages sont relevés toutes les 5 secondes, écran ouvert ; pas encore de notifications push.
- La recherche affiche une liste, sans carte.
- Les horaires sont affichés à l'heure de Niamey.

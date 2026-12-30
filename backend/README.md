# API InnassoSolution

API commune à l'application mobile, au site web et au back-office.
Java 21, Spring Boot, PostgreSQL 16 avec PostGIS. Le schéma est géré par Flyway (`src/main/resources/db/migration`).

## Lancer en local

```bash
docker compose up --build
```

- Documentation interactive : http://localhost:8080/swagger-ui.html
- Les codes SMS s'affichent dans le journal du service `api`.
- Le compte administrateur de développement est le `+22790000000`.

## Tester

Les tests recréent la base `innasso_test` sur `localhost:5432` (utilisateur et mot de passe `innasso`).

```bash
docker compose up -d db
```

```bash
cd backend && mvn test
```

Un autre serveur : `INNASSO_TEST_DB_SERVER`, `INNASSO_TEST_DB_USER`, `INNASSO_TEST_DB_PASSWORD`.

## Configuration

| Variable | Rôle |
|---|---|
| `INNASSO_DB_URL`, `INNASSO_DB_USER`, `INNASSO_DB_PASSWORD` | Base de données. L'utilisateur doit pouvoir créer les extensions `postgis` et `btree_gist`, ou elles doivent déjà exister. |
| `INNASSO_JWT_SECRET` | Clé des jetons, 32 caractères au minimum, secrète. |
| `INNASSO_FILES_DIR` | Dossier des photos et justificatifs (`/files` dans l'image Docker). À sauvegarder avec la base, sur un disque chiffré. |
| `INNASSO_SMS` | `log` en développement. En production, implémenter `SmsSender` ; sans elle, l'API refuse de démarrer. |
| `INNASSO_ADMIN_PHONE` | Numéro du premier administrateur. |
| `INNASSO_WEB_ORIGINS` | Adresses du site et du back-office, séparées par des virgules. |

## Écarts avec le MLD du cahier des charges v1.1

| Écart | Raison |
|---|---|
| `provider_categories` remplace `provider_profiles.category_id` | Un prestataire peut exercer plusieurs métiers. |
| `service_packages`, `bookings.package_id` | Réservation directe à prix fixe (C06). |
| `wallets.commission_due` | Commission des missions payées en espèces, retenue sur le prochain paiement mobile money. |
| `login_codes`, pas de `users.password_hash` | Connexion par code SMS (C01), sans mot de passe. |
| `service_categories.verification_level` | Le niveau de vérification dépend du métier (6.3). |
| `district`, `service_mode`, `quotes.available_at`, `intervention_radius_km` | Présents dans les maquettes. |
| `stored_files`, `dispute_attachments`, et des `*_file_id` à la place des `*_url` | Chaque fichier a un propriétaire et des lecteurs contrôlés. |
| Montants sans décimales, dates avec fuseau horaire | Le FCFA n'a pas de centimes. |

## Règles à connaître

- L'adresse exacte du client n'est transmise qu'au prestataire choisi.
- Ajouter un métier relance la vérification du prestataire.
- Le prestataire confirme avoir reçu les espèces ; un administrateur confirme le mobile money, en attendant l'agrégateur.
- Fichiers : JPEG ou PNG, et PDF pour les justificatifs, 10 Mo au plus. Les images sont réencodées, ce qui retire leur position GPS. Les PDF sont gardés tels quels.
- Portraits et réalisations sont publics. Un justificatif n'est lisible que par son propriétaire et l'administration, et chaque lecture par un administrateur est journalisée.
- Un prestataire n'est validé que si les pièces de son niveau sont présentes : identité ; plus domicile et référence (renforcé) ; plus diplôme ou attestation (professionnel).
- Une question du catalogue retirée, ou dont le type change, est archivée : les anciennes réponses restent lisibles.
- Changer le niveau d'un métier ne remet pas en cause les prestataires déjà validés ; il vaut pour les prochains dossiers.
- L'administration lit les messages d'une mission seulement si un problème y a été signalé, et chaque lecture est journalisée.
- Une demande sans réponse peut être relancée une fois par jour.
- Un litige ouvert bloque le paiement mobile money.
- Un remboursement après confirmation est refusé par la base : la règle reste à définir.

## Pas encore fait

Passerelle SMS, agrégateur mobile money, notifications push,
suppression de compte, limite globale d'envoi des SMS.
Les fichiers sont sur le disque du serveur ; pour plusieurs serveurs, passer `FileStore` à un stockage compatible S3.
Les tables des fonctions V2 (favoris, abonnements, mises en avant) existent, sans API.

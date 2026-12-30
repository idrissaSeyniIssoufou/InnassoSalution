# Aperçu de l'application mobile

L'application mobile dans un navigateur, sur deux téléphones côte à côte. Pour essayer seulement, jamais en ligne.

Depuis la racine du dépôt :

```bash
docker compose up -d --build
```

Ouvrir `http://localhost:4400`.

`app/` est produit à partir de `mobile/` : ne pas le modifier à la main. Pour le refaire après un changement, avec Flutter :

```bash
cd mobile && flutter create --platforms=web . && flutter build web --no-web-resources-cdn --dart-define=API_URL=http://localhost:8080
```

Copier ensuite `mobile/build/web` dans `app/`, sans garder de `canvaskit/` autre chose que `canvaskit.js` et `canvaskit.wasm`, et reprendre la dernière ligne de `flutter_bootstrap.js`.

import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:innasso/api.dart';
import 'package:innasso/client.dart';
import 'package:innasso/main.dart';
import 'package:innasso/provider.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

const _client = {'id': 1, 'firstName': 'Aïcha', 'lastName': 'Issa', 'phone': '+22790112233', 'role': 'CLIENT', 'city': 'Niamey', 'district': 'Plateau'};
const _trades = [
  {
    'code': 'MECANICIEN',
    'name': 'Mécanicien',
    'description': 'Voiture et moto',
    'verificationLevel': 'STANDARD',
    'fields': [
      {'id': 2, 'label': 'Marque et modèle', 'type': 'TEXT', 'required': true, 'options': null},
    ],
  },
];

http.Response _json(Object? body, [int status = 200]) =>
    http.Response.bytes(utf8.encode(jsonEncode(body)), status, headers: {'content-type': 'application/json'});

/// Lance l'application sur une API simulée. Une requête non prévue fait échouer le test.
Future<List<http.Request>> _launch(WidgetTester tester, Map<String, http.Response Function(http.Request)> routes, {String? token}) async {
  FlutterSecureStorage.setMockInitialValues({'token': ?token});
  final calls = <http.Request>[];
  final session = Session(
    Api(
      MockClient((r) async {
        calls.add(r);
        final key = '${r.method} ${r.url.path.replaceFirst('/api/v1', '')}';
        return (routes[key] ?? (throw StateError('Requête non prévue : $key')))(r);
      }),
      Uri.parse('http://api.test'),
    ),
  );
  await session.start();
  await tester.pumpWidget(InnassoApp(session));
  await tester.pumpAndSettle();
  return calls;
}

void main() {
  setUpAll(() async {
    await initializeDateFormatting('fr');
    // La vraie police : celle des tests, bien plus large, fausserait les débordements.
    final font = FontLoader('TitilliumWeb');
    for (final w in [400, 600, 700]) {
      font.addFont(rootBundle.load('assets/fonts/TitilliumWeb-$w.ttf'));
    }
    await font.load();
  });

  testWidgets('un nouveau numéro crée son compte avec le même code', (tester) async {
    var signedUp = false;
    final calls = await _launch(tester, {
      'POST /auth/code': (_) => http.Response('', 204),
      'POST /auth/verify': (r) {
        signedUp = jsonDecode(r.body)['role'] != null;
        return signedUp ? _json({'token': 'jeton', 'user': _client}) : _json({'detail': 'Compte à créer.'}, 409);
      },
      'GET /categories': (_) => _json(_trades),
      'GET /bookings': (_) => _json([]),
    });
    await tester.enterText(find.byType(TextField), '90 11 22 33');
    await tester.tap(find.text('Recevoir le code'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), '123456');
    await tester.tap(find.text('Se connecter'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).at(0), 'Aïcha');
    await tester.enterText(find.byType(TextField).at(1), 'Issa');
    await tester.ensureVisible(find.text('Trouver un prestataire'));
    await tester.tap(find.text('Trouver un prestataire'));
    await tester.ensureVisible(find.text('Créer mon compte'));
    await tester.tap(find.text('Créer mon compte'));
    await tester.pumpAndSettle();

    expect(find.text('De qui avez-vous besoin ?'), findsOneWidget);
    final signup = jsonDecode(calls.lastWhere((c) => c.url.path.endsWith('/verify')).body);
    expect(signup, {'phone': '+22790112233', 'code': '123456', 'firstName': 'Aïcha', 'lastName': 'Issa', 'role': 'CLIENT'});
    expect(calls.last.headers['Authorization'], 'Bearer jeton');
    expect(await const FlutterSecureStorage().read(key: 'token'), 'jeton');
  });

  testWidgets('un jeton expiré ramène à la connexion', (tester) async {
    await _launch(tester, {
      'GET /me': (_) => _json({'detail': 'Expiré'}, 401),
    }, token: 'vieux');
    expect(find.text('Entrez votre numéro'), findsOneWidget);
    expect(await const FlutterSecureStorage().read(key: 'token'), isNull);
  });

  testWidgets('une panne au démarrage garde le compte et propose de réessayer', (tester) async {
    var down = true;
    await _launch(tester, {
      'GET /me': (_) => down ? throw http.ClientException('hors ligne') : _json(_client),
      'GET /categories': (_) => _json(_trades),
      'GET /bookings': (_) => _json([]),
    }, token: 'jeton');
    expect(find.text('Pas de connexion internet. Réessayez.'), findsOneWidget);
    down = false;
    await tester.tap(find.text('Réessayer'));
    await tester.pumpAndSettle();
    expect(find.text('Mécanicien'), findsOneWidget);
  });

  testWidgets('la demande exige les champs du métier, puis part complète', (tester) async {
    tester.view.physicalSize = const Size(1170, 9000); // tout le formulaire à l'écran
    addTearDown(tester.view.resetPhysicalSize);
    final calls = await _launch(tester, {
      'GET /me': (_) => _json(_client),
      'GET /categories': (_) => _json(_trades),
      'GET /bookings': (_) => _json([]),
      'GET /providers': (_) => _json([]),
      'POST /requests': (_) => _json({'id': 7}),
      'GET /requests/7/quotes': (_) => _json([]),
    }, token: 'jeton');
    await tester.tap(find.text('Mécanicien'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Demander des devis'));
    await tester.pumpAndSettle();
    Future<void> fill(String label, String text) => tester.enterText(
      find.descendant(
        of: find.ancestor(of: find.text(label), matching: find.byType(Column)).first,
        matching: find.byType(TextField),
      ),
      text,
    );
    await fill('Votre besoin en quelques mots', 'Freins');
    await fill('Expliquez', 'Ils grincent');
    await fill('Adresse', 'Rue 12');
    await tester.tap(find.text('Publier la demande'));
    await tester.pumpAndSettle();
    expect(calls.any((c) => c.method == 'POST'), isFalse);

    await fill('Marque et modèle', 'Corolla');
    await fill('Budget maximum', '20000');
    await tester.tap(find.text('Publier la demande'));
    await tester.pumpAndSettle();
    final sent = jsonDecode(calls.singleWhere((c) => c.method == 'POST').body);
    expect(sent, containsPair('fields', {'2': 'Corolla'}));
    expect(sent, containsPair('budgetMax', 20000));
    expect(sent, containsPair('district', 'Plateau'));
    expect(find.textContaining('Demande publiée'), findsOneWidget);
  });

  testWidgets('rien ne déborde sur un petit téléphone en grands caractères', (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(320, 640);
    tester.platformDispatcher.textScaleFactorTestValue = 1.6;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    const booking = {
      'id': 5,
      'requestId': null,
      'title': 'Freins qui grincent',
      'clientId': 1,
      'clientName': 'Aïcha Issa',
      'providerId': 2,
      'providerName': 'Moussa Abdoulaye Sani',
      'finalAmount': 1850000,
      'status': 'COMPLETED',
      'serviceMode': 'AT_HOME',
      'address': 'Rue du marché',
      'district': 'Plateau',
      'scheduledStart': '2026-12-30T08:00:00Z',
      'startedAt': '2026-12-30T08:00:00Z',
      'completedAt': '2026-12-30T10:00:00Z',
      'paymentStatus': null,
      'paymentMethod': null,
      'disputed': false,
      'reviewed': false,
    };
    await _launch(tester, {
      'GET /me': (_) => _json(_client),
      'GET /categories': (_) => _json(_trades),
      'GET /bookings': (_) => _json([booking]),
      'GET /bookings/5': (_) => _json(booking),
      'GET /providers': (_) => _json([]),
    }, token: 'jeton');
    await tester.tap(find.text('Missions'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Freins qui grincent'));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('Payer 1'));
    await tester.pumpAndSettle();
    expect(find.text('Comment payez-vous ?'), findsOneWidget);
    await tester.tap(find.byTooltip('Retour'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Retour'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Accueil'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Mécanicien'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Demander des devis'));
    await tester.pumpAndSettle();
    expect(find.text('Publier la demande'), findsOneWidget);
  });

  test('les créneaux respectent les horaires, la durée et l’heure de Niamey', () {
    final monday = DateTime.utc(2027, 1, 4);
    final slots = [
      Slot(const {'weekday': 1, 'startTime': '08:00', 'endTime': '12:00'}),
    ];
    final starts = startsFor(monday, slots, 120, DateTime.utc(2027, 1, 4, 7, 30)); // 8 h 30 à Niamey
    expect(starts, [DateTime.utc(2027, 1, 4, 8), DateTime.utc(2027, 1, 4, 9)]); // 9 h et 10 h
    expect(startsFor(monday.add(const Duration(days: 1)), slots, 60, DateTime.utc(2027)), isEmpty);
  });

  test('la commission est arrondie au franc', () {
    expect(commissionOn(18500, 15), 2775);
    expect(commissionOn(1010, 12.5), 126);
    expect(commissionOn(0, 15), 0);
  });
}

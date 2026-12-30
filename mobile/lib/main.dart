import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
import 'package:intl/date_symbol_data_local.dart';

import 'api.dart';
import 'auth.dart';
import 'client.dart';
import 'provider.dart';
import 'ui.dart';

/// Adresse de l'API. Par défaut, celle du poste de développement vue depuis l'émulateur Android.
const _apiUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:8080');

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  if (kReleaseMode && !kIsWeb && !_apiUrl.startsWith('https://')) {
    throw StateError('Version de production : donner une adresse https avec --dart-define=API_URL=…');
  }
  await initializeDateFormatting('fr');
  final session = Session(Api(http.Client(), Uri.parse(_apiUrl)));
  session.start();
  runApp(InnassoApp(session));
}

class InnassoApp extends StatelessWidget {
  const InnassoApp(this.session, {super.key});
  final Session session;

  @override
  Widget build(BuildContext context) => SessionScope(
    session: session,
    child: ListenableBuilder(
      listenable: session,
      builder: (context, _) => MaterialApp(
        // Changer de compte repart d'un écran neuf : rien de l'ancien compte ne reste ouvert.
        key: ValueKey(session.user?.id),
        title: 'InnassoSolution',
        debugShowCheckedModeBanner: false,
        theme: buildTheme(),
        locale: const Locale('fr'),
        supportedLocales: const [Locale('fr')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: _Gate(session),
      ),
    ),
  );
}

class _Gate extends StatelessWidget {
  const _Gate(this.session);
  final Session session;
  @override
  Widget build(BuildContext context) {
    final user = session.user;
    if (!session.ready) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    if (session.startError != null) {
      return Scaffold(
        body: Empty(session.startError!, icon: Icons.cloud_off_outlined, action: 'Réessayer', onAction: session.start),
      );
    }
    if (user == null) return const LoginScreen();
    if (user.isAdmin) {
      return Scaffold(
        body: Empty(
          'Ce compte est réservé à l’administration. Utilisez le back-office.',
          icon: Icons.admin_panel_settings_outlined,
          action: 'Se déconnecter',
          onAction: session.logout,
        ),
      );
    }
    return user.isProvider ? const Scaffold(body: ProviderHome()) : const ClientHome();
  }
}

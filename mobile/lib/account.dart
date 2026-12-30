import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'ui.dart';

/// Nom et adresse, communs aux deux rôles.
class AccountScreen extends StatefulWidget {
  const AccountScreen({super.key});
  @override
  State<AccountScreen> createState() => _AccountScreenState();
}

class _AccountScreenState extends State<AccountScreen> {
  final _form = GlobalKey<FormState>();
  late final User _start = context.session.user!;
  late final _first = TextEditingController(text: _start.firstName), _last = TextEditingController(text: _start.lastName);
  late final _address = TextEditingController(text: _start.address), _district = TextEditingController(text: _start.district);
  late final _city = TextEditingController(text: _start.city ?? 'Niamey');
  late double? _lat = _start.latitude, _lng = _start.longitude;

  @override
  void dispose() {
    for (final c in [_first, _last, _address, _district, _city]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final session = context.session;
    session.update(
      User(
        await session.api.put('/me', {
          'firstName': _first.text.trim(),
          'lastName': _last.text.trim(),
          'email': _start.j['email'],
          'address': _address.text.trim(),
          'district': _district.text.trim(),
          'city': _city.text.trim(),
          'latitude': _lat,
          'longitude': _lng,
        }),
      ),
    );
    if (!mounted) return;
    Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Mon compte')),
    body: Form(
      key: _form,
      child: PageBody(
        bottom: ActionButton('Enregistrer', _save),
        children: [
          Input('Prénom', _first, required: true),
          Input('Nom', _last, required: true),
          Input('Quartier', _district, hint: 'Plateau'),
          Input('Ville', _city, required: true),
          Input(_start.isProvider ? 'Adresse de votre atelier' : 'Adresse', _address, hint: 'Rue, repère', max: 300),
          if (_start.isProvider) Text('L’adresse n’est donnée qu’aux clients qui viennent à l’atelier.', style: Theme.of(context).textTheme.bodySmall),
          PositionButton(
            _lat != null,
            (lat, lng) => setState(() {
              _lat = lat;
              _lng = lng;
            }),
          ),
          const SizedBox(height: 12),
          TextButton.icon(
            onPressed: () async {
              final session = context.session;
              if (await confirm(context, 'Se déconnecter ?', 'Se déconnecter')) session.logout();
            },
            icon: const Icon(Icons.logout),
            label: const Text('Se déconnecter'),
          ),
        ],
      ),
    ),
  );
}

/// Enregistre ou retire la position précise. Sans elle, la ville suffit.
class PositionButton extends StatefulWidget {
  const PositionButton(this.known, this.onChanged, {super.key});
  final bool known;
  final void Function(double? lat, double? lng) onChanged;
  @override
  State<PositionButton> createState() => _PositionButtonState();
}

class _PositionButtonState extends State<PositionButton> {
  bool _busy = false;
  @override
  Widget build(BuildContext context) => widget.known
      ? Row(
          children: [
            const Expanded(child: IconLine(Icons.check, 'Position enregistrée', color: green)),
            TextButton(onPressed: () => widget.onChanged(null, null), child: const Text('Retirer')),
          ],
        )
      : TextButton.icon(
          onPressed: _busy
              ? null
              : () async {
                  setState(() => _busy = true);
                  final p = await locate(context);
                  if (!mounted) return;
                  setState(() => _busy = false);
                  if (p != null) widget.onChanged(p.latitude, p.longitude);
                },
          icon: const Icon(Icons.my_location),
          label: Text(_busy ? 'Recherche de votre position…' : 'Utiliser ma position'),
        );
}

class NoticesScreen extends StatelessWidget {
  const NoticesScreen({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Notifications')),
    body: Load<List<Notice>>(
      load: () async {
        final api = context.api;
        final list = listOf(await api.get('/notifications'), Notice.new);
        if (list.any((n) => !n.isRead)) await api.post('/notifications/read');
        return list;
      },
      builder: (context, list, _) => list.isEmpty
          ? ListView(
              children: const [
                SizedBox(height: 120),
                Empty('Aucune notification pour le moment.', icon: Icons.notifications_none),
              ],
            )
          : ListView(
              padding: const EdgeInsets.all(20),
              children: [
                for (final n in list)
                  Panel(
                    color: n.isRead ? Colors.white : tealSoft,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(n.title, style: Theme.of(context).textTheme.titleMedium),
                        if (n.body != null) Text(n.body!),
                        Text(moment(n.at), style: Theme.of(context).textTheme.bodySmall),
                      ],
                    ),
                  ),
              ],
            ),
    ),
  );
}

/// Coin supérieur droit des écrans d'accueil.
class NoticesButton extends StatelessWidget {
  const NoticesButton({super.key});
  @override
  Widget build(BuildContext context) =>
      IconButton(tooltip: 'Notifications', icon: const Icon(Icons.notifications_none), onPressed: () => open(context, const NoticesScreen()));
}

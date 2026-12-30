import 'package:material_ui/material_ui.dart';

import 'account.dart';
import 'api.dart';
import 'booking.dart';
import 'client.dart' show PriceRow;
import 'ui.dart';

/// Accueil du prestataire. Sans profil, il commence par le créer.
class ProviderHome extends StatefulWidget {
  const ProviderHome({super.key});
  @override
  State<ProviderHome> createState() => _ProviderHomeState();
}

class _ProviderHomeState extends State<ProviderHome> {
  int _tab = 0;
  @override
  Widget build(BuildContext context) => Load<MyProfile?>(
    load: () async {
      try {
        return MyProfile(await context.api.get('/me/provider'));
      } on ApiError catch (e) {
        if (e.status == 404) return null;
        rethrow;
      }
    },
    builder: (context, profile, reload) => profile == null
        ? ProfileForm(null, onSaved: reload)
        : Scaffold(
            body: SafeArea(
              child: switch (_tab) {
                0 => _Nearby(profile, reload),
                1 => const BookingsTab(),
                2 => const _Earnings(),
                _ => _MyProfile(profile, reload),
              },
            ),
            bottomNavigationBar: NavigationBar(
              selectedIndex: _tab,
              onDestinationSelected: (i) {
                setState(() => _tab = i);
                reload(); // le statut de vérification a pu changer
              },
              destinations: const [
                NavigationDestination(icon: Icon(Icons.description_outlined), label: 'Demandes'),
                NavigationDestination(icon: Icon(Icons.event_available_outlined), label: 'Missions'),
                NavigationDestination(icon: Icon(Icons.account_balance_wallet_outlined), label: 'Gains'),
                NavigationDestination(icon: Icon(Icons.person_outline), label: 'Profil'),
              ],
            ),
          ),
  );
}

class _Nearby extends StatelessWidget {
  const _Nearby(this.profile, this.reloadProfile);
  final MyProfile profile;
  final Future<void> Function() reloadProfile;

  @override
  Widget build(BuildContext context) {
    final visible = profile.status == 'APPROVED' && profile.accepts;
    return Load<List<Request>>(
      key: ValueKey(visible),
      load: () async => listOf(await context.api.get('/me/provider/requests'), Request.new),
      builder: (context, list, reload) => PageBody(
        children: [
          Row(
            children: [
              Expanded(child: Text('Bonjour ${context.user.firstName}', style: Theme.of(context).textTheme.headlineMedium)),
              const NoticesButton(),
            ],
          ),
          const SizedBox(height: 12),
          if (profile.status != 'APPROVED')
            VerificationPanel(profile, reloadProfile)
          else
            Panel(
              color: visible ? tealSoft : Colors.white,
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      visible
                          ? 'Vous êtes disponible et recevez les demandes de votre zone.'
                          : 'Vous ne recevez pas de demandes et n’apparaissez pas dans les recherches.',
                    ),
                  ),
                  Semantics(
                    label: 'Disponible',
                    child: Switch(
                      value: visible,
                      onChanged: (v) async {
                        try {
                          await context.api.put('/me/provider', profile.toUpdate(accepts: v));
                          await reloadProfile();
                        } on ApiError catch (e) {
                          if (context.mounted) say(context, e.message);
                        }
                      },
                    ),
                  ),
                ],
              ),
            ),
          if (visible) ...[
            Heading(list.isEmpty ? 'Demandes près de vous' : '${list.length} ${list.length > 1 ? 'demandes' : 'demande'} près de vous'),
            if (list.isEmpty) const Empty('Aucune demande pour le moment. Tirez vers le bas pour actualiser.'),
            for (final r in list)
              Panel(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(r.title, style: Theme.of(context).textTheme.titleMedium),
                    const SizedBox(height: 4),
                    IconLine(
                      Icons.place_outlined,
                      [r.district ?? r.city, if (r.distanceKm != null) 'à ${decimal(r.distanceKm!)} km'].whereType<String>().join(', '),
                    ),
                    IconLine(Icons.payments_outlined, budget(r)),
                    if (r.desiredDate != null) IconLine(Icons.event_outlined, dayLabel(r.desiredDate!)),
                    const SizedBox(height: 10),
                    if (r.myQuoteStatus == null)
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton(onPressed: () => open(context, QuoteForm(r, profile)).then((_) => reload()), child: const Text('Faire un devis')),
                      )
                    else
                      const IconLine(Icons.check, 'Devis envoyé', color: green),
                  ],
                ),
              ),
          ],
        ],
      ),
    );
  }
}

const documentNames = {
  'ID_CARD': 'Pièce d’identité',
  'PROOF_OF_ADDRESS': 'Justificatif de domicile',
  'REFERENCE': 'Référence d’une famille',
  'DIPLOMA': 'Diplôme',
  'CERTIFICATE': 'Attestation professionnelle',
};

class VerificationPanel extends StatelessWidget {
  const VerificationPanel(this.profile, this.reload, {super.key});
  final MyProfile profile;
  final Future<void> Function() reload;
  @override
  Widget build(BuildContext context) => Panel(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(profile.status == 'REJECTED' ? 'Dossier à corriger' : 'Votre profil n’est pas encore vérifié', style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 4),
        Text(
          profile.status == 'REJECTED' && profile.rejectionReason != null
              ? profile.rejectionReason!
              : 'Ajoutez vos justificatifs. Notre équipe les vérifie, puis vous recevrez les demandes de votre zone.',
        ),
        const SizedBox(height: 12),
        FilledButton(onPressed: () => open(context, DocumentsScreen(profile.level)).then((_) => reload()), child: const Text('Mes justificatifs')),
      ],
    ),
  );
}

class QuoteForm extends StatefulWidget {
  const QuoteForm(this.r, this.profile, {super.key});
  final Request r;
  final MyProfile profile;
  @override
  State<QuoteForm> createState() => _QuoteFormState();
}

class _QuoteFormState extends State<QuoteForm> {
  final _form = GlobalKey<FormState>();
  final _amount = TextEditingController(), _message = TextEditingController();
  DateTime? _day;
  int _hour = 9;
  late final Future<List<String>> _photos = context.api.get('/requests/${widget.r.id}/photos').then((l) => List<String>.from(l));

  @override
  void dispose() {
    _amount.dispose();
    _message.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (!_form.currentState!.validate()) throw ApiError('Indiquez votre prix.');
    if (_day == null) throw ApiError('Indiquez quand vous pouvez venir.');
    final at = atNiamey(_day!, _hour);
    if (!at.isAfter(DateTime.now())) throw ApiError('Cette heure est déjà passée.');
    final nav = Navigator.of(context), messenger = ScaffoldMessenger.of(context);
    await context.api.post('/requests/${widget.r.id}/quotes', {
      'amount': int.parse(_amount.text),
      'availableAt': at.toIso8601String(),
      'message': _message.text.trim(),
    });
    nav.pop();
    messenger.showSnackBar(const SnackBar(content: Text('Devis envoyé.')));
  }

  @override
  Widget build(BuildContext context) {
    final r = widget.r, amount = int.tryParse(_amount.text) ?? 0;
    final commission = commissionOn(amount, widget.profile.commissionRate);
    final quick = [today(), today().add(const Duration(days: 1))];
    return Scaffold(
      appBar: AppBar(title: const Text('Votre devis')),
      body: Form(
        key: _form,
        child: PageBody(
          bottom: ActionButton('Envoyer le devis', _send),
          children: [
            Text(r.title, style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 6),
            Text('« ${r.description} »'),
            const SizedBox(height: 8),
            for (final f in r.fields.entries) Text('${f.key} : ${f.value}'),
            IconLine(Icons.place_outlined, [modeLabel(r.mode, provider: true), r.district].whereType<String>().join(', ')),
            IconLine(Icons.payments_outlined, budget(r)),
            FutureBuilder<List<String>>(
              future: _photos,
              builder: (_, s) => s.data?.isNotEmpty ?? false
                  ? Padding(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      child: Wrap(spacing: 10, runSpacing: 10, children: [for (final p in s.data!) Photo(p, label: 'Photo du client')]),
                    )
                  : const SizedBox.shrink(),
            ),
            const SizedBox(height: 14),
            Input(
              'Votre prix en FCFA',
              _amount,
              number: true,
              required: true,
              onChanged: (_) => setState(() {}),
              validator: (v) => (int.tryParse(v) ?? 0) > 0 ? null : 'Indiquez un prix.',
            ),
            Panel(
              color: tealSoft,
              child: Column(
                children: [
                  PriceRow('Commission (${decimal(widget.profile.commissionRate)} %)', money(commission)),
                  PriceRow('Vous gagnez', money(amount - commission)),
                ],
              ),
            ),
            const SizedBox(height: 8),
            Labeled(
              'Quand pouvez-vous venir ?',
              Choices<DateTime?>(
                values: [...quick, if (_day != null && !quick.contains(_day)) _day, null],
                label: (d) => d == null ? 'Autre date' : dayLabel(d),
                selected: (d) => d != null && d == _day,
                onTap: (d) async {
                  if (d != null) return setState(() => _day = d);
                  final p = await showDatePicker(
                    context: context,
                    firstDate: DateTime(today().year, today().month, today().day),
                    lastDate: DateTime(today().year + 1, 12, 31),
                  );
                  if (p != null) setState(() => _day = DateTime.utc(p.year, p.month, p.day));
                },
              ),
            ),
            Labeled(
              'À quelle heure ?',
              DropdownButtonFormField<int>(
                initialValue: _hour,
                items: [for (var h = 6; h <= 21; h++) DropdownMenuItem(value: h, child: Text('$h h'))],
                onChanged: (h) => _hour = h!,
              ),
            ),
            Input('Message au client (facultatif)', _message, lines: 3, max: 2000, hint: 'Ce qui est compris dans votre prix'),
          ],
        ),
      ),
    );
  }
}

/// Même arrondi que l'API : au franc le plus proche.
int commissionOn(int amount, num rate) => (amount * (rate * 100).round() / 10000).round();

class _Earnings extends StatelessWidget {
  const _Earnings();
  @override
  Widget build(BuildContext context) => Load<Wallet>(
    load: () async => Wallet(await context.api.get('/me/provider/wallet')),
    builder: (context, w, reload) => PageBody(
      children: [
        Text('Vos gains', style: Theme.of(context).textTheme.headlineMedium),
        const SizedBox(height: 14),
        Panel(
          color: ink,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Disponible au retrait', style: TextStyle(color: Colors.white)),
              Text(
                money(w.balance),
                style: const TextStyle(color: Colors.white, fontSize: 34, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 12),
              if (w.balance == 0)
                const Text('Vos paiements par mobile money arriveront ici.', style: TextStyle(color: Colors.white))
              else
                ActionButton('Retirer sur mobile money', () async {
                  final api = context.api, phone = context.session.user!.phone;
                  final text = await ask(context, 'Combien retirer ?', 'Retirer', initial: '${w.balance}', number: true);
                  final amount = int.tryParse(text ?? '');
                  if (amount == null) return;
                  if (amount < 1 || amount > w.balance) throw ApiError('Vous pouvez retirer jusqu’à ${money(w.balance)}.');
                  await api.post('/me/provider/withdrawals', {'amount': amount});
                  await reload();
                  if (context.mounted) say(context, 'Retrait demandé. L’argent sera envoyé au $phone.');
                }),
            ],
          ),
        ),
        if (w.commissionDue > 0)
          Panel(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                PriceRow('Commission due sur les espèces', money(w.commissionDue)),
                Text('Elle sera retenue sur votre prochain paiement mobile money.', style: Theme.of(context).textTheme.bodySmall),
              ],
            ),
          ),
        const Heading('Dernières opérations'),
        if (w.operations.isEmpty) const Text('Vos paiements et retraits apparaîtront ici.'),
        for (final o in w.operations)
          Panel(
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(o.label, style: Theme.of(context).textTheme.titleMedium),
                      Text(
                        [
                          o.cash ? 'Espèces' : 'Mobile money',
                          dayLabel(niamey(o.at)).toLowerCase(),
                          if (o.status == 'PENDING' || o.status == 'REQUESTED') 'en attente',
                          if (o.status == 'REJECTED') 'refusé, montant rendu',
                        ].join(', '),
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
                Text(
                  o.isWithdrawal ? '−\u00a0${money(o.amount)}' : (o.cash ? '${money(o.amount)}\u00a0reçus' : '+\u00a0${money(o.net)}'),
                  style: TextStyle(fontWeight: FontWeight.w700, color: o.isWithdrawal || o.cash ? ink : green),
                ),
              ],
            ),
          ),
      ],
    ),
  );
}

class _MyProfile extends StatelessWidget {
  const _MyProfile(this.p, this.reload);
  final MyProfile p;
  final Future<void> Function() reload;

  @override
  Widget build(BuildContext context) {
    final u = context.user;
    Widget link(IconData icon, String title, String text, Widget Function() screen) => Panel(
      onTap: () => open(context, screen()).then((_) => reload()),
      child: Row(
        children: [
          Icon(icon, color: teal),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: Theme.of(context).textTheme.titleMedium),
                Text(text, style: Theme.of(context).textTheme.bodySmall),
              ],
            ),
          ),
          const Icon(Icons.chevron_right, color: muted),
        ],
      ),
    );
    return PageBody(
      children: [
        Row(
          children: [
            Avatar('${u.firstName} ${u.lastName}', file: u.avatar, size: 76),
            const SizedBox(width: 16),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('${u.firstName} ${u.lastName}', style: Theme.of(context).textTheme.titleLarge),
                  Text(p.headline, style: Theme.of(context).textTheme.bodySmall),
                  if (p.status == 'APPROVED') const IconLine(Icons.verified_outlined, 'Vérifié', color: green),
                ],
              ),
            ),
          ],
        ),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: () async {
              final session = context.session;
              final photo = await pickPhoto(context);
              if (photo == null) return;
              try {
                await session.api.upload('/me/avatar', photo, method: 'PUT');
                session.update(User(await session.api.get('/me')));
              } on ApiError catch (e) {
                if (context.mounted) say(context, e.message);
              }
            },
            icon: const Icon(Icons.photo_camera_outlined),
            label: Text(u.avatar == null ? 'Ajouter mon portrait' : 'Changer mon portrait'),
          ),
        ),
        const SizedBox(height: 8),
        if (p.status != 'APPROVED') VerificationPanel(p, reload),
        link(Icons.edit_outlined, 'Mon activité', 'Métiers, présentation, zone', () => ProfileForm(p)),
        link(
          Icons.sell_outlined,
          'Mes forfaits',
          p.packages.isEmpty ? 'Prix fixes, réservables sans devis' : '${p.packages.length} en ligne',
          () => const PackagesScreen(),
        ),
        link(Icons.photo_library_outlined, 'Photos de mes travaux', '${p.portfolio.length} sur 20', () => const PortfolioScreen()),
        link(
          Icons.schedule,
          'Mes horaires',
          p.slots.isEmpty ? 'À indiquer pour recevoir des réservations' : '${p.slots.map((s) => s.weekday).toSet().length} jours par semaine',
          () => HoursScreen(p.slots),
        ),
        link(Icons.badge_outlined, 'Mes justificatifs', 'Visibles par notre équipe seulement', () => DocumentsScreen(p.level)),
        link(Icons.person_outline, 'Mon compte', 'Nom, quartier, déconnexion', () => const AccountScreen()),
      ],
    );
  }
}

class ProfileForm extends StatefulWidget {
  const ProfileForm(this.profile, {super.key, this.onSaved});
  final MyProfile? profile;

  /// Fourni à la première inscription, où l'écran n'est pas ouvert par-dessus un autre.
  final Future<void> Function()? onSaved;
  @override
  State<ProfileForm> createState() => _ProfileFormState();
}

class _ProfileFormState extends State<ProfileForm> {
  final _form = GlobalKey<FormState>();
  late final MyProfile? _p = widget.profile;
  late final User _u = context.session.user!;
  late final _headline = TextEditingController(text: _p?.headline), _bio = TextEditingController(text: _p?.bio);
  late final _years = TextEditingController(text: _p?.years?.toString()), _rate = TextEditingController(text: _p?.hourlyRate?.toString());
  late final _district = TextEditingController(text: _u.district), _city = TextEditingController(text: _u.city ?? 'Niamey');
  late final Set<String> _trades = {...?_p?.categories};
  late int _radius = _p?.radius ?? 10;
  late double? _lat = _u.latitude, _lng = _u.longitude;

  @override
  void dispose() {
    for (final c in [_headline, _bio, _years, _rate, _district, _city]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) throw ApiError('Complétez les champs signalés.');
    if (_trades.isEmpty) throw ApiError('Choisissez au moins un métier.');
    final p = _p;
    if (p != null && p.status == 'APPROVED' && !p.categories.toSet().containsAll(_trades)) {
      if (!await confirm(
        context,
        'Ajouter un métier ?',
        'Continuer',
        body: 'Notre équipe devra vérifier votre profil de nouveau. Vous ne recevrez pas de demandes en attendant.',
      )) {
        return;
      }
    }
    if (!mounted) return;
    final session = context.session, nav = Navigator.of(context), api = session.api;
    session.update(
      User(
        await api.put('/me', {
          for (final k in ['firstName', 'lastName', 'email', 'address']) k: _u.j[k],
          'district': _district.text.trim(),
          'city': _city.text.trim(),
          'latitude': _lat,
          'longitude': _lng,
        }),
      ),
    );
    await api.put('/me/provider', {
      'headline': _headline.text.trim(),
      'bio': _bio.text.trim(),
      'experienceYears': int.tryParse(_years.text),
      'hourlyRate': int.tryParse(_rate.text),
      'interventionZone': p?.j['interventionZone'],
      'interventionRadiusKm': _radius,
      'acceptsNewRequests': p?.accepts ?? true,
      'categories': _trades.toList(),
    });
    if (widget.onSaved != null) {
      await widget.onSaved!();
    } else {
      nav.pop();
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text(_p == null ? 'Votre profil' : 'Mon activité'),
      actions: [if (_p == null) IconButton(tooltip: 'Se déconnecter', icon: const Icon(Icons.logout), onPressed: context.session.logout)],
    ),
    body: Load<List<Category>>(
      load: () async => listOf(await context.api.get('/categories'), Category.new),
      builder: (context, trades, _) => Form(
        key: _form,
        child: PageBody(
          bottom: ActionButton(_p == null ? 'Continuer' : 'Enregistrer', _save),
          children: [
            Labeled(
              'Vos métiers (un ou plusieurs)',
              Choices(
                values: trades,
                label: (c) => c.name,
                selected: (c) => _trades.contains(c.code),
                onTap: (c) => setState(() => _trades.contains(c.code) ? _trades.remove(c.code) : _trades.add(c.code)),
              ),
            ),
            Input('Votre activité en une phrase', _headline, required: true, max: 200, hint: 'Freins, moteur et entretien'),
            Input('Présentez-vous (facultatif)', _bio, lines: 3, max: 2000),
            Input('Années d’expérience', _years, number: true, validator: (v) => (int.tryParse(v) ?? 0) > 80 ? 'Vérifiez ce nombre.' : null),
            Input('Tarif horaire en FCFA (facultatif)', _rate, number: true),
            Input('Quartier', _district, required: true),
            Input('Ville', _city, required: true),
            PositionButton(
              _lat != null,
              (lat, lng) => setState(() {
                _lat = lat;
                _lng = lng;
              }),
            ),
            Text('Votre position sert à trouver les demandes proches. Les clients voient seulement la distance.', style: Theme.of(context).textTheme.bodySmall),
            const SizedBox(height: 16),
            Labeled(
              'Jusqu’où vous déplacez-vous ?',
              Choices(
                values: {5, 10, 20, 50, _radius}.toList()..sort(),
                label: (r) => '$r km',
                selected: (r) => r == _radius,
                onTap: (r) => setState(() => _radius = r),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

class DocumentsScreen extends StatefulWidget {
  const DocumentsScreen(this.level, {super.key});
  final String level;
  @override
  State<DocumentsScreen> createState() => _DocumentsScreenState();
}

class _DocumentsScreenState extends State<DocumentsScreen> {
  bool _consent = false;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Vos justificatifs')),
    body: Load<List<Document>>(
      load: () async => listOf(await context.api.get('/me/provider/documents'), Document.new),
      builder: (context, docs, reload) {
        final consent = _consent || docs.isNotEmpty; // l'accord est déjà enregistré au premier envoi
        final types = [
          'ID_CARD',
          if (widget.level == 'ENHANCED') ...['PROOF_OF_ADDRESS', 'REFERENCE'],
          if (widget.level == 'PROFESSIONAL') ...['DIPLOMA', 'CERTIFICATE'],
        ];
        for (final d in docs) {
          if (!types.contains(d.type)) types.add(d.type);
        }
        Future<void> add(String type) async {
          if (!consent) return say(context, 'Donnez d’abord votre accord ci-dessous.');
          final api = context.api, photo = await pickPhoto(context);
          if (photo == null) return;
          try {
            await api.upload('/me/provider/documents', photo, fields: {'type': type, 'consent': 'true'});
            await reload();
          } on ApiError catch (e) {
            if (context.mounted) say(context, e.message);
          }
        }

        return PageBody(
          children: [
            const Text('Prenez chaque document en photo. Seule notre équipe peut les voir, jamais les clients.'),
            const SizedBox(height: 14),
            for (final t in types)
              Panel(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(documentNames[t] ?? t, style: Theme.of(context).textTheme.titleMedium),
                    if (t == 'ID_CARD') Text('Passeport, ou carte nationale recto et verso', style: Theme.of(context).textTheme.bodySmall),
                    if (t == 'DIPLOMA' || t == 'CERTIFICATE') Text('Un diplôme ou une attestation suffit', style: Theme.of(context).textTheme.bodySmall),
                    for (final d in docs.where((d) => d.type == t))
                      Row(
                        children: [
                          Expanded(
                            child: switch (d.status) {
                              'APPROVED' => const IconLine(Icons.check, 'Validé', color: green),
                              'REJECTED' => IconLine(Icons.close, 'Refusé : ${d.rejectionReason ?? 'à refaire'}', color: danger),
                              _ => const IconLine(Icons.hourglass_empty, 'Envoyé, à vérifier'),
                            },
                          ),
                          if (d.status != 'APPROVED')
                            IconButton(
                              tooltip: 'Retirer ce document',
                              icon: const Icon(Icons.delete_outline),
                              onPressed: () async {
                                try {
                                  await context.api.delete('/me/provider/documents/${d.id}');
                                  await reload();
                                } on ApiError catch (e) {
                                  if (context.mounted) say(context, e.message);
                                }
                              },
                            ),
                        ],
                      ),
                    const SizedBox(height: 8),
                    ActionButton('Ajouter une photo', () => add(t), soft: true),
                  ],
                ),
              ),
            if (docs.isEmpty)
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                controlAffinity: ListTileControlAffinity.leading,
                value: _consent,
                onChanged: (v) => setState(() => _consent = v!),
                title: const Text('J’accepte que mes documents soient conservés pour vérifier mon identité.'),
              ),
          ],
        );
      },
    ),
  );
}

class PackagesScreen extends StatelessWidget {
  const PackagesScreen({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Mes forfaits')),
    body: Load<MyProfile>(
      load: () async => MyProfile(await context.api.get('/me/provider')),
      builder: (context, p, reload) => PageBody(
        bottom: FilledButton(onPressed: () => open(context, _PackageForm(p.categories)).then((_) => reload()), child: const Text('Ajouter un forfait')),
        children: [
          const Text('Les clients peuvent les réserver sans demander de devis, pendant vos horaires.'),
          const SizedBox(height: 14),
          if (p.packages.isEmpty) const Empty('Aucun forfait pour le moment.', icon: Icons.sell_outlined),
          for (final k in p.packages)
            Panel(
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(k.name, style: Theme.of(context).textTheme.titleMedium),
                        Text('${money(k.price)}, ${durationLabel(k.minutes)}', style: Theme.of(context).textTheme.bodySmall),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: 'Retirer ce forfait',
                    icon: const Icon(Icons.delete_outline),
                    onPressed: () async {
                      final api = context.api;
                      if (!await confirm(context, 'Retirer « ${k.name} » ?', 'Retirer', body: 'Les réservations déjà faites sont conservées.')) return;
                      try {
                        await api.delete('/me/provider/packages/${k.id}');
                        await reload();
                      } on ApiError catch (e) {
                        if (context.mounted) say(context, e.message);
                      }
                    },
                  ),
                ],
              ),
            ),
        ],
      ),
    ),
  );
}

String durationLabel(int minutes) => minutes < 60 ? '$minutes min' : '${minutes ~/ 60} h${minutes % 60 == 0 ? '' : ' ${minutes % 60}'}';

class _PackageForm extends StatefulWidget {
  const _PackageForm(this.trades);
  final List<String> trades;
  @override
  State<_PackageForm> createState() => _PackageFormState();
}

class _PackageFormState extends State<_PackageForm> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController(), _price = TextEditingController();
  late String _trade = widget.trades.first;
  int _minutes = 60;
  @override
  void dispose() {
    _name.dispose();
    _price.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Nouveau forfait')),
    body: Form(
      key: _form,
      child: PageBody(
        bottom: ActionButton('Ajouter', () async {
          if (!_form.currentState!.validate()) return;
          final nav = Navigator.of(context);
          await context.api.post('/me/provider/packages', {
            'category': _trade,
            'name': _name.text.trim(),
            'price': int.parse(_price.text),
            'durationMinutes': _minutes,
          });
          nav.pop();
        }),
        children: [
          Input('Nom', _name, required: true, max: 150, hint: 'Vidange'),
          Input('Prix en FCFA', _price, number: true, required: true, validator: (v) => (int.tryParse(v) ?? 0) > 0 ? null : 'Indiquez un prix.'),
          Labeled(
            'Durée',
            Choices(values: const [30, 60, 120, 240, 480], label: durationLabel, selected: (m) => m == _minutes, onTap: (m) => setState(() => _minutes = m)),
          ),
          if (widget.trades.length > 1)
            Labeled(
              'Métier',
              Load<List<Category>>(
                load: () async => listOf(await context.api.get('/categories'), Category.new),
                builder: (context, all, _) => Choices(
                  values: widget.trades,
                  label: (t) => all.where((c) => c.code == t).firstOrNull?.name ?? t,
                  selected: (t) => t == _trade,
                  onTap: (t) => setState(() => _trade = t),
                ),
              ),
            ),
        ],
      ),
    ),
  );
}

class PortfolioScreen extends StatelessWidget {
  const PortfolioScreen({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Photos de mes travaux')),
    body: Load<MyProfile>(
      load: () async => MyProfile(await context.api.get('/me/provider')),
      builder: (context, p, reload) => PageBody(
        children: [
          const Text('Ces photos sont visibles par tout le monde.'),
          const SizedBox(height: 14),
          Wrap(
            spacing: 12,
            runSpacing: 12,
            children: [
              if (p.portfolio.length < 20)
                AddTile('Ajouter', size: 150, () async {
                  final api = context.api, photo = await pickPhoto(context);
                  if (photo == null || !context.mounted) return;
                  final caption = await ask(context, 'Que montre cette photo ?', 'Ajouter', hint: 'Freins avant, Corolla');
                  if (caption == null) return;
                  try {
                    await api.upload('/me/provider/portfolio', photo, fields: {'caption': caption.length > 255 ? caption.substring(0, 255) : caption});
                    await reload();
                  } on ApiError catch (e) {
                    if (context.mounted) say(context, e.message);
                  }
                }),
              for (final w in p.portfolio)
                SizedBox(
                  width: 150,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Photo(w.file, size: 150, label: w.caption ?? 'Réalisation'),
                      Row(
                        children: [
                          Expanded(child: Text(w.caption ?? '', style: Theme.of(context).textTheme.bodySmall)),
                          IconButton(
                            tooltip: 'Supprimer cette photo',
                            icon: const Icon(Icons.delete_outline),
                            onPressed: () async {
                              final api = context.api;
                              if (!await confirm(context, 'Supprimer cette photo ?', 'Supprimer')) return;
                              try {
                                await api.delete('/me/provider/portfolio/${w.id}');
                                await reload();
                              } on ApiError catch (e) {
                                if (context.mounted) say(context, e.message);
                              }
                            },
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ],
      ),
    ),
  );
}

class HoursScreen extends StatefulWidget {
  const HoursScreen(this.slots, {super.key});
  final List<Slot> slots;
  @override
  State<HoursScreen> createState() => _HoursScreenState();
}

class _HoursScreenState extends State<HoursScreen> {
  static const _names = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

  /// Jour (1 = lundi) vers heures d'ouverture et de fermeture. Absent : fermé.
  late final Map<int, (int, int)> _days = widget.slots.isEmpty
      ? {for (var d = 1; d <= 6; d++) d: (8, 18)}
      : {for (final s in widget.slots) s.weekday: (int.parse(s.start.substring(0, 2)), int.parse(s.end.substring(0, 2)))};

  Widget _hour(int day, bool opening) {
    final (a, b) = _days[day]!;
    return Expanded(
      child: DropdownButtonFormField<int>(
        key: ValueKey((day, a, b, opening)),
        initialValue: opening ? a : b,
        isExpanded: true,
        decoration: InputDecoration(labelText: opening ? 'Ouverture' : 'Fermeture'),
        items: [for (var h = opening ? 0 : a + 1; h <= (opening ? b - 1 : 23); h++) DropdownMenuItem(value: h, child: Text('$h h'))],
        onChanged: (h) => setState(() => _days[day] = opening ? (h!, b) : (a, h!)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Mes horaires')),
    body: PageBody(
      bottom: ActionButton('Enregistrer les horaires', () async {
        final nav = Navigator.of(context);
        String two(int h) => '${h.toString().padLeft(2, '0')}:00';
        await context.api.put('/me/provider/availability', {
          'slots': [
            for (final e in _days.entries) {'weekday': e.key, 'startTime': two(e.value.$1), 'endTime': two(e.value.$2)},
          ],
        });
        nav.pop();
      }),
      children: [
        const Text('Les clients ne peuvent réserver que pendant ces heures.'),
        const SizedBox(height: 14),
        for (var d = 1; d <= 7; d++)
          Panel(
            child: Column(
              children: [
                Row(
                  children: [
                    Expanded(child: Text(_names[d - 1], style: Theme.of(context).textTheme.titleMedium)),
                    if (!_days.containsKey(d)) const Text('Fermé'),
                    const SizedBox(width: 8),
                    Semantics(
                      label: '${_names[d - 1]} ouvert',
                      child: Switch(value: _days.containsKey(d), onChanged: (v) => setState(() => v ? _days[d] = (8, 18) : _days.remove(d))),
                    ),
                  ],
                ),
                if (_days.containsKey(d))
                  Padding(
                    padding: const EdgeInsets.only(top: 12),
                    child: Row(spacing: 12, children: [_hour(d, true), _hour(d, false)]),
                  ),
              ],
            ),
          ),
      ],
    ),
  );
}

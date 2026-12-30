import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import 'account.dart';
import 'api.dart';
import 'booking.dart';
import 'ui.dart';

class ClientHome extends StatefulWidget {
  const ClientHome({super.key});
  @override
  State<ClientHome> createState() => _ClientHomeState();
}

class _ClientHomeState extends State<ClientHome> {
  int _tab = 0;
  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: switch (_tab) {
        0 => const _Welcome(),
        1 => const _Requests(),
        2 => const BookingsTab(),
        _ => const ConversationsTab(),
      },
    ),
    bottomNavigationBar: NavigationBar(
      selectedIndex: _tab,
      onDestinationSelected: (i) => setState(() => _tab = i),
      destinations: const [
        NavigationDestination(icon: Icon(Icons.home_outlined), label: 'Accueil'),
        NavigationDestination(icon: Icon(Icons.description_outlined), label: 'Demandes'),
        NavigationDestination(icon: Icon(Icons.event_available_outlined), label: 'Missions'),
        NavigationDestination(icon: Icon(Icons.chat_bubble_outline), label: 'Messages'),
      ],
    ),
  );
}

class _Welcome extends StatelessWidget {
  const _Welcome();
  @override
  Widget build(BuildContext context) {
    final u = context.user;
    return Load<(List<Category>, List<Booking>)>(
      load: () async {
        final api = context.api;
        final (a, b) = await (
          api.get('/categories'),
          api.get('/bookings'),
        ).wait.onError<ParallelWaitError>((e, _) => throw (e.errors.$1 ?? e.errors.$2)!.error);
        return (listOf(a, Category.new), listOf(b, Booking.new));
      },
      builder: (context, data, reload) => PageBody(
        children: [
          Row(
            children: [
              Expanded(
                child: TextButton.icon(
                  style: TextButton.styleFrom(alignment: Alignment.centerLeft, padding: EdgeInsets.zero),
                  onPressed: () => open(context, const AccountScreen()),
                  icon: const Icon(Icons.place_outlined, color: teal),
                  label: Text(
                    [u.district, u.city].where((s) => s != null && s.isNotEmpty).join(', ').ifEmpty('Indiquer mon quartier'),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ),
              const NoticesButton(),
              IconButton(tooltip: 'Mon compte', icon: const Icon(Icons.person_outline), onPressed: () => open(context, const AccountScreen())),
            ],
          ),
          const SizedBox(height: 10),
          Text('De qui avez-vous besoin ?', style: Theme.of(context).textTheme.headlineMedium),
          const SizedBox(height: 16),
          TextField(
            textInputAction: TextInputAction.search,
            inputFormatters: [LengthLimitingTextInputFormatter(100)],
            decoration: const InputDecoration(hintText: 'Un métier ou un nom', prefixIcon: Icon(Icons.search)),
            onSubmitted: (q) {
              final t = q.trim();
              if (t.isEmpty) return;
              final trade = data.$1.where((c) => c.name.toLowerCase().startsWith(t.toLowerCase())).firstOrNull;
              open(context, SearchScreen(category: trade, query: trade == null ? t : null));
            },
          ),
          const SizedBox(height: 16),
          for (final (i, c) in data.$1.indexed)
            Panel(
              color: const [teal, Color(0xFF3E5565), Color(0xFFCBDDB0)][i % 3],
              onTap: () => open(context, SearchScreen(category: c)).then((_) => reload()),
              child: DefaultTextStyle.merge(
                style: TextStyle(color: i % 3 == 2 ? ink : Colors.white),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(c.name, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
                          Text(c.description),
                        ],
                      ),
                    ),
                    Icon(tradeIcon(c.code), size: 44, color: i % 3 == 2 ? ink : Colors.white),
                  ],
                ),
              ),
            ),
          for (final b in data.$2.where((b) => b.status == 'IN_PROGRESS').take(1)) ...[const Heading('En ce moment'), BookingTile(b, reload)],
        ],
      ),
    );
  }
}

extension on String {
  String ifEmpty(String other) => isEmpty ? other : this;
}

class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key, this.category, this.query});
  final Category? category;
  final String? query;
  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  bool _today = false, _rated = false, _near = false;

  @override
  Widget build(BuildContext context) {
    final u = context.user, c = widget.category;
    final located = u.latitude != null;
    return Scaffold(
      appBar: AppBar(title: Text(c?.name ?? 'Résultats pour « ${widget.query} »')),
      body: Column(
        children: [
          Align(
            alignment: Alignment.centerLeft,
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 4),
              child: Row(
                spacing: 8,
                children: [
                  ChoiceChip(label: const Text('Libre aujourd’hui'), selected: _today, onSelected: (v) => setState(() => _today = v)),
                  ChoiceChip(label: const Text('Note de 4,5 et plus'), selected: _rated, onSelected: (v) => setState(() => _rated = v)),
                  if (located) ChoiceChip(label: const Text('Moins de 2 km'), selected: _near, onSelected: (v) => setState(() => _near = v)),
                ],
              ),
            ),
          ),
          Expanded(
            child: Load<List<Provider>>(
              key: ValueKey((_today, _rated, _near, u.latitude)),
              load: () async => listOf(
                await context.api.get('/providers', {
                  if (c != null) 'category': c.code,
                  'q': ?widget.query,
                  if (located) ...{'lat': '${u.latitude}', 'lng': '${u.longitude}'},
                  if (_near) 'maxKm': '2',
                  if (_rated) 'minRating': '4.5',
                  if (_today) 'availableToday': 'true',
                }),
                Provider.new,
              ),
              builder: (context, list, _) => ListView(
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 20),
                children: [
                  if (list.isEmpty)
                    Empty(_today || _rated || _near ? 'Personne ne correspond. Retirez un filtre.' : 'Personne ici pour le moment.', icon: Icons.search_off),
                  for (final p in list)
                    Panel(
                      onTap: () => open(context, ProviderScreen(p.id)),
                      child: Row(
                        children: [
                          Avatar(p.name, file: p.avatar, size: 54),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(p.name, style: Theme.of(context).textTheme.titleMedium),
                                Rating(p.rating, p.reviewsCount),
                                Text(
                                  [
                                    if (p.distanceKm != null) 'À ${decimal(p.distanceKm!)} km' else if (p.district != null) p.district!,
                                    if (p.availableToday) 'libre aujourd’hui',
                                  ].join(', '),
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              ],
                            ),
                          ),
                          const Icon(Icons.chevron_right, color: muted),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ),
          if (c != null)
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
                child: Column(
                  children: [
                    Text('Recevez des devis de plusieurs prestataires de votre zone.', style: Theme.of(context).textTheme.bodySmall),
                    const SizedBox(height: 8),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(onPressed: () => open(context, RequestForm(c)), child: const Text('Demander des devis')),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Fiche publique. Avec un devis, elle sert à le relire et à l'accepter.
class ProviderScreen extends StatelessWidget {
  const ProviderScreen(this.id, {super.key, this.quote});
  final int id;
  final Quote? quote;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(quote == null ? 'Profil' : 'Son devis')),
    body: Load<Provider>(
      load: () async => Provider(await context.api.get('/providers/$id')),
      builder: (context, p, _) {
        final q = quote, small = Theme.of(context).textTheme.bodySmall;
        return PageBody(
          bottom: q != null && q.status == 'PENDING'
              ? ActionButton('Accepter ce devis', () async {
                  final nav = Navigator.of(context), api = context.api;
                  if (!await confirm(
                    context,
                    'Accepter le devis de ${p.firstName} ?',
                    'Accepter',
                    body: '${money(q.amount)}, à payer une fois le travail terminé. Les autres devis seront refusés.',
                  )) {
                    return;
                  }
                  final booking = await api.post('/quotes/${q.id}/accept');
                  nav.popUntil((r) => r.isFirst);
                  nav.push(MaterialPageRoute<void>(builder: (_) => BookingScreen(booking['id'])));
                })
              : q == null && p.packages.isNotEmpty
              ? FilledButton(onPressed: () => open(context, ReservationScreen(p)), child: const Text('Réserver un forfait'))
              : null,
          children: [
            Row(
              children: [
                Avatar(p.name, file: p.avatar, size: 76),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(p.name, style: Theme.of(context).textTheme.titleLarge),
                      if (p.district != null) Text(p.district!, style: small),
                      Rating(p.rating, p.reviewsCount),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            const IconLine(Icons.verified_outlined, 'Identité vérifiée', color: green),
            if (p.years != null) IconLine(Icons.workspace_premium_outlined, '${p.years} ${p.years! > 1 ? 'ans' : 'an'} d’expérience'),
            if (q != null) ...[
              const SizedBox(height: 12),
              Panel(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(money(q.amount), style: Theme.of(context).textTheme.headlineMedium),
                    if (q.availableAt != null) Text('${moment(q.availableAt!)}.'),
                    if (q.message != null && q.message!.isNotEmpty) Text(q.message!),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 8),
            Text(p.bio?.ifEmpty(p.headline) ?? p.headline),
            if (p.packages.isNotEmpty && q == null) ...[
              const Heading('Forfaits'),
              Panel(child: Column(children: [for (final k in p.packages) PriceRow(k.name, money(k.price))])),
            ],
            if (p.portfolio.isNotEmpty) ...[
              const Heading('Réalisations'),
              SizedBox(
                height: 140,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  children: [
                    for (final w in p.portfolio)
                      Padding(
                        padding: const EdgeInsets.only(right: 10),
                        child: Photo(w.file, size: 140, label: w.caption?.ifEmpty('Réalisation') ?? 'Réalisation'),
                      ),
                  ],
                ),
              ),
            ],
            const Heading('Avis récents'),
            if (p.reviews.isEmpty) const Text('Pas encore d’avis.'),
            for (final r in p.reviews)
              Panel(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.star_rounded, color: teal, size: 18),
                        Text(' ${r.rating} sur 5', style: const TextStyle(fontWeight: FontWeight.w600)),
                      ],
                    ),
                    if (r.comment != null && r.comment!.isNotEmpty) Text('« ${r.comment} »'),
                    Text('${r.firstName}, ${dayLabel(niamey(r.at)).toLowerCase()}', style: small),
                  ],
                ),
              ),
          ],
        );
      },
    ),
  );
}

class PriceRow extends StatelessWidget {
  const PriceRow(this.label, this.price, {super.key});
  final String label, price;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(
      children: [
        Expanded(child: Text(label)),
        const SizedBox(width: 12),
        Text(price, style: const TextStyle(fontWeight: FontWeight.w700)),
      ],
    ),
  );
}

/// Débuts possibles pour un forfait : toutes les heures, dans les horaires du prestataire et dans le futur.
List<DateTime> startsFor(DateTime day, List<Slot> slots, int minutes, DateTime now) {
  int read(String t) => int.parse(t.substring(0, 2)) * 60 + int.parse(t.substring(3));
  return [
    for (final s in slots.where((s) => s.weekday == day.weekday))
      for (var m = read(s.start); m + minutes <= read(s.end); m += 60)
        if (atNiamey(day, 0, m).isAfter(now)) atNiamey(day, 0, m),
  ];
}

class ReservationScreen extends StatefulWidget {
  const ReservationScreen(this.provider, {super.key});
  final Provider provider;
  @override
  State<ReservationScreen> createState() => _ReservationScreenState();
}

class _ReservationScreenState extends State<ReservationScreen> {
  final _form = GlobalKey<FormState>();
  late Package _pack = widget.provider.packages.first;
  DateTime? _day, _start;
  String _mode = 'AT_HOME';
  late final _address = TextEditingController(text: context.session.user?.address);
  late final _district = TextEditingController(text: context.session.user?.district);

  @override
  void dispose() {
    _address.dispose();
    _district.dispose();
    super.dispose();
  }

  List<DateTime> _starts(DateTime day) => startsFor(day, widget.provider.slots, _pack.minutes, DateTime.now());

  Future<void> _book() async {
    if (_start == null) throw ApiError('Choisissez un jour et une heure.');
    if (!_form.currentState!.validate()) return;
    final nav = Navigator.of(context);
    final booking = await context.api.post('/bookings', {
      'packageId': _pack.id,
      'start': _start!.toIso8601String(),
      'serviceMode': _mode,
      if (_mode == 'AT_HOME') ...{'address': _address.text.trim(), 'district': _district.text.trim()},
    });
    nav.popUntil((r) => r.isFirst);
    nav.push(MaterialPageRoute<void>(builder: (_) => BookingScreen(booking['id'], justBooked: true)));
  }

  @override
  Widget build(BuildContext context) {
    final days = [for (var i = 0; i < 14; i++) today().add(Duration(days: i))].where((d) => _starts(d).isNotEmpty).toList();
    final day = days.contains(_day) ? _day : null;
    return Scaffold(
      appBar: AppBar(title: Text('Réserver ${widget.provider.firstName}')),
      body: Form(
        key: _form,
        child: PageBody(
          bottom: ActionButton('Réserver pour ${money(_pack.price)}', days.isEmpty ? null : _book),
          children: [
            const Heading('Quelle prestation ?'),
            for (final k in widget.provider.packages)
              Panel(
                selected: k.id == _pack.id,
                onTap: () => setState(() {
                  _pack = k;
                  _start = null;
                }),
                child: PriceRow(k.name, money(k.price)),
              ),
            if (days.isEmpty)
              const Empty('Aucun créneau dans les deux prochaines semaines.', icon: Icons.event_busy_outlined)
            else ...[
              const Heading('Quel jour ?'),
              Choices(
                values: days,
                label: dayLabel,
                selected: (d) => d == day,
                onTap: (d) => setState(() {
                  _day = d;
                  _start = null;
                }),
              ),
              if (day != null) ...[
                const Heading('À quelle heure ?'),
                Choices(values: _starts(day), label: (t) => hourLabel(niamey(t)), selected: (t) => t == _start, onTap: (t) => setState(() => _start = t)),
              ],
              const Heading('Où ?'),
              Choices(
                values: const ['AT_HOME', 'AT_WORKSHOP'],
                label: (m) => m == 'AT_HOME' ? 'Chez moi' : 'À l’atelier',
                selected: (m) => m == _mode,
                onTap: (m) => setState(() => _mode = m),
              ),
              const SizedBox(height: 12),
              if (_mode == 'AT_HOME') ...[Input('Adresse', _address, required: true, hint: 'Rue, repère', max: 300), Input('Quartier', _district)],
              Text('Vous payez à la fin, par mobile money ou en espèces.', style: Theme.of(context).textTheme.bodySmall),
            ],
          ],
        ),
      ),
    );
  }
}

class RequestForm extends StatefulWidget {
  const RequestForm(this.category, {super.key});
  final Category category;
  @override
  State<RequestForm> createState() => _RequestFormState();
}

class _RequestFormState extends State<RequestForm> {
  final _form = GlobalKey<FormState>();
  late final User _u = context.session.user!;
  final _title = TextEditingController(), _description = TextEditingController(), _min = TextEditingController(), _max = TextEditingController();
  late final _address = TextEditingController(text: _u.address), _district = TextEditingController(text: _u.district);
  late final _city = TextEditingController(text: _u.city ?? 'Niamey');
  late final _texts = {for (final f in widget.category.fields.where((f) => f.type == 'TEXT' || f.type == 'NUMBER')) f.id: TextEditingController()};
  final _picks = <int, String>{};
  final _photos = <Uint8List>[];
  late double? _lat = _u.latitude, _lng = _u.longitude;
  String _mode = 'AT_HOME';
  DateTime? _date;

  @override
  void dispose() {
    for (final c in [_title, _description, _min, _max, _address, _district, _city, ..._texts.values]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _publish() async {
    final missing = widget.category.fields.where((f) => f.required && !_texts.containsKey(f.id) && !_picks.containsKey(f.id)).firstOrNull;
    if (!_form.currentState!.validate() || missing != null) {
      throw ApiError(missing == null ? 'Complétez les champs signalés.' : 'À compléter : ${missing.label}.');
    }
    final nav = Navigator.of(context), api = context.api, messenger = ScaffoldMessenger.of(context);
    final id = (await api.post('/requests', {
      'category': widget.category.code,
      'title': _title.text.trim(),
      'description': _description.text.trim(),
      'serviceMode': _mode,
      'address': _address.text.trim(),
      'district': _district.text.trim(),
      'city': _city.text.trim(),
      'latitude': _lat,
      'longitude': _lng,
      'budgetMin': int.tryParse(_min.text),
      'budgetMax': int.tryParse(_max.text),
      'desiredDate': _date?.toIso8601String().substring(0, 10),
      'fields': {
        for (final t in _texts.entries)
          if (t.value.text.trim().isNotEmpty) '${t.key}': t.value.text.trim(),
        for (final p in _picks.entries) '${p.key}': p.value,
      },
    }))['id'];
    // La demande est déjà publiée : une photo qui échoue ne doit pas la faire publier deux fois.
    var failed = 0;
    for (final p in _photos) {
      try {
        await api.upload('/requests/$id/photos', p);
      } on ApiError {
        failed++;
      }
    }
    nav.popUntil((r) => r.isFirst);
    nav.push(MaterialPageRoute<void>(builder: (_) => QuotesScreen(id, _title.text.trim())));
    messenger.showSnackBar(SnackBar(content: Text(failed == 0 ? 'Demande publiée.' : 'Demande publiée, mais $failed photo(s) n’ont pas pu être envoyées.')));
  }

  Widget _field(Field f) {
    final label = f.required ? f.label : '${f.label} (facultatif)';
    if (_texts[f.id] case final c?) return Input(label, c, required: f.required, number: f.type == 'NUMBER', max: 500);
    if (f.type == 'DATE') {
      return Labeled(
        label,
        OutlinedButton(
          onPressed: () async {
            final d = await showDatePicker(context: context, firstDate: DateTime(1950), lastDate: DateTime(today().year + 5));
            if (d != null) setState(() => _picks[f.id] = DateTime.utc(d.year, d.month, d.day).toIso8601String().substring(0, 10));
          },
          child: Text(_picks[f.id] ?? 'Choisir une date'),
        ),
      );
    }
    final values = f.type == 'BOOLEAN' ? const ['true', 'false'] : f.options;
    return Labeled(
      label,
      Choices(
        values: values,
        label: (v) => f.type == 'BOOLEAN' ? (v == 'true' ? 'Oui' : 'Non') : v,
        selected: (v) => _picks[f.id] == v,
        onTap: (v) => setState(() => _picks[f.id] = v),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final nanny = widget.category.code == 'NOUNOU';
    final quick = [today(), today().add(const Duration(days: 1))];
    return Scaffold(
      appBar: AppBar(title: Text(widget.category.name)),
      body: Form(
        key: _form,
        child: PageBody(
          bottom: ActionButton('Publier la demande', _publish),
          children: [
            Input(
              'Votre besoin en quelques mots',
              _title,
              required: true,
              max: 200,
              hint: nanny
                  ? 'Garde le mercredi'
                  : widget.category.code == 'MENUISIER'
                  ? 'Table et six chaises'
                  : 'Freins, Toyota Corolla',
            ),
            Input('Expliquez', _description, required: true, lines: 3, max: 4000),
            for (final f in widget.category.fields) _field(f),
            Labeled('Photos (facultatif)', PhotoPicker(_photos, () => setState(() {}))),
            Labeled(
              'Où ?',
              Choices(
                values: const ['AT_HOME', 'AT_WORKSHOP'],
                label: (m) => m == 'AT_HOME' ? 'Chez moi' : (nanny ? 'Chez la nounou' : 'À l’atelier'),
                selected: (m) => m == _mode,
                onTap: (m) => setState(() => _mode = m),
              ),
            ),
            Input('Quartier', _district, required: true),
            Input('Ville', _city, required: true),
            if (_mode == 'AT_HOME') Input('Adresse', _address, hint: 'Rue, repère', max: 300, required: true),
            Text('Votre adresse exacte est donnée seulement au prestataire que vous choisissez.', style: Theme.of(context).textTheme.bodySmall),
            PositionButton(
              _lat != null,
              (lat, lng) => setState(() {
                _lat = lat;
                _lng = lng;
              }),
            ),
            const SizedBox(height: 12),
            Labeled(
              'Pour quand ?',
              Choices<DateTime?>(
                values: [...quick, if (_date != null && !quick.contains(_date)) _date, null],
                label: (d) => d == null ? 'Autre date' : dayLabel(d),
                selected: (d) => d != null && d == _date,
                onTap: (d) async {
                  if (d != null) return setState(() => _date = _date == d ? null : d);
                  final p = await showDatePicker(
                    context: context,
                    firstDate: DateTime(today().year, today().month, today().day),
                    lastDate: DateTime(today().year + 1, 12, 31),
                  );
                  if (p != null) setState(() => _date = DateTime.utc(p.year, p.month, p.day));
                },
              ),
            ),
            Row(
              spacing: 12,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(child: Input('Budget minimum', _min, number: true, hint: 'FCFA')),
                Expanded(
                  child: Input(
                    'Budget maximum',
                    _max,
                    number: true,
                    hint: 'FCFA',
                    validator: (v) {
                      final a = int.tryParse(_min.text), b = int.tryParse(v);
                      return a != null && b != null && b < a ? 'Doit dépasser le minimum.' : null;
                    },
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _Requests extends StatelessWidget {
  const _Requests();
  @override
  Widget build(BuildContext context) => Load<List<Request>>(
    load: () async => listOf(await context.api.get('/requests'), Request.new),
    builder: (context, list, reload) => PageBody(
      children: [
        Text('Vos demandes', style: Theme.of(context).textTheme.headlineMedium),
        const SizedBox(height: 16),
        if (list.isEmpty) const Empty('Choisissez un métier dans l’accueil pour publier votre première demande.', icon: Icons.description_outlined),
        for (final r in list)
          Panel(
            onTap: () => open(context, QuotesScreen(r.id, r.title)).then((_) => reload()),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(r.title, style: Theme.of(context).textTheme.titleMedium),
                      Text(switch (r.status) {
                        'PUBLISHED' => 'En attente de devis',
                        'QUOTED' => '${r.quotesCount} devis à comparer',
                        'CONFIRMED' => 'Prestataire choisi',
                        'COMPLETED' => 'Terminée',
                        _ => 'Annulée',
                      }, style: TextStyle(color: r.status == 'QUOTED' ? teal : muted, fontWeight: FontWeight.w600)),
                    ],
                  ),
                ),
                const Icon(Icons.chevron_right, color: muted),
              ],
            ),
          ),
      ],
    ),
  );
}

class QuotesScreen extends StatefulWidget {
  const QuotesScreen(this.requestId, this.title, {super.key});
  final int requestId;
  final String title;
  @override
  State<QuotesScreen> createState() => _QuotesScreenState();
}

class _QuotesScreenState extends State<QuotesScreen> {
  String _sort = 'Prix';

  int _compare(Quote a, Quote b) => switch (_sort) {
    'Note' => b.rating.compareTo(a.rating),
    'Délai' => (a.availableAt ?? DateTime.utc(9999)).compareTo(b.availableAt ?? DateTime.utc(9999)),
    _ => a.amount.compareTo(b.amount),
  };

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(widget.title)),
    body: Load<List<Quote>>(
      load: () async => listOf(await context.api.get('/requests/${widget.requestId}/quotes'), Quote.new),
      builder: (context, all, reload) {
        final list = [...all]..sort(_compare);
        return PageBody(
          children: [
            if (list.isEmpty)
              const Empty('Votre demande est visible par les prestataires de votre zone. Leurs devis apparaîtront ici.', icon: Icons.hourglass_empty)
            else ...[
              Text('${list.length} devis ${list.length > 1 ? 'reçus' : 'reçu'}', style: Theme.of(context).textTheme.headlineMedium),
              const SizedBox(height: 12),
              if (list.length > 1)
                Labeled(
                  'Classer par',
                  Choices(values: const ['Prix', 'Note', 'Délai'], label: (s) => s, selected: (s) => s == _sort, onTap: (s) => setState(() => _sort = s)),
                ),
            ],
            for (final q in list)
              Panel(
                onTap: () => open(context, ProviderScreen(q.providerId, quote: q)).then((_) => reload()),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Avatar(q.name),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(q.name, style: Theme.of(context).textTheme.titleMedium),
                              Rating(q.rating, q.reviewsCount),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Text(money(q.amount), style: Theme.of(context).textTheme.titleLarge),
                    Text(
                      q.status == 'ACCEPTED'
                          ? 'Devis accepté'
                          : q.status == 'REJECTED'
                          ? 'Non retenu'
                          : (q.availableAt == null ? 'Date à convenir' : moment(q.availableAt!)),
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
            if (all.every((q) => q.status == 'PENDING'))
              TextButton(
                onPressed: () async {
                  final api = context.api, nav = Navigator.of(context);
                  if (!await confirm(context, 'Annuler cette demande ?', 'Annuler la demande')) return;
                  try {
                    await api.post('/requests/${widget.requestId}/cancel');
                    nav.pop();
                  } on ApiError catch (e) {
                    if (context.mounted) say(context, e.message);
                  }
                },
                child: const Text('Annuler la demande'),
              ),
          ],
        );
      },
    ),
  );
}

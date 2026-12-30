import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import 'api.dart';
import 'ui.dart';

Future<List<Booking>> _bookings(BuildContext context) async => listOf(await context.api.get('/bookings'), Booking.new);

class BookingsTab extends StatefulWidget {
  const BookingsTab({super.key});
  @override
  State<BookingsTab> createState() => _BookingsTabState();
}

class _BookingsTabState extends State<BookingsTab> {
  static const _groups = {'IN_PROGRESS': 'En cours', 'SCHEDULED': 'À venir', 'COMPLETED': 'Terminées'};
  String? _picked;

  @override
  Widget build(BuildContext context) => Load<List<Booking>>(
    load: () => _bookings(context),
    builder: (context, all, reload) {
      // Ouvre le premier groupe qui contient quelque chose.
      final group = _picked ?? _groups.keys.firstWhere((g) => all.any((b) => b.status == g), orElse: () => 'IN_PROGRESS');
      final list = all.where((b) => b.status == group || (group == 'COMPLETED' && b.status == 'CANCELLED')).toList();
      return PageBody(
        children: [
          Text('Vos missions', style: Theme.of(context).textTheme.headlineMedium),
          const SizedBox(height: 12),
          Choices(values: _groups.keys.toList(), label: (g) => _groups[g]!, selected: (g) => g == group, onTap: (g) => setState(() => _picked = g)),
          const SizedBox(height: 12),
          if (list.isEmpty) const Empty('Aucune mission ici.', icon: Icons.event_available_outlined),
          for (final b in list) BookingTile(b, reload),
        ],
      );
    },
  );
}

class BookingTile extends StatelessWidget {
  const BookingTile(this.b, this.reload, {super.key});
  final Booking b;
  final Future<void> Function() reload;
  @override
  Widget build(BuildContext context) {
    final u = context.user;
    return Panel(
      onTap: () => open(context, BookingScreen(b.id)).then((_) => reload()),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(b.title, style: Theme.of(context).textTheme.titleMedium),
                Text(b.other(u.id)),
                Text(
                  bookingState(b, u.isProvider),
                  style: const TextStyle(color: teal, fontWeight: FontWeight.w600),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Text(money(b.amount), style: const TextStyle(fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }
}

String bookingState(Booking b, bool provider) {
  if (b.status == 'CANCELLED') return 'Annulée';
  if (b.disputed) return 'Problème signalé';
  return switch (b.status) {
    'SCHEDULED' => b.start == null ? 'Date à convenir' : moment(b.start!),
    'IN_PROGRESS' => 'Commencé à ${hourLabel(niamey(b.startedAt!))}',
    _ => paymentState(b, provider),
  };
}

String paymentState(Booking b, bool provider) => switch (b.paymentStatus) {
  'CONFIRMED' => 'Payée',
  'PENDING' => b.paymentMethod == 'CASH' && provider ? 'Espèces à confirmer' : 'Paiement en attente',
  _ => provider ? 'En attente de paiement' : 'À payer',
};

class BookingScreen extends StatelessWidget {
  const BookingScreen(this.id, {super.key, this.justBooked = false});
  final int id;
  final bool justBooked;

  @override
  Widget build(BuildContext context) {
    final u = context.user;
    return Scaffold(
      appBar: AppBar(title: const Text('Votre mission')),
      body: Load<(Booking, List<String>)>(
        load: () async {
          final api = context.api;
          final b = Booking(await api.get('/bookings/$id'));
          final photos = b.requestId == null ? <String>[] : List<String>.from(await api.get('/requests/${b.requestId}/photos'));
          return (b, photos);
        },
        builder: (context, data, reload) {
          final (b, photos) = data;
          final other = b.other(u.id), first = other.split(' ').first;
          return PageBody(
            bottom: _actions(context, b, u.isProvider, first, reload),
            children: [
              if (justBooked) const IconLine(Icons.check_circle_outline, 'C’est réservé.', color: green),
              Text(b.title, style: Theme.of(context).textTheme.headlineMedium),
              const SizedBox(height: 14),
              Panel(
                child: Row(
                  children: [
                    Avatar(other),
                    const SizedBox(width: 12),
                    Expanded(child: Text(other, style: Theme.of(context).textTheme.titleMedium)),
                    if (b.status != 'CANCELLED')
                      TextButton.icon(onPressed: () => open(context, ChatScreen(b)), icon: const Icon(Icons.chat_bubble_outline), label: const Text('Écrire')),
                  ],
                ),
              ),
              if (b.disputed)
                const Panel(
                  color: Color(0xFFF7E3E0),
                  child: IconLine(
                    Icons.flag_outlined,
                    'Problème signalé. Notre équipe vous contacte. Le paiement par mobile money est suspendu.',
                    color: danger,
                  ),
                ),
              if (b.status == 'CANCELLED')
                const Panel(child: Text('Cette mission est annulée.'))
              else ...[
                const Heading('Où en est-on ?'),
                Panel(
                  child: Column(
                    children: [
                      _Stage('Mission planifiée', b.start == null ? 'Date à convenir par message' : moment(b.start!), true),
                      _Stage('Travail en cours', b.startedAt == null ? null : 'Commencé à ${hourLabel(niamey(b.startedAt!))}', b.startedAt != null),
                      _Stage('Travail terminé', b.completedAt == null ? null : moment(b.completedAt!), b.completedAt != null),
                      _Stage('Paiement', b.completedAt == null ? null : paymentState(b, u.isProvider), b.paymentStatus == 'CONFIRMED', last: true),
                    ],
                  ),
                ),
              ],
              const Heading('Rendez-vous'),
              Panel(
                child: Column(
                  children: [
                    IconLine(
                      Icons.place_outlined,
                      [modeLabel(b.mode, provider: u.isProvider), b.address, b.district].where((s) => s != null && s.isNotEmpty).join(', '),
                    ),
                    IconLine(Icons.account_balance_wallet_outlined, '${money(b.amount)}, à payer à la fin'),
                  ],
                ),
              ),
              if (photos.isNotEmpty) ...[
                const Heading('Photos'),
                Wrap(spacing: 10, runSpacing: 10, children: [for (final p in photos) Photo(p, label: 'Photo de la demande')]),
              ],
              const SizedBox(height: 8),
              if (b.status == 'SCHEDULED')
                TextButton(
                  onPressed: () async {
                    final api = context.api;
                    final why = await ask(context, 'Pourquoi annuler ?', 'Annuler la mission', hint: '$first verra votre réponse');
                    if (why == null) return;
                    try {
                      await api.post('/bookings/$id/cancel', {'reason': why});
                      await reload();
                    } on ApiError catch (e) {
                      if (context.mounted) say(context, e.message);
                    }
                  },
                  child: const Text('Annuler la mission'),
                ),
              if (b.status != 'CANCELLED' && !b.disputed)
                TextButton.icon(
                  style: TextButton.styleFrom(foregroundColor: danger),
                  onPressed: () => open(context, DisputeScreen(b)).then((_) => reload()),
                  icon: const Icon(Icons.flag_outlined),
                  label: const Text('Signaler un problème'),
                ),
            ],
          );
        },
      ),
    );
  }

  Widget? _actions(BuildContext context, Booking b, bool provider, String first, Future<void> Function() reload) {
    final api = context.api;
    Future<void> finish() async {
      if (!await confirm(context, 'Le travail est bien terminé ?', 'Oui, terminé')) return;
      await api.post('/bookings/$id/complete');
      await reload();
    }

    if (provider) {
      if (b.status == 'SCHEDULED') {
        return ActionButton('Commencer le travail', () async {
          await api.post('/bookings/$id/start');
          await reload();
        });
      }
      if (b.status == 'IN_PROGRESS') return ActionButton('Le travail est fini', finish);
      if (b.paymentStatus == 'PENDING' && b.paymentMethod == 'CASH') {
        Future<void> receipt(bool received) async {
          if (!await confirm(
            context,
            received ? 'Avez-vous bien reçu ${money(b.amount)} ?' : 'Vous n’avez rien reçu ?',
            'Oui',
            body: received ? 'La commission sera retenue sur votre prochain paiement mobile money.' : '$first devra payer de nouveau.',
          )) {
            return;
          }
          await api.post('/bookings/$id/payment/cash-receipt', {'received': received});
          await reload();
        }

        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ActionButton('J’ai reçu ${money(b.amount)}', () => receipt(true)),
            const SizedBox(height: 8),
            ActionButton('Je n’ai rien reçu', () => receipt(false), soft: true),
          ],
        );
      }
      return null;
    }
    if (b.status == 'IN_PROGRESS') return ActionButton('Le travail est fini', finish);
    if (b.status != 'COMPLETED') return null;
    final canPay = b.paymentStatus == null || (b.paymentStatus == 'PENDING' && b.paymentMethod == 'CASH');
    return Column(
      mainAxisSize: MainAxisSize.min,
      spacing: 8,
      children: [
        if (canPay)
          ActionButton(b.paymentStatus == null ? 'Payer ${money(b.amount)}' : 'Changer de moyen de paiement', () async {
            await open(context, PaymentScreen(b));
            await reload();
          }, soft: b.paymentStatus != null),
        if (!b.reviewed && b.paymentStatus != null)
          ActionButton('Donner un avis', () async {
            await open(context, ReviewScreen(b));
            await reload();
          }),
      ],
    );
  }
}

class _Stage extends StatelessWidget {
  const _Stage(this.title, this.detail, this.done, {this.last = false});
  final String title;
  final String? detail;
  final bool done, last;
  @override
  Widget build(BuildContext context) => IntrinsicHeight(
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Column(
          children: [
            Icon(done ? Icons.check_circle : Icons.circle_outlined, color: done ? green : const Color(0xFF7D8F9C), semanticLabel: done ? 'Fait' : 'À venir'),
            if (!last) Expanded(child: Container(width: 2, color: done ? green : mist)),
          ],
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Padding(
            padding: EdgeInsets.only(bottom: last ? 0 : 18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(fontWeight: FontWeight.w700, color: done ? ink : muted),
                ),
                if (detail != null) Text(detail!, style: Theme.of(context).textTheme.bodySmall),
              ],
            ),
          ),
        ),
      ],
    ),
  );
}

class PaymentScreen extends StatefulWidget {
  const PaymentScreen(this.b, {super.key});
  final Booking b;
  @override
  State<PaymentScreen> createState() => _PaymentScreenState();
}

class _PaymentScreenState extends State<PaymentScreen> {
  String _method = 'MOBILE_MONEY';
  @override
  Widget build(BuildContext context) {
    final b = widget.b, first = b.providerName.split(' ').first, cash = _method == 'CASH';
    return Scaffold(
      appBar: AppBar(title: Text('Payer $first')),
      body: PageBody(
        bottom: ActionButton(cash ? 'J’ai donné ${money(b.amount)}' : 'Payer ${money(b.amount)}', () async {
          final nav = Navigator.of(context);
          await context.api.post('/bookings/${b.id}/payment', {'method': _method});
          nav.pop();
        }),
        children: [
          Panel(
            color: ink,
            child: DefaultTextStyle.merge(
              style: const TextStyle(color: Colors.white),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Montant convenu'),
                  Text(money(b.amount), style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w700)),
                  Text(b.title),
                ],
              ),
            ),
          ),
          const Heading('Comment payez-vous ?'),
          for (final (m, title, text) in [('MOBILE_MONEY', 'Mobile money', 'Depuis votre téléphone'), ('CASH', 'Espèces', 'Vous payez $first en main propre')])
            Panel(
              selected: m == _method,
              onTap: () => setState(() => _method = m),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: Theme.of(context).textTheme.titleMedium),
                  Text(text, style: Theme.of(context).textTheme.bodySmall),
                ],
              ),
            ),
          const SizedBox(height: 8),
          Text(
            cash
                ? 'Donnez l’argent à $first, puis confirmez ici. $first confirmera aussi de son côté.'
                : 'Notre équipe vous contacte pour finaliser le paiement. Il restera « en attente » jusqu’à sa confirmation.',
          ),
        ],
      ),
    );
  }
}

class ReviewScreen extends StatefulWidget {
  const ReviewScreen(this.b, {super.key});
  final Booking b;
  @override
  State<ReviewScreen> createState() => _ReviewScreenState();
}

class _ReviewScreenState extends State<ReviewScreen> {
  static const _words = ['Très mauvais', 'Mauvais', 'Correct', 'Bien', 'Très bien'];
  int _stars = 0;
  final _comment = TextEditingController();
  @override
  void dispose() {
    _comment.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Donner un avis')),
    body: PageBody(
      bottom: ActionButton(
        'Publier l’avis',
        _stars == 0
            ? null
            : () async {
                final nav = Navigator.of(context);
                await context.api.post('/bookings/${widget.b.id}/review', {'rating': _stars, 'comment': _comment.text.trim()});
                nav.pop();
              },
      ),
      children: [
        Text('Comment s’est passé le travail de ${widget.b.providerName.split(' ').first} ?', style: Theme.of(context).textTheme.titleLarge),
        const SizedBox(height: 16),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            for (var i = 1; i <= 5; i++)
              IconButton(
                tooltip: '$i sur 5',
                isSelected: i <= _stars,
                iconSize: 44,
                color: teal,
                onPressed: () => setState(() => _stars = i),
                icon: Icon(i <= _stars ? Icons.star_rounded : Icons.star_outline_rounded),
              ),
          ],
        ),
        Text(
          _stars == 0 ? 'Touchez une étoile' : _words[_stars - 1],
          textAlign: TextAlign.center,
          style: const TextStyle(fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 20),
        Input('Votre commentaire (facultatif)', _comment, lines: 3, max: 2000),
      ],
    ),
  );
}

class DisputeScreen extends StatefulWidget {
  const DisputeScreen(this.b, {super.key});
  final Booking b;
  @override
  State<DisputeScreen> createState() => _DisputeScreenState();
}

class _DisputeScreenState extends State<DisputeScreen> {
  final _text = TextEditingController();
  final _photos = <Uint8List>[];
  String? _reason;
  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.user.isProvider;
    final reasons = provider
        ? const ['Le client ne paie pas', 'Le client était absent', 'La demande a changé', 'Autre problème']
        : const ['Le travail est mal fait', 'Le prix demandé a changé', 'Le prestataire n’est pas venu', 'Autre problème'];
    return Scaffold(
      appBar: AppBar(title: const Text('Signaler un problème')),
      body: PageBody(
        bottom: ActionButton('Envoyer le signalement', () async {
          if (_reason == null) throw ApiError('Choisissez ce qui s’est passé.');
          final nav = Navigator.of(context), api = context.api, messenger = ScaffoldMessenger.of(context);
          final id = (await api.post('/bookings/${widget.b.id}/disputes', {'reason': _reason, 'description': _text.text.trim()}))['id'];
          var failed = 0;
          for (final p in _photos) {
            try {
              await api.upload('/disputes/$id/photos', p);
            } on ApiError {
              failed++;
            }
          }
          nav.pop();
          messenger.showSnackBar(
            SnackBar(content: Text(failed == 0 ? 'Signalement envoyé.' : 'Signalement envoyé, mais $failed photo(s) n’ont pas pu partir.')),
          );
        }),
        children: [
          const Heading('Que s’est-il passé ?'),
          for (final r in reasons)
            Panel(
              selected: r == _reason,
              onTap: () => setState(() => _reason = r),
              child: Text(r, style: const TextStyle(fontWeight: FontWeight.w600)),
            ),
          const SizedBox(height: 8),
          Input('Expliquez en quelques mots', _text, lines: 3, max: 4000),
          Labeled('Photos (facultatif)', PhotoPicker(_photos, () => setState(() {}))),
          Text('Notre équipe lit votre message, puis vous contacte tous les deux.', style: Theme.of(context).textTheme.bodySmall),
        ],
      ),
    );
  }
}

class ConversationsTab extends StatelessWidget {
  const ConversationsTab({super.key});
  @override
  Widget build(BuildContext context) {
    final me = context.user.id;
    return Load<List<Booking>>(
      load: () => _bookings(context),
      builder: (context, all, _) {
        final list = all.where((b) => b.status != 'CANCELLED').toList();
        return PageBody(
          children: [
            Text('Messages', style: Theme.of(context).textTheme.headlineMedium),
            const SizedBox(height: 16),
            if (list.isEmpty) const Empty('Vous pourrez écrire à un prestataire dès qu’une mission est prévue.', icon: Icons.chat_bubble_outline),
            for (final b in list)
              Panel(
                onTap: () => open(context, ChatScreen(b)),
                child: Row(
                  children: [
                    Avatar(b.other(me)),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(b.other(me), style: Theme.of(context).textTheme.titleMedium),
                          Text(b.title, style: Theme.of(context).textTheme.bodySmall),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
          ],
        );
      },
    );
  }
}

class ChatScreen extends StatefulWidget {
  const ChatScreen(this.b, {super.key});
  final Booking b;
  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  final _text = TextEditingController();
  final _messages = <Message>[];
  Timer? _timer;
  bool _loaded = false, _sending = false, _fetching = false;
  String? _error;

  String get _path => '/bookings/${widget.b.id}/messages';

  @override
  void initState() {
    super.initState();
    _fetch();
    // En attendant les notifications push, on relève les nouveaux messages tant que l'écran est ouvert.
    _timer = Timer.periodic(const Duration(seconds: 5), (_) => _fetch());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _text.dispose();
    super.dispose();
  }

  Future<void> _fetch() async {
    if (_fetching) return;
    _fetching = true;
    try {
      final news = listOf(await context.api.get(_path, {'after': '${_messages.isEmpty ? 0 : _messages.last.id}'}), Message.new);
      if (!mounted) return;
      if (news.isNotEmpty || !_loaded || _error != null) {
        setState(() {
          _messages.addAll(news);
          _loaded = true;
          _error = null;
        });
      }
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      _fetching = false;
    }
  }

  Future<void> _send(Future<void> Function(Api api) action) async {
    setState(() => _sending = true);
    try {
      await action(context.api);
      await _fetch();
    } on ApiError catch (e) {
      if (mounted) say(context, e.message);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _sendText(String text) async {
    if (text.trim().isEmpty) return;
    await _send((api) async {
      await api.post(_path, {'content': text.trim()});
      if (text == _text.text) _text.clear();
    });
  }

  @override
  Widget build(BuildContext context) {
    final u = context.user;
    final quick = u.isProvider ? const ['J’arrive', 'J’ai terminé'] : const ['D’accord, merci', 'Où êtes-vous ?'];
    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(widget.b.other(u.id)),
            Text(widget.b.title, style: Theme.of(context).textTheme.bodySmall),
          ],
        ),
      ),
      body: SafeArea(
        child: Column(
          children: [
            if (_error != null)
              Container(
                width: double.infinity,
                color: tealSoft,
                padding: const EdgeInsets.all(10),
                child: Text(_error!, textAlign: TextAlign.center),
              ),
            Expanded(
              child: !_loaded
                  ? (_error == null ? const Center(child: CircularProgressIndicator()) : const SizedBox())
                  : _messages.isEmpty
                  ? const Empty('Écrivez le premier message.', icon: Icons.chat_bubble_outline)
                  : ListView.builder(
                      reverse: true,
                      padding: const EdgeInsets.all(16),
                      itemCount: _messages.length,
                      itemBuilder: (_, i) => _Bubble(_messages[_messages.length - 1 - i], u.id),
                    ),
            ),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Row(
                spacing: 8,
                children: [for (final q in quick) ActionChip(label: Text(q), onPressed: _sending ? null : () => _sendText(q))],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 8, 12, 10),
              child: Row(
                children: [
                  IconButton(
                    tooltip: 'Envoyer une photo',
                    icon: const Icon(Icons.photo_camera_outlined),
                    onPressed: _sending
                        ? null
                        : () async {
                            final p = await pickPhoto(context);
                            if (p != null && mounted) await _send((api) => api.upload('$_path/photo', p));
                          },
                  ),
                  Expanded(
                    child: TextField(
                      controller: _text,
                      minLines: 1,
                      maxLines: 4,
                      textCapitalization: TextCapitalization.sentences,
                      inputFormatters: [LengthLimitingTextInputFormatter(2000)],
                      decoration: const InputDecoration(hintText: 'Votre message'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton.filled(
                    tooltip: 'Envoyer',
                    style: IconButton.styleFrom(minimumSize: const Size(50, 50)),
                    icon: const Icon(Icons.send),
                    onPressed: _sending ? null : () => _sendText(_text.text),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble(this.m, this.me);
  final Message m;
  final int me;
  @override
  Widget build(BuildContext context) {
    final mine = m.senderId == me;
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * .78),
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(color: mine ? ink : Colors.white, borderRadius: BorderRadius.circular(14)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (m.image != null) Photo(m.image!, size: 180, label: 'Photo reçue'),
            if (m.content != null) Text(m.content!, style: TextStyle(color: mine ? Colors.white : ink)),
            Text(moment(m.at), style: TextStyle(fontSize: 13, color: mine ? mist : muted)),
          ],
        ),
      ),
    );
  }
}

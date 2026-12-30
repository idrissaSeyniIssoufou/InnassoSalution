import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';

import 'api.dart';

// Couleurs de la charte.
const ink = Color(0xFF01152F);
const teal = Color(0xFF068380);
const muted = Color(0xFF51626F);
const ground = Color(0xFFF1F5F7);
const mist = Color(0xFFD3DDE3);
const tealSoft = Color(0xFFD9ECEB);
const green = Color(0xFF3F6B1F);
const danger = Color(0xFFA3271D);

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: teal,
  ).copyWith(primary: teal, onPrimary: Colors.white, secondaryContainer: tealSoft, onSecondaryContainer: ink, surface: ground, onSurface: ink, error: danger);
  final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(12));
  OutlineInputBorder border(Color c, [double w = 1]) => OutlineInputBorder(
    borderRadius: BorderRadius.circular(12),
    borderSide: BorderSide(color: c, width: w),
  );
  const strong = TextStyle(fontFamily: 'TitilliumWeb', fontWeight: FontWeight.w700, fontSize: 17);
  return ThemeData(
    colorScheme: scheme,
    fontFamily: 'TitilliumWeb',
    scaffoldBackgroundColor: ground,
    textTheme: const TextTheme(
      headlineMedium: TextStyle(fontSize: 26, fontWeight: FontWeight.w700, height: 1.15),
      titleLarge: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, height: 1.2),
      titleMedium: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, height: 1.25),
      bodyLarge: TextStyle(fontSize: 16, height: 1.4),
      bodyMedium: TextStyle(fontSize: 16, height: 1.4),
      bodySmall: TextStyle(fontSize: 14, height: 1.35, color: muted),
    ).apply(bodyColor: ink, displayColor: ink).copyWith(bodySmall: const TextStyle(fontSize: 14, height: 1.35, color: muted)),
    appBarTheme: const AppBarTheme(
      backgroundColor: ground,
      foregroundColor: ink,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(fontFamily: 'TitilliumWeb', fontSize: 22, fontWeight: FontWeight.w700, color: ink),
    ),
    dialogTheme: const DialogThemeData(
      backgroundColor: Colors.white,
      titleTextStyle: TextStyle(fontFamily: 'TitilliumWeb', fontSize: 21, fontWeight: FontWeight.w700, color: ink),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(minimumSize: const Size(64, 54), shape: shape, textStyle: strong),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(64, 54),
        shape: shape,
        textStyle: strong,
        foregroundColor: ink,
        backgroundColor: tealSoft,
        side: BorderSide.none,
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(minimumSize: const Size(48, 48), foregroundColor: ink, textStyle: strong.copyWith(fontSize: 16)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: border(const Color(0xFF7D8F9C)),
      enabledBorder: border(const Color(0xFF7D8F9C)),
      focusedBorder: border(teal, 2),
      errorMaxLines: 3,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: Colors.white,
      selectedColor: ink,
      showCheckmark: false,
      side: const BorderSide(color: Color(0xFF7D8F9C)),
      shape: shape,
      labelStyle: const TextStyle(fontFamily: 'TitilliumWeb', fontSize: 15, fontWeight: FontWeight.w600, color: ink),
      secondaryLabelStyle: const TextStyle(fontFamily: 'TitilliumWeb', fontSize: 15, fontWeight: FontWeight.w600, color: Colors.white),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
    ),
    navigationBarTheme: const NavigationBarThemeData(backgroundColor: Colors.white, indicatorColor: tealSoft),
    snackBarTheme: const SnackBarThemeData(
      backgroundColor: ink,
      behavior: SnackBarBehavior.floating,
      contentTextStyle: TextStyle(fontFamily: 'TitilliumWeb', fontSize: 16, color: Colors.white),
    ),
    dividerTheme: const DividerThemeData(color: mist, space: 1),
  );
}

// --- Textes ---------------------------------------------------------------

String money(num v) => '${NumberFormat.decimalPattern('fr').format(v).replaceAll('\u202f', '\u00a0')}\u00a0FCFA';
String decimal(num v) => NumberFormat('0.#', 'fr').format(v);

/// Tout est affiché à l'heure de Niamey (UTC+1, sans changement d'heure), quel que soit le réglage du téléphone.
DateTime niamey(DateTime t) => t.toUtc().add(const Duration(hours: 1));
DateTime today() => dayOf(niamey(DateTime.now()));
DateTime dayOf(DateTime t) => DateTime.utc(t.year, t.month, t.day);

/// Instant correspondant à une heure lue sur une montre à Niamey.
DateTime atNiamey(DateTime day, int hour, [int minute = 0]) => DateTime.utc(day.year, day.month, day.day, hour - 1, minute);

String dayLabel(DateTime day) => switch (dayOf(day).difference(today()).inDays) {
  0 => 'Aujourd’hui',
  1 => 'Demain',
  -1 => 'Hier',
  _ => toBeginningOfSentenceCase(DateFormat('EEEE d MMMM', 'fr').format(day)),
};
String hourLabel(DateTime t) => t.minute == 0 ? '${t.hour}\u00a0h' : '${t.hour}\u00a0h\u00a0${t.minute.toString().padLeft(2, '0')}';
String moment(DateTime t) => '${dayLabel(niamey(t))} à ${hourLabel(niamey(t))}';
String budget(Request r) => switch ((r.budgetMin, r.budgetMax)) {
  (final int a, final int b) => '${money(a).replaceAll('\u00a0FCFA', '')} à ${money(b)}',
  (final int a, null) => 'À partir de ${money(a)}',
  (null, final int b) => 'Jusqu’à ${money(b)}',
  _ => 'Budget à discuter',
};
String modeLabel(String mode, {bool provider = false}) => switch (mode) {
  'AT_HOME' => provider ? 'Chez le client' : 'Chez vous',
  'AT_WORKSHOP' => provider ? 'À votre atelier' : 'À l’atelier',
  _ => 'À distance',
};

IconData tradeIcon(String code) => switch (code) {
  'MECANICIEN' => Icons.build_outlined,
  'MENUISIER' => Icons.carpenter_outlined,
  'NOUNOU' => Icons.child_care_outlined,
  _ => Icons.handyman_outlined,
};

// --- Actions ---------------------------------------------------------------

void say(BuildContext context, String text) => ScaffoldMessenger.of(context)
  ..hideCurrentSnackBar()
  ..showSnackBar(SnackBar(content: Text(text)));

Future<T?> open<T>(BuildContext context, Widget screen) => Navigator.of(context).push<T>(MaterialPageRoute(builder: (_) => screen));

Future<bool> confirm(BuildContext context, String title, String action, {String? body}) async =>
    await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(title),
        content: body == null ? null : Text(body),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Retour')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(action)),
        ],
      ),
    ) ??
    false;

/// Demande une courte réponse. Renvoie null si la personne renonce.
Future<String?> ask(BuildContext context, String title, String action, {String? initial, String? hint, bool number = false}) =>
    showDialog<String>(context: context, builder: (_) => _Ask(title, action, initial, hint, number));

class _Ask extends StatefulWidget {
  const _Ask(this.title, this.action, this.initial, this.hint, this.number);
  final String title, action;
  final String? initial, hint;
  final bool number;
  @override
  State<_Ask> createState() => _AskState();
}

class _AskState extends State<_Ask> {
  late final _text = TextEditingController(text: widget.initial);
  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: TextField(
      controller: _text,
      autofocus: true,
      maxLines: widget.number ? 1 : null,
      keyboardType: widget.number ? TextInputType.number : null,
      inputFormatters: [if (widget.number) FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(widget.number ? 9 : 500)],
      onChanged: (_) => setState(() {}),
      decoration: InputDecoration(hintText: widget.hint),
    ),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Retour')),
      FilledButton(onPressed: _text.text.trim().isEmpty ? null : () => Navigator.pop(context, _text.text.trim()), child: Text(widget.action)),
    ],
  );
}

/// Photo prise ou choisie, réduite et convertie en JPEG (y compris le HEIC des iPhone) avant l'envoi.
Future<Uint8List?> pickPhoto(BuildContext context) async {
  final source = await showModalBottomSheet<ImageSource>(
    context: context,
    builder: (c) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(leading: const Icon(Icons.photo_camera_outlined), title: const Text('Prendre une photo'), onTap: () => Navigator.pop(c, ImageSource.camera)),
          ListTile(
            leading: const Icon(Icons.photo_library_outlined),
            title: const Text('Choisir une photo'),
            onTap: () => Navigator.pop(c, ImageSource.gallery),
          ),
        ],
      ),
    ),
  );
  if (source == null) return null;
  try {
    final file = await ImagePicker().pickImage(source: source, maxWidth: 1600, maxHeight: 1600, imageQuality: 85, requestFullMetadata: false);
    return await file?.readAsBytes();
  } on PlatformException {
    if (context.mounted) say(context, 'Autorisez l’accès aux photos dans les réglages du téléphone.');
    return null;
  }
}

/// Position du téléphone, demandée seulement quand la personne appuie sur le bouton.
Future<Position?> locate(BuildContext context) async {
  void refuse(String why) {
    if (context.mounted) say(context, why);
  }

  try {
    if (!await Geolocator.isLocationServiceEnabled()) {
      refuse('Activez la localisation du téléphone.');
      return null;
    }
    var allowed = await Geolocator.checkPermission();
    if (allowed == LocationPermission.denied) allowed = await Geolocator.requestPermission();
    if (allowed == LocationPermission.denied || allowed == LocationPermission.deniedForever) {
      refuse('Sans autorisation, indiquez votre quartier et votre ville.');
      return null;
    }
    return await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(timeLimit: Duration(seconds: 15)));
  } catch (_) {
    refuse('Position introuvable. Indiquez votre quartier et votre ville.');
    return null;
  }
}

// --- Éléments ---------------------------------------------------------------

/// Bouton qui attend la fin de l'action, empêche le double envoi et affiche l'erreur.
class ActionButton extends StatefulWidget {
  const ActionButton(this.label, this.action, {super.key, this.soft = false});
  final String label;
  final Future<void> Function()? action;
  final bool soft;
  @override
  State<ActionButton> createState() => _ActionButtonState();
}

class _ActionButtonState extends State<ActionButton> {
  bool _busy = false;

  /// Affichée au-dessus du bouton : un message en bas d'écran le recouvrirait.
  String? _error;

  Future<void> _run() async {
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.action!();
    } on ApiError catch (e) {
      _error = e.message;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final child = _busy
        ? Semantics(
            label: 'Envoi en cours',
            child: const SizedBox.square(dimension: 22, child: CircularProgressIndicator(strokeWidth: 3)),
          )
        : Text(widget.label, textAlign: TextAlign.center);
    final onPressed = _busy || widget.action == null ? null : _run;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (_error != null)
          Semantics(
            liveRegion: true,
            child: Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(color: const Color(0xFFF7E3E0), borderRadius: BorderRadius.circular(10)),
              child: Text(
                _error!,
                style: const TextStyle(color: danger, fontWeight: FontWeight.w600),
              ),
            ),
          ),
        widget.soft ? OutlinedButton(onPressed: onPressed, child: child) : FilledButton(onPressed: onPressed, child: child),
      ],
    );
  }
}

/// Charge des données, avec attente, erreur, nouvel essai et « tirer pour actualiser ».
class Load<T> extends StatefulWidget {
  const Load({super.key, required this.load, required this.builder});
  final Future<T> Function() load;
  final Widget Function(BuildContext context, T data, Future<void> Function() reload) builder;
  @override
  State<Load<T>> createState() => _LoadState<T>();
}

class _LoadState<T> extends State<Load<T>> {
  T? _data;
  bool _has = false;
  String? _error;
  int _turn = 0;

  @override
  void initState() {
    super.initState();
    _reload();
  }

  Future<void> _reload() async {
    final turn = ++_turn; // une réponse lente ne doit pas remplacer une plus récente
    try {
      final data = await widget.load();
      if (!mounted || turn != _turn) return;
      setState(() {
        _data = data;
        _has = true;
        _error = null;
      });
    } on ApiError catch (e) {
      if (!mounted || turn != _turn) return;
      if (_has) {
        say(context, e.message);
      } else {
        setState(() => _error = e.message);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_has) return RefreshIndicator(onRefresh: _reload, child: widget.builder(context, _data as T, _reload));
    if (_error == null) return const Center(child: CircularProgressIndicator());
    return Empty(
      _error!,
      icon: Icons.cloud_off_outlined,
      action: 'Réessayer',
      onAction: () {
        setState(() => _error = null);
        _reload();
      },
    );
  }
}

class Empty extends StatelessWidget {
  const Empty(this.text, {super.key, this.icon = Icons.inbox_outlined, this.action, this.onAction});
  final String text;
  final IconData icon;
  final String? action;
  final VoidCallback? onAction;
  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(32),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 40, color: muted),
          const SizedBox(height: 12),
          Text(text, textAlign: TextAlign.center),
          if (action != null) ...[const SizedBox(height: 16), FilledButton(onPressed: onAction, child: Text(action!))],
        ],
      ),
    ),
  );
}

/// Colonne défilante aux marges de l'application, avec un pied fixe facultatif.
class PageBody extends StatelessWidget {
  const PageBody({super.key, required this.children, this.bottom});
  final List<Widget> children;
  final Widget? bottom;
  @override
  Widget build(BuildContext context) => Column(
    children: [
      Expanded(
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children),
        ),
      ),
      if (bottom != null)
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
            child: SizedBox(width: double.infinity, child: bottom),
          ),
        ),
    ],
  );
}

class Panel extends StatelessWidget {
  const Panel({super.key, required this.child, this.onTap, this.selected = false, this.color = Colors.white});
  final Widget child;
  final VoidCallback? onTap;
  final bool selected;
  final Color color;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: Semantics(
      selected: selected,
      button: onTap != null,
      child: Material(
        color: color,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: BorderSide(color: selected ? ink : (color == Colors.white ? mist : color), width: selected ? 2 : 1),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: SizedBox(width: double.infinity, child: child),
          ),
        ),
      ),
    ),
  );
}

class Heading extends StatelessWidget {
  const Heading(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 18, bottom: 10),
    child: Semantics(header: true, child: Text(text, style: Theme.of(context).textTheme.titleLarge)),
  );
}

/// Libellé au-dessus d'un champ ou d'un groupe de choix.
class Labeled extends StatelessWidget {
  const Labeled(this.label, this.child, {super.key});
  final String label;
  final Widget child;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 16),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15)),
        const SizedBox(height: 6),
        child,
      ],
    ),
  );
}

class Input extends StatelessWidget {
  const Input(
    this.label,
    this.controller, {
    super.key,
    this.hint,
    this.number = false,
    this.lines = 1,
    this.required = false,
    this.max = 100,
    this.onChanged,
    this.validator,
  });
  final String label;
  final TextEditingController controller;
  final String? hint;
  final bool number, required;
  final int lines, max;
  final ValueChanged<String>? onChanged;
  final String? Function(String)? validator;
  @override
  Widget build(BuildContext context) => Labeled(
    label,
    Semantics(
      label: label,
      child: TextFormField(
        controller: controller,
        onChanged: onChanged,
        minLines: lines,
        maxLines: lines == 1 ? 1 : lines + 4,
        textCapitalization: TextCapitalization.sentences,
        keyboardType: number ? TextInputType.number : (lines > 1 ? TextInputType.multiline : null),
        inputFormatters: [if (number) FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(number ? 9 : max)],
        decoration: InputDecoration(hintText: hint),
        validator: (v) {
          final t = v?.trim() ?? '';
          if (required && t.isEmpty) return 'À compléter.';
          return validator?.call(t);
        },
      ),
    ),
  );
}

class Choices<T> extends StatelessWidget {
  const Choices({super.key, required this.values, required this.label, required this.selected, required this.onTap});
  final List<T> values;
  final String Function(T) label;
  final bool Function(T) selected;
  final ValueChanged<T> onTap;
  @override
  Widget build(BuildContext context) => Wrap(
    spacing: 8,
    runSpacing: 4,
    children: [for (final v in values) ChoiceChip(label: Text(label(v)), selected: selected(v), onSelected: (_) => onTap(v))],
  );
}

class Avatar extends StatelessWidget {
  const Avatar(this.name, {super.key, this.file, this.size = 48});
  final String name;
  final String? file;
  final double size;
  @override
  Widget build(BuildContext context) {
    final initials = name.split(' ').where((w) => w.isNotEmpty).take(2).map((w) => w.characters.first.toUpperCase()).join();
    return ExcludeSemantics(
      child: CircleAvatar(
        radius: size / 2,
        backgroundColor: tealSoft,
        foregroundImage: file == null ? null : NetworkImage(context.api.fileUrl(file!)),
        child: Text(
          initials,
          style: TextStyle(fontWeight: FontWeight.w700, fontSize: size * .34, color: ink),
        ),
      ),
    );
  }
}

/// Photo servie par l'API, avec le jeton pour les photos privées. S'agrandit au toucher.
class Photo extends StatelessWidget {
  const Photo(this.file, {super.key, this.size = 104, this.label = 'Photo'});
  final String file, label;
  final double size;
  @override
  Widget build(BuildContext context) {
    final image = NetworkImage(context.api.fileUrl(file), headers: context.api.authHeaders);
    Widget broken(BuildContext _, Object _, StackTrace? _) => const Center(child: Icon(Icons.broken_image_outlined, color: muted));
    return Semantics(
      button: true,
      image: true,
      label: label,
      child: GestureDetector(
        onTap: () => showDialog<void>(
          context: context,
          builder: (c) => Dialog.fullscreen(
            backgroundColor: ink,
            child: Stack(
              children: [
                Positioned.fill(
                  child: InteractiveViewer(
                    child: Image(image: image, errorBuilder: broken),
                  ),
                ),
                SafeArea(
                  child: IconButton(tooltip: 'Fermer', color: Colors.white, icon: const Icon(Icons.close), onPressed: () => Navigator.pop(c)),
                ),
              ],
            ),
          ),
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(12),
          child: Container(
            width: size,
            height: size,
            color: mist,
            child: Image(
              image: ResizeImage(image, width: (size * MediaQuery.devicePixelRatioOf(context)).round()),
              fit: BoxFit.cover,
              errorBuilder: broken,
            ),
          ),
        ),
      ),
    );
  }
}

/// Photos choisies, pas encore envoyées.
class PhotoPicker extends StatelessWidget {
  const PhotoPicker(this.photos, this.onChanged, {super.key, this.max = 5});
  final List<Uint8List> photos;
  final VoidCallback onChanged;
  final int max;
  @override
  Widget build(BuildContext context) => Wrap(
    spacing: 10,
    runSpacing: 10,
    children: [
      for (final p in photos)
        Stack(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: Image.memory(p, width: 96, height: 96, fit: BoxFit.cover, cacheWidth: 300),
            ),
            Positioned(
              right: 0,
              top: 0,
              child: IconButton.filled(
                tooltip: 'Retirer cette photo',
                style: IconButton.styleFrom(backgroundColor: ink),
                icon: const Icon(Icons.close, size: 18),
                onPressed: () {
                  photos.remove(p);
                  onChanged();
                },
              ),
            ),
          ],
        ),
      if (photos.length < max)
        AddTile('Ajouter une photo', () async {
          final p = await pickPhoto(context);
          if (p == null) return;
          photos.add(p);
          onChanged();
        }),
    ],
  );
}

class AddTile extends StatelessWidget {
  const AddTile(this.label, this.onTap, {super.key, this.size = 96});
  final String label;
  final VoidCallback onTap;
  final double size;
  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    child: Material(
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: const BorderSide(color: Color(0xFF7D8F9C)),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: SizedBox.square(
          dimension: size,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Icon(Icons.photo_camera_outlined),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: Text(
                  label,
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 13, height: 1.15, fontWeight: FontWeight.w600),
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

class Rating extends StatelessWidget {
  const Rating(this.value, this.count, {super.key});
  final num value;
  final int count;
  @override
  Widget build(BuildContext context) => count == 0
      ? Text('Pas encore d’avis', style: Theme.of(context).textTheme.bodySmall)
      : Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.star_rounded, size: 18, color: teal),
            const SizedBox(width: 4),
            Text('${decimal(value)} ($count avis)', style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15)),
          ],
        );
}

class IconLine extends StatelessWidget {
  const IconLine(this.icon, this.text, {super.key, this.color = ink});
  final IconData icon;
  final String text;
  final Color color;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 21, color: color),
        const SizedBox(width: 10),
        Expanded(
          child: Text(text, style: TextStyle(color: color)),
        ),
      ],
    ),
  );
}

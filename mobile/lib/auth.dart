import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import 'api.dart';
import 'ui.dart';

const _countries = {
  '+227': 'Niger',
  '+229': 'Bénin',
  '+226': 'Burkina Faso',
  '+225': 'Côte d’Ivoire',
  '+33': 'France',
  '+223': 'Mali',
  '+234': 'Nigeria',
  '+221': 'Sénégal',
  '+228': 'Togo',
};

enum _Step { phone, code, name }

/// Connexion et inscription : numéro, code SMS, puis nom et rôle pour un nouveau compte.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _phone = TextEditingController(), _code = TextEditingController(), _first = TextEditingController(), _last = TextEditingController();
  final _form = GlobalKey<FormState>();
  var _step = _Step.phone;
  var _prefix = '+227';
  String? _role;

  String get _number => '$_prefix${_phone.text.replaceAll(' ', '')}';

  @override
  void dispose() {
    for (final c in [_phone, _code, _first, _last]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _send() async {
    if (_phone.text.replaceAll(' ', '').length < 6) throw ApiError('Entrez votre numéro de téléphone.');
    await context.api.post('/auth/code', {'phone': _number});
    if (mounted) setState(() => _step = _Step.code);
  }

  Future<void> _verify() async {
    final signup = _step == _Step.name;
    if (_code.text.length != 6) throw ApiError('Le code a 6 chiffres.');
    if (signup) {
      if (!_form.currentState!.validate()) return;
      if (_role == null) throw ApiError('Dites-nous si vous cherchez ou proposez des services.');
    }
    final session = context.session;
    try {
      final reply = await session.api.post('/auth/verify', {
        'phone': _number,
        'code': _code.text,
        if (signup) ...{'firstName': _first.text.trim(), 'lastName': _last.text.trim(), 'role': _role},
      });
      await session.login(reply);
    } on ApiError catch (e) {
      // Numéro inconnu : le code est bon, il manque seulement l'identité.
      if (e.status == 409 && !signup) {
        if (mounted) setState(() => _step = _Step.name);
      } else {
        if (signup && mounted && e.status == 400) {
          _code.clear();
          setState(() => _step = _Step.phone);
        }
        rethrow;
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final titles = {_Step.phone: 'Entrez votre numéro', _Step.code: 'Entrez le code reçu', _Step.name: 'Créez votre compte'};
    return Scaffold(
      body: Column(
        children: [
          Container(
            width: double.infinity,
            color: ink,
            child: SafeArea(
              bottom: false,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 32, horizontal: 20),
                child: Column(
                  children: [
                    Image.asset('assets/logo-blanc.png', width: 200, semanticLabel: 'Groupe Innasso Solution'),
                    const SizedBox(height: 14),
                    const Text(
                      'Les bons artisans, près de chez vous.',
                      style: TextStyle(color: Colors.white),
                      textAlign: TextAlign.center,
                    ),
                  ],
                ),
              ),
            ),
          ),
          Expanded(
            child: Form(
              key: _form,
              child: PageBody(
                children: [
                  Heading(titles[_step]!),
                  ...switch (_step) {
                    _Step.phone => [
                      Labeled(
                        'Pays',
                        DropdownButtonFormField<String>(
                          initialValue: _prefix,
                          isExpanded: true,
                          items: [for (final c in _countries.entries) DropdownMenuItem(value: c.key, child: Text('${c.value} (${c.key})'))],
                          onChanged: (v) => setState(() => _prefix = v!),
                        ),
                      ),
                      Labeled(
                        'Numéro de téléphone',
                        Semantics(
                          label: 'Numéro de téléphone',
                          child: TextField(
                            controller: _phone,
                            keyboardType: TextInputType.phone,
                            autofillHints: const [AutofillHints.telephoneNumberNational],
                            inputFormatters: [FilteringTextInputFormatter.allow(RegExp('[0-9 ]')), LengthLimitingTextInputFormatter(16)],
                            decoration: const InputDecoration(hintText: '90 00 00 00'),
                          ),
                        ),
                      ),
                      Text('Vous recevrez un code par SMS pour confirmer que ce numéro est le vôtre.', style: Theme.of(context).textTheme.bodySmall),
                      const SizedBox(height: 16),
                      ActionButton('Recevoir le code', _send),
                    ],
                    _Step.code => [
                      Labeled(
                        'Code à 6 chiffres',
                        Semantics(
                          label: 'Code à 6 chiffres',
                          child: TextField(
                            controller: _code,
                            autofocus: true,
                            keyboardType: TextInputType.number,
                            autofillHints: const [AutofillHints.oneTimeCode],
                            inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
                            style: const TextStyle(fontSize: 24, letterSpacing: 8, fontWeight: FontWeight.w700),
                          ),
                        ),
                      ),
                      Text('Envoyé au $_prefix ${_phone.text}.', style: Theme.of(context).textTheme.bodySmall),
                      const SizedBox(height: 16),
                      ActionButton('Se connecter', _verify),
                      TextButton(
                        onPressed: () => setState(() {
                          _code.clear();
                          _step = _Step.phone;
                        }),
                        child: const Text('Changer de numéro'),
                      ),
                    ],
                    _Step.name => [
                      Input('Prénom', _first, required: true),
                      Input('Nom', _last, required: true),
                      const Labeled('Que voulez-vous faire ?', SizedBox.shrink()),
                      Panel(
                        selected: _role == 'CLIENT',
                        onTap: () => setState(() => _role = 'CLIENT'),
                        child: const _RoleChoice(Icons.search, 'Trouver un prestataire', 'Vous avez besoin d’un service'),
                      ),
                      Panel(
                        selected: _role == 'PROVIDER',
                        onTap: () => setState(() => _role = 'PROVIDER'),
                        child: const _RoleChoice(Icons.handyman_outlined, 'Proposer mes services', 'Vous êtes artisan ou nounou'),
                      ),
                      const SizedBox(height: 8),
                      ActionButton('Créer mon compte', _verify),
                    ],
                  },
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _RoleChoice extends StatelessWidget {
  const _RoleChoice(this.icon, this.title, this.text);
  final IconData icon;
  final String title, text;
  @override
  Widget build(BuildContext context) => Row(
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
    ],
  );
}

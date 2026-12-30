import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

typedef Json = Map<String, dynamic>;

/// Refus de l'API ou panne de réseau. Le message est prêt à être affiché.
class ApiError implements Exception {
  ApiError(this.message, [this.status = 0]);
  final String message;
  final int status;
  @override
  String toString() => message;
}

class Api {
  Api(this._http, this.base);
  final http.Client _http;
  final Uri base;
  String? token;

  /// Appelé quand le jeton n'est plus accepté (expiré, ou compte suspendu).
  VoidCallback? onExpired;

  Map<String, String> get authHeaders => {if (token != null) 'Authorization': 'Bearer $token'};

  Uri _uri(String path, [Map<String, String>? query]) => base.replace(path: '/api/v1$path', queryParameters: query);
  String fileUrl(String id) => _uri('/files/$id').toString();

  Future<dynamic> get(String path, [Map<String, String>? query]) => _send(http.Request('GET', _uri(path, query)));
  Future<dynamic> post(String path, [Object? body]) => _json('POST', path, body);
  Future<dynamic> put(String path, Object body) => _json('PUT', path, body);
  Future<dynamic> delete(String path) => _json('DELETE', path, null);

  Future<dynamic> upload(String path, Uint8List photo, {String method = 'POST', Map<String, String> fields = const {}}) => _send(
    http.MultipartRequest(method, _uri(path))
      ..fields.addAll(fields)
      ..files.add(http.MultipartFile.fromBytes('file', photo, filename: 'photo.jpg')),
    const Duration(seconds: 90),
  );

  Future<dynamic> _json(String method, String path, Object? body) {
    final request = http.Request(method, _uri(path));
    if (body != null) {
      request.headers['Content-Type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    return _send(request);
  }

  Future<dynamic> _send(http.BaseRequest request, [Duration timeout = const Duration(seconds: 20)]) async {
    request.headers.addAll(authHeaders);
    final sentToken = token;
    final http.Response r;
    try {
      r = await http.Response.fromStream(await _http.send(request)).timeout(timeout);
    } on TimeoutException {
      throw ApiError('La connexion est trop lente. Réessayez.');
    } on Exception {
      // Réseau coupé, certificat refusé par un portail wifi, réponse interrompue…
      throw ApiError('Pas de connexion internet. Réessayez.');
    }
    dynamic body;
    try {
      body = r.body.isEmpty ? null : jsonDecode(utf8.decode(r.bodyBytes));
    } on FormatException {
      body = null;
    }
    if (r.statusCode < 300) return body;
    if (r.statusCode == 401 && sentToken != null) {
      if (sentToken == token) onExpired?.call();
      throw ApiError('Reconnectez-vous pour continuer.', 401);
    }
    final fields = body is Map ? body['fields'] : null;
    final detail = fields is Map && fields.isNotEmpty ? fields.values.first : (body is Map ? body['detail'] : null);
    throw ApiError(r.statusCode >= 500 || detail == null ? 'Une erreur est survenue. Réessayez.' : '$detail', r.statusCode);
  }
}

/// Compte connecté. Le jeton est gardé dans l'espace sécurisé du téléphone.
class Session extends ChangeNotifier {
  Session(this.api) {
    api.onExpired = logout;
  }
  final Api api;
  static const _store = FlutterSecureStorage();
  User? user;
  bool ready = false;

  /// Panne au démarrage : on garde le jeton et on propose de réessayer.
  String? startError;

  Future<void> start() async {
    startError = null;
    ready = false;
    notifyListeners();
    api.token = await _store.read(key: 'token');
    if (api.token != null) {
      try {
        user = User(await api.get('/me'));
      } on ApiError catch (e) {
        if (e.status != 401) startError = e.message;
      }
    }
    ready = true;
    notifyListeners();
  }

  Future<void> login(Json session) async {
    api.token = session['token'];
    await _store.write(key: 'token', value: api.token);
    user = User(session['user']);
    notifyListeners();
  }

  void update(User u) {
    user = u;
    notifyListeners();
  }

  Future<void> logout() async {
    api.token = null;
    user = null;
    startError = null;
    notifyListeners();
    await _store.delete(key: 'token');
  }
}

class SessionScope extends InheritedNotifier<Session> {
  const SessionScope({super.key, required Session session, required super.child}) : super(notifier: session);
}

extension SessionContext on BuildContext {
  /// Sans abonnement : utilisable partout, y compris dans initState.
  Session get session => getInheritedWidgetOfExactType<SessionScope>()!.notifier!;
  Api get api => session.api;

  /// Le compte connecté ; l'écran se redessine quand il change.
  User get user =>
      dependOnInheritedWidgetOfExactType<SessionScope>()!.notifier!.user ?? User(const {'id': 0, 'firstName': '', 'lastName': '', 'role': 'CLIENT'});
}

// Réponses de l'API : de simples vues typées sur le JSON reçu.

DateTime? _date(Object? v) => v == null ? null : DateTime.parse(v as String);
List<T> listOf<T>(dynamic json, T Function(Json) make) => [for (final e in json as List) make(e as Json)];

extension type User(Json j) {
  int get id => j['id'];
  String get firstName => j['firstName'];
  String get lastName => j['lastName'];
  String get phone => j['phone'] ?? '';
  bool get isProvider => j['role'] == 'PROVIDER';
  bool get isAdmin => j['role'] == 'ADMIN';
  String? get address => j['address'];
  String? get district => j['district'];
  String? get city => j['city'];
  double? get latitude => (j['latitude'] as num?)?.toDouble();
  double? get longitude => (j['longitude'] as num?)?.toDouble();
  String? get avatar => j['avatarFileId'];
}

extension type Category(Json j) {
  String get code => j['code'];
  String get name => j['name'];
  String get description => j['description'] ?? '';
  List<Field> get fields => listOf(j['fields'], Field.new);
}

extension type Field(Json j) {
  int get id => j['id'];
  String get label => j['label'];
  String get type => j['type'];
  bool get required => j['required'];
  List<String> get options => List<String>.from(j['options'] ?? const []);
}

/// Prestataire : ligne de recherche ou fiche complète.
extension type Provider(Json j) {
  int get id => j['id'];
  String get name => '${j['firstName']} ${j['lastName']}';
  String get firstName => j['firstName'];
  String get headline => j['headline'] ?? '';
  String? get bio => j['bio'];
  String? get district => j['district'];
  num get rating => j['averageRating'];
  int get reviewsCount => j['reviewsCount'];
  int? get years => j['experienceYears'];
  num? get distanceKm => j['distanceKm'];
  bool get availableToday => j['availableToday'] ?? false;
  String? get avatar => j['avatarFileId'];
  List<Package> get packages => listOf(j['packages'], Package.new);
  List<Slot> get slots => listOf(j['availability'], Slot.new);
  List<Work> get portfolio => listOf(j['portfolio'], Work.new);
  List<Review> get reviews => listOf(j['reviews'], Review.new);
}

/// Profil du prestataire connecté.
extension type MyProfile(Json j) {
  String get headline => j['headline'] ?? '';
  String get bio => j['bio'] ?? '';
  int? get years => j['experienceYears'];
  int? get hourlyRate => j['hourlyRate'];
  int get radius => j['interventionRadiusKm'];
  String get status => j['verificationStatus'];
  String get level => j['verificationLevel'];
  String? get rejectionReason => j['rejectionReason'];
  bool get accepts => j['acceptsNewRequests'];
  List<String> get categories => List<String>.from(j['categories']);
  List<Package> get packages => listOf(j['packages'], Package.new);
  List<Slot> get slots => listOf(j['availability'], Slot.new);
  List<Work> get portfolio => listOf(j['portfolio'], Work.new);
  num get commissionRate => j['commissionRate'];

  /// Corps attendu par PUT /me/provider, qui remplace tout le profil.
  Json toUpdate({bool? accepts}) => {
    for (final k in ['headline', 'bio', 'experienceYears', 'hourlyRate', 'interventionZone', 'interventionRadiusKm', 'categories']) k: j[k],
    'acceptsNewRequests': accepts ?? this.accepts,
  };
}

extension type Package(Json j) {
  int get id => j['id'];
  String get category => j['category'];
  String get name => j['name'];
  int get price => j['price'];
  int get minutes => j['durationMinutes'];
}

extension type Slot(Json j) {
  int get weekday => j['weekday'];
  String get start => (j['startTime'] as String).substring(0, 5);
  String get end => (j['endTime'] as String).substring(0, 5);
}

extension type Work(Json j) {
  int get id => j['id'];
  String get file => j['fileId'];
  String? get caption => j['caption'];
}

extension type Review(Json j) {
  String get firstName => j['firstName'];
  int get rating => j['rating'];
  String? get comment => j['comment'];
  DateTime get at => _date(j['createdAt'])!;
}

/// Demande, vue par son client ou par un prestataire.
extension type Request(Json j) {
  int get id => j['id'];
  String get category => j['category'];
  String get title => j['title'];
  String get description => j['description'];
  String get mode => j['serviceMode'];
  String? get district => j['district'];
  String? get city => j['city'];
  num? get distanceKm => j['distanceKm'];
  int? get budgetMin => j['budgetMin'];
  int? get budgetMax => j['budgetMax'];
  DateTime? get desiredDate => _date(j['desiredDate']);
  String get status => j['status'] ?? '';
  int get quotesCount => j['quotesCount'] ?? 0;
  String? get myQuoteStatus => j['myQuoteStatus'];
  Map<String, String> get fields => Map<String, String>.from(j['fields'] ?? const {});
}

extension type Quote(Json j) {
  int get id => j['id'];
  int get providerId => j['providerId'];
  String get name => '${j['firstName']} ${j['lastName']}';
  num get rating => j['averageRating'];
  int get reviewsCount => j['reviewsCount'];
  int get amount => j['amount'];
  DateTime? get availableAt => _date(j['availableAt']);
  String? get message => j['message'];
  String get status => j['status'];
}

extension type Booking(Json j) {
  int get id => j['id'];
  int? get requestId => j['requestId'];
  String get title => j['title'];
  int get clientId => j['clientId'];
  String get clientName => j['clientName'];
  int get providerId => j['providerId'];
  String get providerName => j['providerName'];
  String get mode => j['serviceMode'];
  String? get address => j['address'];
  String? get district => j['district'];
  DateTime? get start => _date(j['scheduledStart']);
  int get amount => j['finalAmount'];
  String get status => j['status'];
  DateTime? get startedAt => _date(j['startedAt']);
  DateTime? get completedAt => _date(j['completedAt']);
  String? get paymentStatus => j['paymentStatus'];
  String? get paymentMethod => j['paymentMethod'];
  bool get disputed => j['disputed'];
  bool get reviewed => j['reviewed'];
  String other(int me) => me == clientId ? providerName : clientName;
}

extension type Message(Json j) {
  int get id => j['id'];
  int get senderId => j['senderId'];
  String? get content => j['content'];
  String? get image => j['imageFileId'];
  DateTime get at => _date(j['createdAt'])!;
}

extension type Wallet(Json j) {
  int get balance => j['balance'];
  int get commissionDue => j['commissionDue'];
  List<Operation> get operations => listOf(j['operations'], Operation.new);
}

extension type Operation(Json j) {
  bool get isWithdrawal => j['kind'] == 'WITHDRAWAL';
  String get label => j['label'];
  DateTime get at => _date(j['date'])!;
  bool get cash => j['method'] == 'CASH';
  String get status => j['status'];
  int get amount => j['amount'];
  int get net => j['net'];
}

extension type Document(Json j) {
  int get id => j['id'];
  String get type => j['documentType'];
  String get status => j['status'];
  String? get rejectionReason => j['rejectionReason'];
}

extension type Notice(Json j) {
  String get title => j['title'];
  String? get body => j['body'];
  bool get isRead => j['isRead'];
  DateTime get at => _date(j['createdAt'])!;
}

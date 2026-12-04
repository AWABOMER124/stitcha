import 'dart:convert';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'models.dart';

abstract class BusinessRepository {
  Future<BusinessProfile?> restore();
  Future<BusinessProfile> login(String identifier, String password);
  Future<void> logout();
  Future<void> recoverPassword(String email);
  Future<String> uploadImage(Uint8List bytes, WorkContext context);
  Future<Map<String, dynamic>> get(String path, WorkContext context, {Map<String, dynamic>? query});
  Future<Map<String, dynamic>> post(String path, WorkContext context, Map<String, dynamic> body);
  Future<Uint8List> download(String path, WorkContext context);
}

/// Business credentials have their own storage key and never use customer tokens.
class BusinessApi implements BusinessRepository {
  final FlutterSecureStorage storage;
  final Dio dio;
  static const _key = 'wasla_business_credentials_v1';
  Map<String, dynamic>? _tokens;
  Future<void>? _refreshing;
  Future<void> _storageQueue = Future<void>.value();
  int _generation = 0;
  BusinessApi({FlutterSecureStorage? secureStorage, Dio? client})
      : storage = secureStorage ?? const FlutterSecureStorage(aOptions: AndroidOptions(encryptedSharedPreferences: true)),
        dio = client ?? Dio(BaseOptions(baseUrl: _baseUrl(),
          connectTimeout: const Duration(seconds: 15), receiveTimeout: const Duration(seconds: 20),
          headers: const {'Accept': 'application/json', 'Content-Type': 'application/json'}));
  static String _baseUrl() {
    const configured = String.fromEnvironment('BUSINESS_API_BASE_URL');
    if (configured.isEmpty && kReleaseMode) throw StateError('BUSINESS_API_BASE_URL is required');
    final value = configured.isEmpty ? 'http://10.0.2.2:3000/api/business/' : configured;
    final uri = Uri.parse(value);
    if (uri.host.isEmpty || uri.userInfo.isNotEmpty || uri.hasQuery || uri.hasFragment ||
        (kReleaseMode && uri.scheme != 'https')) {
      throw StateError('Invalid business API origin');
    }
    return value.endsWith('/') ? value : '$value/';
  }
  Map<String, dynamic> _data(Response<dynamic> response) => Map<String, dynamic>.from((response.data as Map)['data'] as Map);
  BusinessFailure _failure(DioException error) {
    dynamic body = error.response?.data;
    if (body is List<int> && body.length <= 8192) { try { body = jsonDecode(utf8.decode(body)); } catch (_) { body = null; } }
    return BusinessFailure(body is Map && body['message'] is String ? body['message'] as String
      : 'تعذر الاتصال. تحقق من الإنترنت وحاول مجددًا.', error.response?.statusCode);
  }
  Future<void> _storageTask(Future<void> Function() work) {
    final operation = _storageQueue.then((_) => work());
    _storageQueue = operation.catchError((Object _) {});
    return operation;
  }
  Future<void> _save(Map<String, dynamic> data, int generation) async {
    final pair = {'accessToken': data['accessToken'] as String, 'refreshToken': data['refreshToken'] as String};
    // One encrypted record prevents mismatched token pairs after rotation.
    await _storageTask(() async {
      if (generation != _generation) throw const BusinessFailure('انتهت الجلسة.', 401);
      await storage.write(key: _key, value: jsonEncode(pair));
      if (generation != _generation) { await storage.delete(key: _key); throw const BusinessFailure('انتهت الجلسة.', 401); }
      _tokens = pair;
    });
  }
  Future<void> _clear() async { _generation++; _tokens = null; await _storageTask(() => storage.delete(key: _key)); }
  @override
  Future<BusinessProfile?> restore() async {
    final generation = _generation;
    await _storageQueue;
    final value = await storage.read(key: _key);
    if (generation != _generation) return null;
    if (value == null) return null;
    try { _tokens = Map<String, dynamic>.from(jsonDecode(value) as Map); }
    catch (_) { await _clear(); return null; }
    if (_tokens?['accessToken'] is! String || _tokens?['refreshToken'] is! String) { await _clear(); return null; }
    try { return BusinessProfile.fromJson(await _authorized('me')); }
    on BusinessFailure catch (e) { if (e.status == 401 || e.status == 403) { await _clear(); return null; } rethrow; }
  }
  @override
  Future<BusinessProfile> login(String identifier, String password) async {
    final generation = ++_generation;
    try {
      final data = _data(await dio.post<dynamic>('auth/login', data: {'identifier': identifier.trim(), 'password': password}));
      final profile = BusinessProfile.fromJson(data);
      await _save(data, generation);
      return profile;
    } on DioException catch (e) { throw _failure(e); }
  }
  Future<void> _refresh() async {
    final existing = _refreshing;
    if (existing != null) { await existing; return; }
    final future = _rotate(); _refreshing = future;
    try { await future; } finally { _refreshing = null; }
  }
  Future<void> _rotate() async {
    final token = _tokens?['refreshToken'], generation = _generation;
    if (token is! String) throw const BusinessFailure('سجّل الدخول مجددًا.', 401);
    try {
      final result = _data(await dio.post<dynamic>('auth/refresh', data: {'refreshToken': token}));
      if (generation != _generation) throw const BusinessFailure('انتهت الجلسة.', 401);
      await _save(result, generation);
    } on DioException catch (e) {
      if (e.response?.statusCode == 401 || e.response?.statusCode == 403) await _clear();
      throw _failure(e);
    }
  }
  Future<Response<dynamic>> _response(String path, {WorkContext? context, Map<String, dynamic>? query, ResponseType? responseType}) async {
    for (var attempt = 0; attempt < 2; attempt++) {
      final usedToken = _tokens?['accessToken'];
      if (usedToken is! String) throw const BusinessFailure('سجّل الدخول مجددًا.', 401);
      try {
        return await dio.get<dynamic>(path, queryParameters: query,
          options: Options(responseType: responseType, headers: {'Authorization': 'Bearer $usedToken',
            if (context != null) 'X-Wasla-Context': context.id}));
      } on DioException catch (e) {
        if (e.response?.statusCode == 401 && attempt == 0) {
          // A concurrent request may already have refreshed this exact token.
          if (_tokens?['accessToken'] == usedToken) await _refresh();
          continue;
        }
        if (e.response?.statusCode == 401) await _clear();
        throw _failure(e);
      }
    }
    throw const BusinessFailure('سجّل الدخول مجددًا.', 401);
  }
  Future<Map<String, dynamic>> _authorized(String path, {WorkContext? context, Map<String, dynamic>? query}) async =>
    _data(await _response(path, context: context, query: query));
  @override
  Future<Uint8List> download(String path, WorkContext context) async {
    final response = await _response(path, context: context, responseType: ResponseType.bytes);
    final bytes = Uint8List.fromList(List<int>.from(response.data as List));
    if (!(response.headers.value('content-type') ?? '').toLowerCase().contains('application/pdf') || bytes.length < 5 || bytes.length > 8 * 1024 * 1024 || utf8.decode(bytes.sublist(0, 5), allowMalformed: true) != '%PDF-') {
      throw const BusinessFailure('ملف البوليصة غير صالح. أعد المحاولة.');
    }
    return bytes;
  }
  @override
  Future<Map<String, dynamic>> get(String path, WorkContext context, {Map<String, dynamic>? query}) =>
    _authorized(path, context: context, query: query);
  @override
  Future<Map<String, dynamic>> post(String path, WorkContext context, Map<String, dynamic> body) async {
    // No asynchronous preflight: a context switch/logout cannot race a delayed
    // refresh into submitting a write. Writes are never automatically retried.
    final token = _tokens?['accessToken'];
    if (token is! String) throw const BusinessFailure('سجّل الدخول مجددًا.', 401);
    try {
      return _data(await dio.post<dynamic>(path, data: body, options: Options(headers: {
        'Authorization': 'Bearer $token', 'X-Wasla-Context': context.id,
      })));
    } on DioException catch (e) { throw _failure(e); }
  }
  @override
  Future<void> recoverPassword(String email) async {
    try { await dio.post<dynamic>(Uri.parse(dio.options.baseUrl).resolve('../auth/forgot-password').toString(), data: {'email': email.trim()}); }
    on DioException catch (e) { throw _failure(e); }
  }
  @override
  Future<String> uploadImage(Uint8List bytes, WorkContext context) async {
    if (bytes.isEmpty || bytes.length > 5 * 1024 * 1024) throw const BusinessFailure('الصورة كبيرة جدًا.');
    final token = _tokens?['accessToken'];
    if (token is! String) throw const BusinessFailure('سجّل الدخول مجددًا.', 401);
    final mime = bytes.length >= 12 && bytes[0] == 0x89 && bytes[1] == 0x50 ? 'image/png' : bytes.length >= 12 && bytes[0] == 0xff && bytes[1] == 0xd8 ? 'image/jpeg' : bytes.length >= 12 && String.fromCharCodes(bytes.take(4)) == 'RIFF' && String.fromCharCodes(bytes.skip(8).take(4)) == 'WEBP' ? 'image/webp' : null;
    if (mime == null) throw const BusinessFailure('اختر صورة JPEG أو PNG أو WebP.');
    try {
      final result = _data(await dio.post<dynamic>('products/images', data: FormData.fromMap({'image': MultipartFile.fromBytes(bytes, filename: 'product-image', contentType: DioMediaType.parse(mime))}), options: Options(contentType: 'multipart/form-data', headers: {'Authorization': 'Bearer $token', 'X-Wasla-Context': context.id})));
      return result['url'] as String;
    } on DioException catch (e) { throw _failure(e); }
  }
  @override
  Future<void> logout() async {
    final refresh = _tokens?['refreshToken'];
    await _clear();
    if (refresh is String) {
      try { await dio.post<dynamic>('auth/logout', data: {'refreshToken': refresh}); }
      on DioException { /* Local logout still succeeds when the device is offline. */ }
    }
  }
}

import 'dart:async';
import 'dart:convert';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:wassalk_app/business/models.dart';
import 'package:wassalk_app/business/repository.dart';

const context = WorkContext(id: 'merchant:one', name: 'متجر', role: 'MERCHANT_OWNER', kind: 'merchant', permissions: []);
const storageKey = 'wasla_business_credentials_v1';
void main() {
 TestWidgetsFlutterBinding.ensureInitialized();
 setUp(() => FlutterSecureStorage.setMockInitialValues({storageKey: jsonEncode({'accessToken': 'old-access', 'refreshToken': 'old-refresh'})}));
 test('a failed business write is sent once without automatic refresh or retry', () async {
   var writes = 0, refreshes = 0;
   final dio = Dio(BaseOptions(baseUrl: 'https://business.example.test/'));
   dio.interceptors.add(InterceptorsWrapper(onRequest: (options, handler) {
     if (options.path == 'sales') {
       writes++;
       expect(options.headers['X-Wasla-Context'], context.id);
       handler.reject(DioException(requestOptions: options, type: DioExceptionType.connectionTimeout)); return;
     }
     if (options.path == 'auth/refresh') refreshes++;
     handler.resolve(Response(requestOptions: options, statusCode: 200, data: {'data': {'user': {'name': 'Employee'}, 'contexts': <dynamic>[]}}));
   }));
   final api = BusinessApi(client: dio); await api.restore();
   await expectLater(api.post('sales', context, {'requestKey': 'a' * 32}), throwsA(isA<BusinessFailure>()));
   expect(writes, 1); expect(refreshes, 0);
 });
 test('parallel expired GET requests share one token rotation', () async {
   final dio = Dio(BaseOptions(baseUrl: 'https://business.example.test/'));
   final gate = Completer<void>(); var expired = false, refreshes = 0;
   dio.interceptors.add(InterceptorsWrapper(onRequest: (options, handler) async {
     if (options.path == 'auth/refresh') {
       refreshes++; await gate.future;
       handler.resolve(Response(requestOptions: options, statusCode: 200, data: {'data': {'accessToken': 'new-access', 'refreshToken': 'new-refresh'}})); return;
     }
     if (expired && options.headers['Authorization'] == 'Bearer old-access') {
       handler.reject(DioException(requestOptions: options, type: DioExceptionType.badResponse, response: Response(requestOptions: options, statusCode: 401, data: {'message': 'expired'}))); return;
     }
     handler.resolve(Response(requestOptions: options, statusCode: 200, data: {'data': options.path == 'me' ? {'user': {'name': 'Employee'}, 'contexts': <dynamic>[]} : {'cards': <dynamic>[]}}));
   }));
   final api = BusinessApi(client: dio); await api.restore(); expired = true;
   final first = api.get('overview', context), second = api.get('overview', context);
   await Future<void>.delayed(const Duration(milliseconds: 20)); expect(refreshes, 1); gate.complete(); await Future.wait([first, second]);
   final stored = jsonDecode((await const FlutterSecureStorage().read(key: storageKey))!) as Map;
   expect(stored['accessToken'], 'new-access'); expect(stored['refreshToken'], 'new-refresh');
 });
 test('late refresh completion cannot restore credentials after logout', () async {
   final dio = Dio(BaseOptions(baseUrl: 'https://business.example.test/')), gate = Completer<void>(), started = Completer<void>(); var expired = false;
   dio.interceptors.add(InterceptorsWrapper(onRequest: (options, handler) async {
     if (options.path == 'auth/logout') {
       handler.resolve(Response(requestOptions: options, statusCode: 200, data: {'data': {'loggedOut': true}})); return;
     }
     if (options.path == 'auth/refresh') {
       started.complete(); await gate.future;
       handler.resolve(Response(requestOptions: options, statusCode: 200, data: {'data': {'accessToken': 'late-access', 'refreshToken': 'late-refresh'}})); return;
     }
     if (expired) {
       handler.reject(DioException(requestOptions: options, type: DioExceptionType.badResponse, response: Response(requestOptions: options, statusCode: 401, data: {'message': 'expired'}))); return;
     }
     handler.resolve(Response(requestOptions: options, statusCode: 200, data: {'data': {'user': {'name': 'Employee'}, 'contexts': <dynamic>[]}}));
   }));
   final api = BusinessApi(client: dio); await api.restore(); expired = true;
   final pending = api.get('overview', context), result = expectLater(pending, throwsA(isA<BusinessFailure>()));
   await started.future; await api.logout(); gate.complete(); await result;
   expect(await const FlutterSecureStorage().read(key: storageKey), isNull);
 });
}

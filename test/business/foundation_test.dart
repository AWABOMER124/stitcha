import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:wassalk_app/business/app.dart';
import 'package:wassalk_app/business/controller.dart';
import 'package:wassalk_app/business/models.dart';
import 'package:wassalk_app/business/repository.dart';

const owner = WorkContext(id: 'merchant:one', name: 'متجر التجربة', role: 'MERCHANT_OWNER', kind: 'merchant', permissions: []);
const staff = WorkContext(id: 'merchant:two', name: 'الفرع الثاني', role: 'CASHIER', kind: 'merchant', permissions: []);
const platform = WorkContext(id: 'platform', name: 'إدارة وصلة', role: 'PLATFORM_SUPPORT', kind: 'platform', permissions: ['platform:dashboard', 'platform:merchants:read']);
class FakeRepository implements BusinessRepository {
  @override
  Future<void> recoverPassword(String email) async {}
  @override
  Future<String> uploadImage(Uint8List bytes, WorkContext context) async => '/uploads/test.webp';
  @override
  Future<Uint8List> download(String path, WorkContext context) async => Uint8List.fromList('%PDF-test-only'.codeUnits);
  @override
  Future<Map<String, dynamic>> post(String path, WorkContext context, Map<String, dynamic> body) async => {};
  BusinessProfile? restored;
  Completer<Map<String, dynamic>>? pending;
  final calls = <String>[];
  @override
  Future<BusinessProfile?> restore() async => restored;
  @override
  Future<BusinessProfile> login(String identifier, String password) async {
    if (password != 'correct') throw const BusinessFailure('بيانات الدخول غير صحيحة.', 401);
    return const BusinessProfile('موظف التجربة', [owner, staff, platform]);
  }
  @override
  Future<void> logout() async { restored = null; }
  @override
  Future<Map<String, dynamic>> get(String path, WorkContext context, {Map<String, dynamic>? query}) async {
    calls.add('${context.id}:$path');
    if (pending != null) return pending!.future;
    if (path == 'overview') return {'cards': [{'label': 'الطلبات', 'value': 3}]};
    if (path == 'orders') return {'items': [{'id': 'one', 'orderNumber': '12260293423119443488', 'customerName': 'عميل التجربة', 'status': 'NEW', 'total': '150.00', 'currency': 'SAR'}], 'hasMore': false};
    if (path == 'orders/one') return {'orderNumber': '12260293423119443488', 'customerPhone': '+966500000001', 'status': 'NEW', 'total': '150.00', 'currency': 'SAR', 'items': [], 'notes': 'تجربة'};
    return {'items': [], 'hasMore': false};
  }
}
void main() {
 testWidgets('account exposes the approved support and privacy/deletion links', (tester) async {
   final calls = <String>[];
   const channel = MethodChannel('shop.wassla.business/share');
   TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, (call) async {
     expect(call.method, 'openLink'); calls.add((call.arguments as Map)['url'] as String); return null;
   });
   addTearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, null));
   final c = BusinessController(FakeRepository()); await c.login('employee', 'correct'); c.choose(staff);
   await tester.pumpWidget(WaslaBusinessApp(controller: c)); await tester.pumpAndSettle();
   await tester.tap(find.text('حسابي')); await tester.pumpAndSettle();
   for (final label in ['خدمة العملاء عبر واتساب', 'سياسة الخصوصية', 'طلب حذف الحساب والبيانات']) {
     await tester.ensureVisible(find.text(label)); await tester.tap(find.text(label)); await tester.pumpAndSettle();
   }
   expect(calls, ['https://wa.me/249915970000', 'https://wassla-sd.shop/privacy', 'https://wassla-sd.shop/account-deletion']);
   await tester.pumpWidget(const SizedBox()); c.dispose();
 });
 test('platform roles never gain merchant-owner permission bypass', () {
   expect(owner.can('orders:read'), true); expect(staff.can('orders:read'), false);
   expect(platform.can('orders:read'), false); expect(platform.can('platform:merchants:read'), true);
 });
 test('login validates membership selection and logout clears all context', () async {
   final c = BusinessController(FakeRepository()); await c.restore(); expect(c.stage, BusinessStage.login);
   await c.login('employee', 'wrong'); expect(c.error, isNotNull); expect(c.profile, isNull);
   await c.login('employee', 'correct'); expect(c.stage, BusinessStage.chooseContext);
   expect(() => c.choose(const WorkContext(id: 'merchant:foreign', name: 'Foreign', role: 'MERCHANT_OWNER', kind: 'merchant', permissions: [])), throwsStateError);
   c.choose(owner); await c.logout(); expect(c.context, isNull); expect(c.profile, isNull); expect(c.stage, BusinessStage.login);
 });
 test('a delayed response from the previous store is not applied after switching', () async {
   final repo = FakeRepository(), c = BusinessController(FakeRepository());
   final controller = BusinessController(repo); await controller.login('employee', 'correct'); controller.choose(owner);
   repo.pending = Completer<Map<String, dynamic>>(); final response = controller.read('orders');
   final expectation = expectLater(response, throwsA(isA<BusinessFailure>())); controller.choose(staff); repo.pending!.complete({'items': []}); await expectation;
   c.dispose(); controller.dispose();
 });
 testWidgets('login works with RTL and large text on a small phone', (tester) async {
   tester.view.physicalSize = const Size(360, 740); tester.view.devicePixelRatio = 1;
   tester.platformDispatcher.textScaleFactorTestValue = 1.5;
   addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
   addTearDown(tester.view.resetPhysicalSize); addTearDown(tester.view.resetDevicePixelRatio);
   final c = BusinessController(FakeRepository()); await c.restore();
   await tester.pumpWidget(WaslaBusinessApp(controller: c));
   await tester.enterText(find.byType(TextFormField).at(0), 'employee'); await tester.enterText(find.byType(TextFormField).at(1), 'correct');
   await tester.ensureVisible(find.widgetWithText(FilledButton, 'تسجيل الدخول')); await tester.tap(find.widgetWithText(FilledButton, 'تسجيل الدخول')); await tester.pumpAndSettle();
   expect(find.text('اختر جهة العمل'), findsOneWidget); expect(tester.takeException(), isNull);
 });
 testWidgets('staff without orders permission has no orders tab', (tester) async {
   final repo = FakeRepository(), c = BusinessController(FakeRepository()); final controller = BusinessController(repo);
   await controller.login('employee', 'correct'); controller.choose(staff); await tester.pumpWidget(WaslaBusinessApp(controller: controller)); await tester.pumpAndSettle();
   expect(find.byType(NavigationDestination), findsNWidgets(2)); expect(find.text('حسابي'), findsOneWidget); expect(repo.calls.any((v) => v.endsWith(':orders')), false); expect(tester.takeException(), isNull); c.dispose();
 });
 testWidgets('owner opens a full 20-digit order reference and logout removes the detail route', (tester) async {
   final c = BusinessController(FakeRepository()); await c.login('employee', 'correct'); c.choose(owner);
   await tester.pumpWidget(WaslaBusinessApp(controller: c)); await tester.pumpAndSettle();
   await tester.tap(find.text('الطلبات').last); await tester.pumpAndSettle();
   await tester.tap(find.text('#12260293423119443488')); await tester.pumpAndSettle(); expect(find.text('تفاصيل الطلب'), findsOneWidget);
   expect(tester.widget<SelectableText>(find.widgetWithText(SelectableText, '+966500000001')).textDirection, TextDirection.ltr);
   expect(tester.widget<SelectableText>(find.widgetWithText(SelectableText, '#12260293423119443488')).textDirection, TextDirection.ltr);
   await c.logout(); await tester.pumpAndSettle(); expect(find.text('تفاصيل الطلب'), findsNothing); expect(find.widgetWithText(FilledButton, 'تسجيل الدخول'), findsOneWidget); expect(tester.takeException(), isNull);
 });
 testWidgets('platform staff see merchants rather than merchant orders', (tester) async {
   final c = BusinessController(FakeRepository()); await c.login('employee', 'correct'); c.choose(platform);
   await tester.pumpWidget(WaslaBusinessApp(controller: c)); await tester.pumpAndSettle(); expect(find.text('التجار'), findsOneWidget); expect(find.descendant(of: find.byType(NavigationBar), matching: find.text('الطلبات')), findsNothing); expect(tester.takeException(), isNull);
 });
}

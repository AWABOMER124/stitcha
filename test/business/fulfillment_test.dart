import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:wassalk_app/business/controller.dart';
import 'package:wassalk_app/business/fulfillment.dart';
import 'package:wassalk_app/business/models.dart';
import 'foundation_test.dart' show FakeRepository, owner;

class FulfillmentRepository extends FakeRepository {
 String status = 'NEW';
 bool shipment = false;
 final writes = <Map<String, dynamic>>[];
 @override
 Future<Map<String, dynamic>> get(String path, WorkContext context, {Map<String, dynamic>? query}) async => {
  'status': status, 'paymentMethod': 'CASH', 'paymentStatus': 'PENDING', 'actions': shipment ? [] : [status == 'NEW' ? 'ACCEPTED' : 'PREPARING'],
  'canChooseCarrier': false, 'history': [],
  'shipment': shipment ? {'carrier': 'شركة اختبار', 'status': 'ASSIGNED', 'trackingCode': '20000000000000000001', 'canPrint': true, 'events': []} : null,
 };
 @override
 Future<Map<String, dynamic>> post(String path, WorkContext context, Map<String, dynamic> body) async {
  writes.add(body); status = body['status'] as String; return {'updated': true};
 }
}
void main() {
 testWidgets('order action needs confirmation and sends the displayed expected status', (tester) async {
  final repository = FulfillmentRepository(), controller = BusinessController(FulfillmentRepository());
  final c = BusinessController(repository); await c.login('employee', 'correct'); c.choose(owner);
  await tester.pumpWidget(MaterialApp(locale: const Locale('ar'), supportedLocales: const [Locale('ar'), Locale('en')], localizationsDelegates: GlobalMaterialLocalizations.delegates, home: Scaffold(body: SingleChildScrollView(child: OrderFulfillment(controller: c, id: 'order-one')))));
  await tester.pumpAndSettle(); await tester.tap(find.text('قبول الطلب')); await tester.pumpAndSettle();
  expect(repository.writes, isEmpty); await tester.tap(find.text('تأكيد')); await tester.pumpAndSettle();
  expect(repository.writes.single, {'expectedStatus': 'NEW', 'status': 'ACCEPTED'}); expect(find.text('بدء التجهيز'), findsOneWidget);
  await tester.pumpWidget(const SizedBox()); c.dispose(); controller.dispose();
 });
 testWidgets('carrier waybill reaches the native printer as unchanged PDF bytes', (tester) async {
  final repository = FulfillmentRepository()..shipment = true, c = BusinessController(FulfillmentRepository());
  final controller = BusinessController(repository); await controller.login('employee', 'correct'); controller.choose(owner);
  Uint8List? received;
  const channel = MethodChannel('shop.wassla.business/printing');
  TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, (call) async {
   expect(call.method, 'printPdf'); received = (call.arguments as Map)['bytes'] as Uint8List; return null;
  });
  addTearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, null));
  await tester.pumpWidget(MaterialApp(locale: const Locale('ar'), supportedLocales: const [Locale('ar'), Locale('en')], localizationsDelegates: GlobalMaterialLocalizations.delegates, home: Scaffold(body: SingleChildScrollView(child: OrderFulfillment(controller: controller, id: 'order-one')))));
  await tester.pumpAndSettle(); expect(find.text('قبول الطلب'), findsNothing);
  await tester.tap(find.text('طباعة بوليصة الشركة')); await tester.pumpAndSettle();
  expect(received, Uint8List.fromList('%PDF-test-only'.codeUnits)); expect(tester.takeException(), isNull);
  await tester.pumpWidget(const SizedBox()); c.dispose(); controller.dispose();
 });
}

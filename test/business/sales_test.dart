import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:wassalk_app/business/controller.dart';
import 'package:wassalk_app/business/models.dart';
import 'package:wassalk_app/business/sales.dart';
import 'foundation_test.dart' show FakeRepository, owner;

class SalesRepository extends FakeRepository {
  final writes = <Map<String, dynamic>>[];
  bool fail = true;
  @override
  Future<Map<String, dynamic>> get(String path, WorkContext context, {Map<String, dynamic>? query}) async {
    if (path == 'sales/options') return {'currency': 'SAR', 'discountLimit': 10, 'expiryHours': 48, 'deliveryFee': 20, 'allowCod': true, 'allowPickup': true, 'gatewayReady': false};
    if (path == 'sales/products') return {'items': [{'id': 'product-one', 'name': 'منتج التجربة', 'price': 100}], 'hasMore': false};
    return super.get(path, context, query: query);
  }
  @override
  Future<Map<String, dynamic>> post(String path, WorkContext context, Map<String, dynamic> body) async {
    writes.add(body);
    if (fail) throw const BusinessFailure('انقطع الاتصال');
    return {'id': 'quote-one'};
  }
}
Future<void> tapScrolled(WidgetTester tester, String label) async {
  final target = find.widgetWithText(FilledButton, label);
  await tester.scrollUntilVisible(target, 200, scrollable: find.byType(Scrollable).first);
  await tester.pumpAndSettle();
  await tester.ensureVisible(target); await tester.pumpAndSettle();
  await tester.tap(target); await tester.pumpAndSettle();
}
void main() {
 testWidgets('offscreen customer fields are still validated at save', (tester) async {
   tester.view.physicalSize = const Size(360, 740); tester.view.devicePixelRatio = 1;
   addTearDown(tester.view.resetPhysicalSize); addTearDown(tester.view.resetDevicePixelRatio);
   final repo = SalesRepository(), controller = BusinessController(SalesRepository());
   final c = BusinessController(repo); await c.login('employee', 'correct'); c.choose(owner);
   await tester.pumpWidget(MaterialApp(locale: const Locale('ar'), supportedLocales: const [Locale('ar'), Locale('en')], localizationsDelegates: GlobalMaterialLocalizations.delegates, home: BusinessSaleEditor(controller: c))); await tester.pumpAndSettle();
   await tapScrolled(tester, 'حفظ العرض ومراجعة الرابط');
   expect(repo.writes, isEmpty); expect(find.text('أدخل اسم العميل من 2 إلى 120 حرفًا.'), findsOneWidget);
   expect(tester.takeException(), isNull); c.dispose(); controller.dispose();
 });
 testWidgets('small phone validates customer and keeps the same create request after connection loss', (tester) async {
   tester.view.physicalSize = const Size(360, 740); tester.view.devicePixelRatio = 1;
   addTearDown(tester.view.resetPhysicalSize); addTearDown(tester.view.resetDevicePixelRatio);
   final repo = SalesRepository(), c = BusinessController(SalesRepository());
   final controller = BusinessController(repo); await controller.login('employee', 'correct'); controller.choose(owner);
   await tester.pumpWidget(MaterialApp(locale: const Locale('ar'), supportedLocales: const [Locale('ar'), Locale('en')], localizationsDelegates: GlobalMaterialLocalizations.delegates, home: Directionality(textDirection: TextDirection.rtl, child: BusinessSaleEditor(controller: controller))));
   await tester.pumpAndSettle();
   await tester.enterText(find.widgetWithText(TextFormField, 'اسم العميل'), 'عميل التجربة');
   await tester.enterText(find.widgetWithText(TextFormField, 'جوال العميل مع رمز الدولة'), '+966500000001');
   await tester.ensureVisible(find.text('إضافة منتج')); await tester.tap(find.text('إضافة منتج')); await tester.pumpAndSettle();
   await tester.tap(find.text('منتج التجربة')); await tester.pumpAndSettle();
   await tester.enterText(find.widgetWithText(TextFormField, 'سعر الوحدة المتفق عليه (SAR)'), '90');
   await tapScrolled(tester, 'حفظ العرض ومراجعة الرابط');
   expect(repo.writes, hasLength(1)); expect((repo.writes.first['quote'] as Map)['items'], [{'productId': 'product-one', 'quantity': 1, 'unitPrice': 90.0}]);
   await tapScrolled(tester, 'إعادة التحقق من نفس الطلب');
   expect(repo.writes, hasLength(2)); expect(identical(repo.writes[0], repo.writes[1]), true);
   expect(tester.takeException(), isNull); c.dispose(); controller.dispose();
 });
}

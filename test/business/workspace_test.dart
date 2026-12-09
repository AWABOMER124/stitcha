import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:wassalk_app/business/app.dart';
import 'package:wassalk_app/business/controller.dart';
import 'package:wassalk_app/business/models.dart';
import 'package:wassalk_app/business/preferences.dart';
import 'package:wassalk_app/business/workspace.dart';
import 'foundation_test.dart' show FakeRepository, owner;

class WorkspaceRepository extends FakeRepository {
  final writes = <Map<String,dynamic>>[];
  String? recovery;
  @override
  Future<void> recoverPassword(String email) async { recovery = email; }
  @override
  Future<Map<String,dynamic>> get(String path, WorkContext context, {Map<String,dynamic>? query}) async {
    if (path == 'categories') return {'items':[{'id':'category-one','name':'Synthetic category'}], 'hasMore':false};
    return super.get(path, context, query: query);
  }
  @override
  Future<Map<String,dynamic>> post(String path, WorkContext context, Map<String,dynamic> body) async { writes.add({'path':path, ...body}); return {'id':'created'}; }
}
void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));
  testWidgets('appearance sheet fits a small phone and has an explicit close action', (tester) async {
    tester.view.physicalSize=const Size(360,740); tester.view.devicePixelRatio=1;
    addTearDown(tester.view.resetPhysicalSize); addTearDown(tester.view.resetDevicePixelRatio);
    final c=BusinessController(WorkspaceRepository()); await c.login('employee','correct'); c.choose(owner);
    await tester.pumpWidget(WaslaBusinessApp(controller:c)); await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('المظهر واللغة')); await tester.pumpAndSettle();
    expect(tester.getSize(find.byType(BottomSheet)).height,lessThan(400));
    await tester.tap(find.byTooltip('إغلاق')); await tester.pumpAndSettle();
    expect(find.byType(BottomSheet),findsNothing); expect(c.context,owner); expect(tester.takeException(),isNull);
    await tester.pumpWidget(const SizedBox()); c.dispose();
  });
  testWidgets('language and dark appearance persist and switch RTL/LTR without logout', (tester) async {
    final c = BusinessController(WorkspaceRepository()); await c.login('employee','correct'); c.choose(owner);
    await tester.pumpWidget(WaslaBusinessApp(controller:c)); await tester.pumpAndSettle();
    await tester.tap(find.text('حسابي')); await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('English')); await tester.tap(find.text('English')); await tester.pumpAndSettle();
    expect(find.text('Account'),findsOneWidget);
    expect(Directionality.of(tester.element(find.text('Account'))),TextDirection.ltr);
    await tester.tap(find.text('Dark')); await tester.pumpAndSettle();
    expect(Theme.of(tester.element(find.text('Account'))).brightness,Brightness.dark);
    expect(c.context,owner);
    final prefs = BusinessPreferences(); await prefs.load(); expect(prefs.locale.languageCode,'en'); expect(prefs.themeMode,ThemeMode.dark); prefs.dispose();
    expect(tester.takeException(),isNull); await tester.pumpWidget(const SizedBox()); c.dispose();
  });
  testWidgets('forgot password submits email and displays a generic recovery response', (tester) async {
    final r=WorkspaceRepository(), c=BusinessController(WorkspaceRepository());
    await tester.pumpWidget(MaterialApp(locale: const Locale('ar'), supportedLocales: const [Locale('ar'), Locale('en')], localizationsDelegates: GlobalMaterialLocalizations.delegates, home:BusinessPasswordReset(controller:BusinessController(r))));
    await tester.enterText(find.byType(TextFormField),'owner@example.test');
    await tester.tap(find.text('إرسال رابط الاستعادة')); await tester.pumpAndSettle();
    expect(r.recovery,'owner@example.test'); expect(find.text('إذا كان الحساب موجودًا، ستصلك تعليمات الاستعادة على البريد.'),findsOneWidget);
    expect(tester.takeException(),isNull); c.dispose();
  });
  testWidgets('native product editor submits numeric price and selected merchant category', (tester) async {
    tester.view.physicalSize=const Size(390,844);tester.view.devicePixelRatio=1;
    addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
    final r=WorkspaceRepository(),c=BusinessController(WorkspaceRepository());
    final controller=BusinessController(r);await controller.login('employee','correct');controller.choose(owner);
    await tester.pumpWidget(MaterialApp(locale: const Locale('ar'), supportedLocales: const [Locale('ar'), Locale('en')], localizationsDelegates: GlobalMaterialLocalizations.delegates, home:BusinessEditor(controller:controller,path:'products')));await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).at(0),'Native product');
    await tester.enterText(find.byType(TextFormField).at(2),'49.50');
    tester.testTextInput.hide(); await tester.pumpAndSettle(); await tester.scrollUntilVisible(find.byType(DropdownButtonFormField<String>), 200, scrollable: find.byType(Scrollable).first);await tester.tap(find.byType(DropdownButtonFormField<String>));await tester.pumpAndSettle();
    await tester.tap(find.text('Synthetic category').last);await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('حفظ'), 200, scrollable: find.byType(Scrollable).first);await tester.tap(find.text('حفظ'));await tester.pumpAndSettle();
    expect(r.writes.single['price'],49.5);expect(r.writes.single['categoryId'],'category-one');expect(r.writes.single['path'],'products');
    expect(tester.takeException(),isNull); c.dispose();controller.dispose();
  });
  for (final path in ['products', 'customers']) {
    testWidgets('editing $path explicitly clears an existing optional value', (tester) async {
      tester.view.physicalSize=const Size(390,844); tester.view.devicePixelRatio=1;
      addTearDown(tester.view.resetPhysicalSize); addTearDown(tester.view.resetDevicePixelRatio);
      final r=WorkspaceRepository(), controller=BusinessController(WorkspaceRepository());
      final c=BusinessController(r); await c.login('employee','correct'); c.choose(owner);
      final product=path=='products', field=product?'compareAtPrice':'email';
      final item=<String,dynamic>{'id':'existing','name':'Existing record', if(product) ...{'price':25,'compareAtPrice':40,'categoryId':'category-one','images':<String>[]} else ...{'phone':'0500000000','email':'old@example.test'}};
      await tester.pumpWidget(MaterialApp(locale:const Locale('ar'),supportedLocales:const [Locale('ar'),Locale('en')],localizationsDelegates:GlobalMaterialLocalizations.delegates,home:BusinessEditor(controller:c,path:path,item:item)));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField).at(product?3:2),'');
      tester.testTextInput.hide(); await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('حفظ'),200,scrollable:find.byType(Scrollable).first);
      await tester.tap(find.text('حفظ')); await tester.pumpAndSettle();
      expect(r.writes.single['path'],'$path/existing');
      expect(r.writes.single.containsKey(field),isTrue); expect(r.writes.single[field],isNull);
      expect(tester.takeException(),isNull);
      await tester.pumpWidget(const SizedBox()); c.dispose(); controller.dispose();
    });
  }
}

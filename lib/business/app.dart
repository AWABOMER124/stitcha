import 'dart:async';
import 'package:intl/intl.dart' show NumberFormat;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'controller.dart';
import 'models.dart';
import 'sales.dart';
import 'fulfillment.dart';
import 'preferences.dart';
import 'strings.dart';
import 'workspace.dart';

const businessGreen = Color(0xff08ad94);
String businessMoney(Object? value, Object? currency) => '${NumberFormat('#,##0.##', 'en').format(num.tryParse('$value') ?? 0)} $currency';
Future<void> openBusinessLink(BuildContext context, String url) async {
  try { await const MethodChannel('shop.wassla.business/share').invokeMethod<void>('openLink', {'url': url}); }
  on MissingPluginException {
    await Clipboard.setData(ClipboardData(text: url));
    if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: BText('تم نسخ الرابط')));
  } on PlatformException {
    if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: BText('تعذر فتح الرابط. حاول مجددًا.')));
  }
}
class WaslaBusinessApp extends StatefulWidget {
  final BusinessController controller;
  const WaslaBusinessApp({super.key, required this.controller});
  @override
  State<WaslaBusinessApp> createState() => _WaslaBusinessAppState();
}
class _WaslaBusinessAppState extends State<WaslaBusinessApp> {
  final preferences = BusinessPreferences();
  BusinessController get controller => widget.controller;
  @override
  void initState() { super.initState(); preferences.load().catchError((Object _) {}); }
  @override
  void dispose() { preferences.dispose(); super.dispose(); }
  ThemeData theme(Brightness brightness) {
    final dark = brightness == Brightness.dark;
    final scheme = ColorScheme.fromSeed(seedColor: businessGreen, brightness: brightness);
    return ThemeData(useMaterial3: true, colorScheme: scheme, brightness: brightness, fontFamily: 'WaslaSans',
      scaffoldBackgroundColor: dark ? const Color(0xff101b22) : const Color(0xfff4f7fa),
      appBarTheme: AppBarTheme(backgroundColor: dark ? const Color(0xff101b22) : const Color(0xfff4f7fa), elevation: 0, scrolledUnderElevation: 0),
      cardTheme: CardThemeData(color: dark ? const Color(0xff192832) : Colors.white, elevation: 0, margin: const EdgeInsets.symmetric(vertical: 6), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20), side: BorderSide(color: scheme.outlineVariant.withValues(alpha: .4)))),
      inputDecorationTheme: InputDecorationTheme(border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)), filled: true, fillColor: dark ? const Color(0xff192832) : Colors.white),
      filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)))));
  }
  @override
  Widget build(BuildContext context) => BusinessPreferencesScope(preferences: preferences, child: ListenableBuilder(listenable: Listenable.merge([controller, preferences]), builder: (context, _) => MaterialApp(
    key: ValueKey('${controller.stage}:${controller.context?.id}'),
    title: 'وصلة للأعمال', debugShowCheckedModeBanner: false,
    locale: preferences.locale, supportedLocales: const [Locale('ar'), Locale('en')],
    localizationsDelegates: GlobalMaterialLocalizations.delegates,
    theme: theme(Brightness.light), darkTheme: theme(Brightness.dark), themeMode: preferences.themeMode,
    home: ListenableBuilder(listenable: controller, builder: (context, _) {
      switch (controller.stage) {
        case BusinessStage.restoring: return const Scaffold(body: Center(child: CircularProgressIndicator()));
        case BusinessStage.restoreFailed: return Scaffold(body: SafeArea(child: Padding(padding: const EdgeInsets.all(24), child: ErrorPanel(message: controller.error!, retry: controller.restore))));
        case BusinessStage.login: return BusinessLogin(controller: controller);
        case BusinessStage.chooseContext: return ContextPicker(controller: controller);
        case BusinessStage.ready: return BusinessShell(key: ValueKey(controller.context!.id), controller: controller);
      }
    }))));
}
class ErrorPanel extends StatelessWidget {
  final String message;
  final VoidCallback retry;
  const ErrorPanel({super.key, required this.message, required this.retry});
  @override
  Widget build(BuildContext context) => Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
    Icon(message.contains('باقة') ? Icons.workspace_premium_outlined : Icons.info_outline_rounded, size: 40), const SizedBox(height: 12),
    BText(message, textAlign: TextAlign.center), const SizedBox(height: 16),
    if (message.contains('باقة')) Padding(padding: const EdgeInsets.only(bottom: 12), child: FilledButton(onPressed: () => openBusinessLink(context, 'https://wassla-sd.shop/dashboard/subscription'), child: const BText('راجع باقتك'))),
    OutlinedButton.icon(onPressed: retry, icon: const Icon(Icons.refresh), label: const BText('إعادة المحاولة'))]));
}
class BusinessLogin extends StatefulWidget {
  final BusinessController controller;
  const BusinessLogin({super.key, required this.controller});
  @override
  State<BusinessLogin> createState() => _BusinessLoginState();
}
class _BusinessLoginState extends State<BusinessLogin> {
  final form = GlobalKey<FormState>(), identifier = TextEditingController(), password = TextEditingController();
  bool hidden = true;
  @override
  void dispose() { identifier.dispose(); password.dispose(); super.dispose(); }
  void submit() { if (form.currentState!.validate()) widget.controller.login(identifier.text, password.text); }
  @override
  Widget build(BuildContext context) => Scaffold(body: SafeArea(child: Center(child: SingleChildScrollView(padding: const EdgeInsets.all(24), child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 460), child: Form(key: form, child: AutofillGroup(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    const Icon(Icons.storefront_rounded, size: 64, color: businessGreen), const SizedBox(height: 20),
    BText('وصلة للأعمال', textAlign: TextAlign.center, style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.bold)),
    const SizedBox(height: 8), const BText('أدر متجرك وتابع عملك من مكان واحد', textAlign: TextAlign.center), const SizedBox(height: 32),
    TextFormField(controller: identifier, enabled: !widget.controller.busy, autocorrect: false, textDirection: TextDirection.ltr, autofillHints: const [AutofillHints.username], textInputAction: TextInputAction.next,
      decoration: InputDecoration(labelText: bt(context, 'البريد الإلكتروني أو رقم الجوال')), validator: (s) => s == null || s.trim().isEmpty ? bt(context, 'أدخل بيانات حسابك') : null), const SizedBox(height: 16),
    TextFormField(controller: password, enabled: !widget.controller.busy, autocorrect: false, enableSuggestions: false, obscureText: hidden, textDirection: TextDirection.ltr, autofillHints: const [AutofillHints.password], textInputAction: TextInputAction.done, onFieldSubmitted: (_) => submit(),
      decoration: InputDecoration(labelText: bt(context, 'كلمة المرور'), suffixIcon: IconButton(tooltip: bt(context, hidden ? 'إظهار كلمة المرور' : 'إخفاء كلمة المرور'), onPressed: () => setState(() => hidden = !hidden), icon: Icon(hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined))),
      validator: (s) => s == null || s.isEmpty ? bt(context, 'أدخل كلمة المرور') : null), const SizedBox(height: 16),
    if (widget.controller.error != null) Semantics(liveRegion: true, child: Padding(padding: const EdgeInsets.only(bottom: 16), child: BText(widget.controller.error!, style: TextStyle(color: Theme.of(context).colorScheme.error)))),
    FilledButton(onPressed: widget.controller.busy ? null : submit, child: BText(widget.controller.busy ? 'جارٍ تسجيل الدخول…' : 'تسجيل الدخول')),
    TextButton(onPressed: widget.controller.busy ? null : () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BusinessPasswordReset(controller: widget.controller))), child: const BText('نسيت كلمة المرور؟')),
    const BusinessAppearance(compact: true),
    TextButton(onPressed: () => openBusinessLink(context, 'https://wassla-sd.shop/privacy'), child: const BText('سياسة الخصوصية')),
  ]))))))));
}
class ContextPicker extends StatelessWidget {
  final BusinessController controller;
  const ContextPicker({super.key, required this.controller});
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const BText('اختر جهة العمل'), actions: [IconButton(tooltip: bt(context, 'تسجيل الخروج'), onPressed: controller.logout, icon: const Icon(Icons.logout))]),
    body: ListView(padding: const EdgeInsets.all(20), children: [
      Text('${bt(context, 'مرحبًا')} ${controller.profile!.name}', style: Theme.of(context).textTheme.titleLarge), const SizedBox(height: 8), const BText('اختر المتجر أو إدارة وصلة للمتابعة.'), const SizedBox(height: 20),
      for (final c in controller.profile!.contexts) Card(child: ListTile(contentPadding: const EdgeInsets.all(16), minVerticalPadding: 16,
        leading: Icon(c.platform ? Icons.admin_panel_settings_outlined : Icons.storefront), title: Text(c.name), subtitle: BText(c.platform ? 'فريق وصلة' : c.role == 'MERCHANT_OWNER' ? 'صاحب المتجر' : 'فريق المتجر'),
        trailing: const Icon(Icons.chevron_left), onTap: () => controller.choose(c))),
    ]));
}
class BusinessShell extends StatefulWidget {
  final BusinessController controller;
  const BusinessShell({super.key, required this.controller});
  @override
  State<BusinessShell> createState() => _BusinessShellState();
}
class _BusinessShellState extends State<BusinessShell> {
  int index = 0;
  void workspace(String path, String title) => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BusinessWorkspace(controller: widget.controller, path: path, title: title)));
  void sales() => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => Scaffold(appBar: AppBar(title: const BText('المبيعات')), body: BusinessSales(controller: widget.controller))));
  @override
  Widget build(BuildContext context) {
    final c = widget.controller.context!, listAllowed = c.can(c.platform ? 'platform:merchants:read' : 'orders:read');
    final pages = <Widget>[BusinessOverview(controller: widget.controller, onOrders: () => setState(() => index = 1), onWorkspace: workspace, onSales: sales),
      if (listAllowed) BusinessList(controller: widget.controller, merchants: c.platform),
      if (!c.platform && c.can('products:read')) BusinessWorkspace(controller: widget.controller, path: 'products', title: 'المنتجات', embedded: true),
      BusinessAccount(controller: widget.controller)];
    final destinations = <NavigationDestination>[
      NavigationDestination(icon: const Icon(Icons.grid_view_outlined), label: bt(context, 'الرئيسية')),
      if (listAllowed) NavigationDestination(icon: Icon(c.platform ? Icons.storefront_outlined : Icons.receipt_long_outlined), label: bt(context, c.platform ? 'التجار' : 'الطلبات')),
      if (!c.platform && c.can('products:read')) NavigationDestination(icon: const Icon(Icons.inventory_2_outlined), label: bt(context, 'المنتجات')),
      NavigationDestination(icon: const Icon(Icons.person_outline), label: bt(context, 'حسابي'))];
    return Scaffold(appBar: AppBar(title: Text(c.name), centerTitle: false, actions: [IconButton(tooltip: bt(context, 'المظهر واللغة'), icon: const Icon(Icons.tune_rounded), onPressed: () => showModalBottomSheet<void>(context: context, isScrollControlled: true, builder: (_) => const SafeArea(child: Padding(padding: EdgeInsets.all(24), child: BusinessAppearance(sheet: true)))))]),
      drawer: Drawer(child: SafeArea(child: ListView(padding: const EdgeInsets.all(16), children: [
        Container(padding: const EdgeInsets.all(20), decoration: BoxDecoration(color: businessGreen.withValues(alpha: .12), borderRadius: BorderRadius.circular(20)), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [const Icon(Icons.storefront_rounded, size: 38, color: businessGreen), const SizedBox(height: 12), Text(c.name, style: Theme.of(context).textTheme.titleLarge), const SizedBox(height: 4), const BText('إدارة متجرك')])),
        const SizedBox(height: 16),
        ListTile(leading: const Icon(Icons.dashboard_outlined), title: const BText('الرئيسية'), onTap: () { Navigator.pop(context); setState(() => index = 0); }),
        if (listAllowed) ListTile(leading: const Icon(Icons.receipt_long_outlined), title: BText(c.platform ? 'التجار' : 'الطلبات'), onTap: () { Navigator.pop(context); setState(() => index = 1); }),
        if (!c.platform) ...[
          for (final entry in const [
            ('products','المنتجات','products:read',Icons.inventory_2_outlined), ('categories','التصنيفات','categories:read',Icons.category_outlined),
            ('inventory','المخزون','inventory:read',Icons.warehouse_outlined), ('customers','العملاء','customers:read',Icons.people_outline),
            ('finance','المالية','reports:view',Icons.account_balance_wallet_outlined), ('storefront','تخصيص المتجر','settings:read',Icons.palette_outlined), ('settings','إعدادات المتجر','settings:read',Icons.settings_outlined),
          ]) if (c.can(entry.$3)) ListTile(leading: Icon(entry.$4), title: BText(entry.$2), onTap: () { Navigator.pop(context); workspace(entry.$1, entry.$2); }),
          if (c.can('orders:read')) ListTile(leading: const Icon(Icons.sell_outlined), title: const BText('المبيعات'), onTap: () { Navigator.pop(context); sales(); }),
          const Divider(), const Padding(padding: EdgeInsets.all(12), child: BText('الأدوات المتقدمة', style: TextStyle(fontWeight: FontWeight.bold))),
          if (c.can('settings:update')) ...[for (final entry in const [('delivery/partners','الشحن والتوصيل',Icons.local_shipping_outlined),('staff','فريق العمل',Icons.badge_outlined),('affiliates','التسويق',Icons.campaign_outlined),('subscription','راجع باقتك',Icons.workspace_premium_outlined)]) ListTile(leading: Icon(entry.$3), title: BText(entry.$2), trailing: const Icon(Icons.open_in_new, size: 16), onTap: () { Navigator.pop(context); showDialog<void>(context: context, builder: (dialog) => AlertDialog(title: BText(entry.$2), content: const BText('تُفتح هذه الأدوات في موقع وصلة الآمن، وقد تحتاج تسجيل الدخول.'), actions: [TextButton(onPressed: () => Navigator.pop(dialog), child: const BText('إلغاء')), FilledButton(onPressed: () { Navigator.pop(dialog); openBusinessLink(context, 'https://wassla-sd.shop/dashboard/${entry.$1}'); }, child: const BText('فتح الأدوات المتقدمة'))])); })],
        ],
        const Divider(), ListTile(leading: const Icon(Icons.support_agent), title: const BText('الدعم والمساعدة'), onTap: () => openBusinessLink(context, 'https://wa.me/249915970000')),
        ListTile(leading: const Icon(Icons.swap_horiz), title: const BText('تغيير جهة العمل'), onTap: widget.controller.switchContext),
        ListTile(leading: const Icon(Icons.logout), title: const BText('تسجيل الخروج'), onTap: widget.controller.logout),
      ]))),
      body: SafeArea(child: IndexedStack(index: index, children: pages)),
      bottomNavigationBar: NavigationBar(selectedIndex: index, destinations: destinations, onDestinationSelected: (i) => setState(() => index = i)));
  }
}
class BusinessOverview extends StatefulWidget {
  final BusinessController controller;
  final VoidCallback? onOrders, onSales;
  final void Function(String, String)? onWorkspace;
  const BusinessOverview({super.key, required this.controller, this.onOrders, this.onSales, this.onWorkspace});
  @override
  State<BusinessOverview> createState() => _BusinessOverviewState();
}
class _BusinessOverviewState extends State<BusinessOverview> {
  late Future<Map<String, dynamic>> data;
  @override
  void initState() { super.initState(); data = widget.controller.read('overview'); }
  Future<void> reload() async { setState(() { data = widget.controller.read('overview'); }); try { await data; } catch (_) { /* FutureBuilder displays the retry state. */ } }
  @override
  Widget build(BuildContext context) => FutureBuilder<Map<String, dynamic>>(future: data, builder: (context, snapshot) {
    if (snapshot.hasError) return ErrorPanel(message: snapshot.error.toString(), retry: reload);
    if (!snapshot.hasData) return const Center(child: CircularProgressIndicator());
    final cards = snapshot.data!['cards'] as List, c = widget.controller.context!;
    return RefreshIndicator(onRefresh: reload, child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.all(20), children: [
      Container(padding: const EdgeInsets.all(24), decoration: BoxDecoration(gradient: const LinearGradient(colors: [Color(0xff076a62), Color(0xff079e89)], begin: Alignment.topLeft, end: Alignment.bottomRight), borderRadius: BorderRadius.circular(26)), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Row(children: [Icon(Icons.auto_awesome_outlined, color: Colors.white70, size: 20), SizedBox(width: 8), BText('نظرة على متجرك', style: TextStyle(color: Colors.white70))]), const SizedBox(height: 16),
        Text('${bt(context, 'مرحبًا')} ${widget.controller.profile!.name}', style: const TextStyle(fontSize: 23, fontWeight: FontWeight.w700, color: Colors.white)),
        const SizedBox(height: 6), Text(c.name, style: const TextStyle(color: Colors.white, fontSize: 16)),
      ])), const SizedBox(height: 24),
      const BText('ملخص العمل', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700)), const SizedBox(height: 10),
      if (cards.isEmpty) const Card(child: Padding(padding: EdgeInsets.all(20), child: BText('لا توجد إحصاءات متاحة لصلاحيات حسابك.'))),
      LayoutBuilder(builder: (context, box) => Wrap(spacing: 12, runSpacing: 12, children: [for (final (i, card) in cards.indexed) SizedBox(width: (box.maxWidth - 12) / 2, child: Card(child: InkWell(borderRadius: BorderRadius.circular(20), onTap: widget.onOrders, child: Padding(padding: const EdgeInsets.all(18), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Icon([Icons.receipt_long_outlined, Icons.notifications_active_outlined, Icons.inventory_outlined][i % 3], color: businessGreen), const SizedBox(height: 16), BText('${card['value']}', style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.bold)), const SizedBox(height: 4), BText(card['label'] as String, maxLines: 2)])))))])),
      if (!c.platform) ...[
        const SizedBox(height: 24), const BText('إجراءات سريعة', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700)), const SizedBox(height: 12),
        Wrap(spacing: 10, runSpacing: 10, children: [
          if (c.can('products:create')) ActionChip(avatar: const Icon(Icons.add_box_outlined), label: const BText('منتج جديد'), onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BusinessEditor(controller: widget.controller, path: 'products')))),
          if (c.can('orders:read')) ActionChip(avatar: const Icon(Icons.sell_outlined), label: const BText('عرض بيع جديد'), onPressed: widget.onSales),
          if (c.can('settings:read')) ActionChip(avatar: const Icon(Icons.palette_outlined), label: const BText('تخصيص المتجر'), onPressed: () => widget.onWorkspace?.call('storefront', 'تخصيص المتجر')),
          if (c.can('reports:view')) ActionChip(avatar: const Icon(Icons.account_balance_wallet_outlined), label: const BText('المالية'), onPressed: () => widget.onWorkspace?.call('finance', 'المالية')),
        ]),
        const SizedBox(height: 24), Row(children: [const Expanded(child: BText('آخر الطلبات', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700))), TextButton(onPressed: widget.onOrders, child: const BText('عرض الكل'))]),
        for (final item in snapshot.data!['recentOrders'] as List? ?? []) Card(child: ListTile(leading: const Icon(Icons.receipt_long_outlined), title: BText('#${item['orderNumber']}', textDirection: TextDirection.ltr), subtitle: Text('${item['customerName']} · ${bt(context, orderStatusLabel(item['status'] as String))}'), trailing: BText('${item['total']} ${item['currency']}'), onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BusinessOrderDetail(controller: widget.controller, id: item['id'] as String))))),
      ],
    ]));
  });
}
class BusinessAccount extends StatelessWidget {
  final BusinessController controller;
  const BusinessAccount({super.key, required this.controller});
  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.all(20), children: [
    const CircleAvatar(radius: 36, child: Icon(Icons.person_outline, size: 40)), const SizedBox(height: 16),
    Text(controller.profile!.name, textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleLarge), const SizedBox(height: 8),
    Text(controller.context!.name, textAlign: TextAlign.center), const SizedBox(height: 32),
    const BusinessAppearance(),
    OutlinedButton.icon(onPressed: controller.switchContext, icon: const Icon(Icons.swap_horiz), label: const BText('تغيير جهة العمل')),
    const SizedBox(height: 12), OutlinedButton.icon(onPressed: () => openBusinessLink(context, 'https://wa.me/249915970000'), icon: const Icon(Icons.support_agent), label: const BText('خدمة العملاء عبر واتساب')),
    const SizedBox(height: 12), TextButton(onPressed: () => openBusinessLink(context, 'https://wassla-sd.shop/privacy'), child: const BText('سياسة الخصوصية')),
    TextButton(onPressed: () => openBusinessLink(context, 'https://wassla-sd.shop/account-deletion'), child: const BText('طلب حذف الحساب والبيانات')),
    const SizedBox(height: 12), OutlinedButton.icon(onPressed: controller.logout, icon: const Icon(Icons.logout), label: const BText('تسجيل الخروج')),
  ]);
}
class BusinessList extends StatefulWidget {
  final BusinessController controller;
  final bool merchants;
  const BusinessList({super.key, required this.controller, required this.merchants});
  @override
  State<BusinessList> createState() => _BusinessListState();
}
class _BusinessListState extends State<BusinessList> {
  final search = TextEditingController();
  final List<Map<String, dynamic>> items = [];
  Timer? timer;
  String? error;
  int page = 0, generation = 0;
  bool loading = false, hasMore = false;
  String? status;
  @override
  void initState() { super.initState(); load(reset: true); }
  @override
  void dispose() { timer?.cancel(); search.dispose(); super.dispose(); }
  Future<void> load({bool reset = false}) async {
    if (loading && !reset) return;
    final ticket = ++generation, next = reset ? 1 : page + 1;
    setState(() { loading = true; error = null; if (reset) items.clear(); });
    try {
      final result = await widget.controller.read(widget.merchants ? 'merchants' : 'orders', query: {'page': next, 'q': search.text.trim(), if (!widget.merchants && status != null) 'status': status});
      if (!mounted || ticket != generation) return;
      setState(() { items.addAll((result['items'] as List).map((i) => Map<String, dynamic>.from(i as Map))); page = next; hasMore = result['hasMore'] == true; });
    } catch (e) { if (mounted && ticket == generation) setState(() => error = e.toString()); }
    finally { if (mounted && ticket == generation) setState(() => loading = false); }
  }
  @override
  Widget build(BuildContext context) => Column(children: [
    Padding(padding: const EdgeInsets.all(16), child: TextField(controller: search, textInputAction: TextInputAction.search,
      decoration: InputDecoration(labelText: widget.merchants ? 'ابحث عن متجر' : 'ابحث برقم الطلب أو اسم العميل', prefixIcon: const Icon(Icons.search)),
      onChanged: (_) { timer?.cancel(); timer = Timer(const Duration(milliseconds: 400), () => load(reset: true)); }, onSubmitted: (_) => load(reset: true))),
    if (!widget.merchants) Padding(padding: const EdgeInsets.only(bottom: 12), child: SingleChildScrollView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 16), child: Row(children: [
      for (final value in const <String?>[null, 'NEW', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']) Padding(padding: const EdgeInsetsDirectional.only(end: 8), child: ChoiceChip(label: BText(value == null ? 'الكل' : orderStatusLabel(value)), selected: status == value, onSelected: (_) { setState(() => status = value); load(reset: true); })),
    ]))),
    Expanded(child: RefreshIndicator(onRefresh: () => load(reset: true), child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
      if (!loading && items.isEmpty && error == null) const Padding(padding: EdgeInsets.all(32), child: BText('لا توجد نتائج حاليًا.', textAlign: TextAlign.center)),
      for (final item in items) Card(child: InkWell(borderRadius: BorderRadius.circular(20),
        onTap: widget.merchants ? null : () async {
          await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BusinessOrderDetail(controller: widget.controller, id: item['id'] as String)));
          if (mounted) await load(reset: true);
        }, child: Padding(padding: const EdgeInsets.all(18), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [Icon(widget.merchants ? Icons.storefront_outlined : Icons.receipt_long_outlined, color: businessGreen), const SizedBox(width: 10), Expanded(child: Text(widget.merchants ? item['name'] as String : '#${item['orderNumber']}', textDirection: widget.merchants ? null : TextDirection.ltr, style: const TextStyle(fontWeight: FontWeight.w700), overflow: TextOverflow.ellipsis))]),
          const SizedBox(height: 12), if (!widget.merchants) Text(item['customerName'] as String? ?? bt(context, 'عميل')),
          const SizedBox(height: 8), Wrap(spacing: 12, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Container(padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5), decoration: BoxDecoration(color: businessGreen.withValues(alpha: .12), borderRadius: BorderRadius.circular(8)), child: BText(widget.merchants ? (item['status'] == 'ACTIVE' ? 'فعال' : 'قيد المتابعة') : orderStatusLabel(item['status'] as String))),
            if (!widget.merchants) Text(businessMoney(item['total'], item['currency']), textDirection: TextDirection.ltr, style: const TextStyle(fontWeight: FontWeight.w700)),
          ]),
        ])))),
      if (error != null) Padding(padding: const EdgeInsets.all(16), child: ErrorPanel(message: error!, retry: () => load(reset: page == 0))),
      if (loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
      if (hasMore && !loading) OutlinedButton(onPressed: load, child: const BText('عرض المزيد')),
    ]))),
  ]);
}
class BusinessOrderDetail extends StatefulWidget {
  final BusinessController controller;
  final String id;
  const BusinessOrderDetail({super.key, required this.controller, required this.id});
  @override
  State<BusinessOrderDetail> createState() => _BusinessOrderDetailState();
}
class _BusinessOrderDetailState extends State<BusinessOrderDetail> {
  late Future<Map<String, dynamic>> data;
  @override
  void initState() { super.initState(); data = widget.controller.read('orders/${widget.id}'); }
  void reload() => setState(() { data = widget.controller.read('orders/${widget.id}'); });
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const BText('تفاصيل الطلب')),
    body: SafeArea(child: FutureBuilder<Map<String, dynamic>>(future: data, builder: (context, snapshot) {
      if (snapshot.hasError) return ErrorPanel(message: snapshot.error.toString(), retry: () => setState(() { data = widget.controller.read('orders/${widget.id}'); }));
      if (!snapshot.hasData) return const Center(child: CircularProgressIndicator());
      final order = snapshot.data!, items = order['items'] as List;
      return ListView(padding: const EdgeInsets.all(20), children: [
        Semantics(label: 'رقم الطلب ${order['orderNumber']}', child: ExcludeSemantics(child:
          SelectableText('#${order['orderNumber']}', textDirection: TextDirection.ltr, textAlign: TextAlign.right, style: Theme.of(context).textTheme.titleLarge))), const SizedBox(height: 8),
        BText(orderStatusLabel(order['status'] as String)), const SizedBox(height: 20),
        Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(order['customerName'] as String? ?? 'عميل'), const SizedBox(height: 8),
          Semantics(label: 'رقم الجوال ${order['customerPhone'] ?? ''}', child: ExcludeSemantics(child:
            SelectableText(order['customerPhone'] as String? ?? '', textDirection: TextDirection.ltr, textAlign: TextAlign.right))), const SizedBox(height: 8), Text(order['customerAddress'] as String? ?? ''),
        ]))),
        for (final item in items) Card(child: ListTile(title: Text(item['name'] as String), subtitle: BText('الكمية: ${item['quantity']}'), trailing: BText('${item['total']} ${order['currency']}'))),
        const SizedBox(height: 16), BText('الإجمالي: ${order['total']} ${order['currency']}', style: Theme.of(context).textTheme.titleLarge),
        if ((order['notes'] as String? ?? '').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 20), child: Text('${bt(context, 'ملاحظات الطلب:')} ${order['notes']}')),
        OrderFulfillment(controller: widget.controller, id: widget.id, onStatusChanged: reload),
      ]);
    })));
}

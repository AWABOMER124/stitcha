import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'controller.dart';
import 'models.dart';
import 'sales.dart';
import 'fulfillment.dart';

const businessGreen = Color(0xff08ad94);
Future<void> openBusinessLink(BuildContext context, String url) async {
  try { await const MethodChannel('shop.wassla.business/share').invokeMethod<void>('openLink', {'url': url}); }
  on MissingPluginException {
    await Clipboard.setData(ClipboardData(text: url));
    if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('تم نسخ الرابط')));
  } on PlatformException {
    if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('تعذر فتح الرابط. حاول مجددًا.')));
  }
}
class WaslaBusinessApp extends StatelessWidget {
  final BusinessController controller;
  const WaslaBusinessApp({super.key, required this.controller});
  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: controller, builder: (context, _) => MaterialApp(
    key: ValueKey('${controller.stage}:${controller.context?.id}'),
    title: 'وصلة للأعمال', debugShowCheckedModeBanner: false,
    locale: const Locale('ar'), supportedLocales: const [Locale('ar')],
    localizationsDelegates: GlobalMaterialLocalizations.delegates,
    theme: ThemeData(useMaterial3: true, colorScheme: ColorScheme.fromSeed(seedColor: businessGreen),
      scaffoldBackgroundColor: const Color(0xfff5f7fa),
      inputDecorationTheme: const InputDecorationTheme(border: OutlineInputBorder(), filled: true, fillColor: Colors.white),
      filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)))),
    home: ListenableBuilder(listenable: controller, builder: (context, _) {
      switch (controller.stage) {
        case BusinessStage.restoring: return const Scaffold(body: Center(child: CircularProgressIndicator()));
        case BusinessStage.restoreFailed: return Scaffold(body: SafeArea(child: Padding(padding: const EdgeInsets.all(24), child: ErrorPanel(message: controller.error!, retry: controller.restore))));
        case BusinessStage.login: return BusinessLogin(controller: controller);
        case BusinessStage.chooseContext: return ContextPicker(controller: controller);
        case BusinessStage.ready: return BusinessShell(key: ValueKey(controller.context!.id), controller: controller);
      }
    })));
}
class ErrorPanel extends StatelessWidget {
  final String message;
  final VoidCallback retry;
  const ErrorPanel({super.key, required this.message, required this.retry});
  @override
  Widget build(BuildContext context) => Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
    const Icon(Icons.wifi_off_rounded, size: 40), const SizedBox(height: 12),
    Text(message, textAlign: TextAlign.center), const SizedBox(height: 16),
    OutlinedButton.icon(onPressed: retry, icon: const Icon(Icons.refresh), label: const Text('إعادة المحاولة'))]));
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
    Text('وصلة للأعمال', textAlign: TextAlign.center, style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.bold)),
    const SizedBox(height: 8), const Text('أدر متجرك وتابع عملك من مكان واحد', textAlign: TextAlign.center), const SizedBox(height: 32),
    TextFormField(controller: identifier, enabled: !widget.controller.busy, autofillHints: const [AutofillHints.username], textInputAction: TextInputAction.next,
      decoration: const InputDecoration(labelText: 'البريد الإلكتروني أو رقم الجوال'), validator: (s) => s == null || s.trim().isEmpty ? 'أدخل بيانات حسابك' : null), const SizedBox(height: 16),
    TextFormField(controller: password, enabled: !widget.controller.busy, obscureText: hidden, autofillHints: const [AutofillHints.password], textInputAction: TextInputAction.done, onFieldSubmitted: (_) => submit(),
      decoration: InputDecoration(labelText: 'كلمة المرور', suffixIcon: IconButton(tooltip: hidden ? 'إظهار كلمة المرور' : 'إخفاء كلمة المرور', onPressed: () => setState(() => hidden = !hidden), icon: Icon(hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined))),
      validator: (s) => s == null || s.isEmpty ? 'أدخل كلمة المرور' : null), const SizedBox(height: 16),
    if (widget.controller.error != null) Semantics(liveRegion: true, child: Padding(padding: const EdgeInsets.only(bottom: 16), child: Text(widget.controller.error!, style: TextStyle(color: Theme.of(context).colorScheme.error)))),
    FilledButton(onPressed: widget.controller.busy ? null : submit, child: Text(widget.controller.busy ? 'جارٍ تسجيل الدخول…' : 'تسجيل الدخول')),
    TextButton(onPressed: () => openBusinessLink(context, 'https://wassla-sd.shop/privacy'), child: const Text('سياسة الخصوصية')),
  ]))))))));
}
class ContextPicker extends StatelessWidget {
  final BusinessController controller;
  const ContextPicker({super.key, required this.controller});
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const Text('اختر جهة العمل'), actions: [IconButton(tooltip: 'تسجيل الخروج', onPressed: controller.logout, icon: const Icon(Icons.logout))]),
    body: ListView(padding: const EdgeInsets.all(20), children: [
      Text('مرحبًا ${controller.profile!.name}', style: Theme.of(context).textTheme.titleLarge), const SizedBox(height: 8), const Text('اختر المتجر أو إدارة وصلة للمتابعة.'), const SizedBox(height: 20),
      for (final c in controller.profile!.contexts) Card(child: ListTile(contentPadding: const EdgeInsets.all(16), minVerticalPadding: 16,
        leading: Icon(c.platform ? Icons.admin_panel_settings_outlined : Icons.storefront), title: Text(c.name), subtitle: Text(c.platform ? 'فريق وصلة' : c.role == 'MERCHANT_OWNER' ? 'صاحب المتجر' : 'فريق المتجر'),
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
  @override
  Widget build(BuildContext context) {
    final c = widget.controller.context!, listAllowed = c.can(c.platform ? 'platform:merchants:read' : 'orders:read');
    final pages = <Widget>[BusinessOverview(controller: widget.controller),
      if (listAllowed) BusinessList(controller: widget.controller, merchants: c.platform),
      if (!c.platform && listAllowed) BusinessSales(controller: widget.controller),
      BusinessAccount(controller: widget.controller)];
    final destinations = <NavigationDestination>[
      const NavigationDestination(icon: Icon(Icons.grid_view_outlined), label: 'الرئيسية'),
      if (listAllowed) NavigationDestination(icon: Icon(c.platform ? Icons.storefront_outlined : Icons.receipt_long_outlined), label: c.platform ? 'التجار' : 'الطلبات'),
      if (!c.platform && listAllowed) const NavigationDestination(icon: Icon(Icons.sell_outlined), label: 'المبيعات'),
      const NavigationDestination(icon: Icon(Icons.person_outline), label: 'حسابي')];
    return Scaffold(appBar: AppBar(title: Text(c.name), centerTitle: false),
      body: SafeArea(child: IndexedStack(index: index, children: pages)),
      bottomNavigationBar: NavigationBar(selectedIndex: index, destinations: destinations, onDestinationSelected: (i) => setState(() => index = i)));
  }
}
class BusinessOverview extends StatefulWidget {
  final BusinessController controller;
  const BusinessOverview({super.key, required this.controller});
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
    final cards = snapshot.data!['cards'] as List;
    return RefreshIndicator(onRefresh: reload, child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.all(20), children: [
      Text('ملخص العمل', style: Theme.of(context).textTheme.headlineSmall), const SizedBox(height: 8), const Text('اسحب للأسفل لتحديث البيانات'), const SizedBox(height: 20),
      if (cards.isEmpty) const Card(child: Padding(padding: EdgeInsets.all(20), child: Text('لا توجد إحصاءات متاحة لصلاحيات حسابك.'))),
      for (final card in cards) Card(child: Padding(padding: const EdgeInsets.all(20), child: Row(children: [Expanded(child: Text(card['label'] as String, style: Theme.of(context).textTheme.titleMedium)), Text('${card['value']}', style: Theme.of(context).textTheme.headlineMedium?.copyWith(color: businessGreen))]))),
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
    OutlinedButton.icon(onPressed: controller.switchContext, icon: const Icon(Icons.swap_horiz), label: const Text('تغيير جهة العمل')),
    const SizedBox(height: 12), OutlinedButton.icon(onPressed: () => openBusinessLink(context, 'https://wa.me/249915970000'), icon: const Icon(Icons.support_agent), label: const Text('خدمة العملاء عبر واتساب')),
    const SizedBox(height: 12), TextButton(onPressed: () => openBusinessLink(context, 'https://wassla-sd.shop/privacy'), child: const Text('سياسة الخصوصية')),
    TextButton(onPressed: () => openBusinessLink(context, 'https://wassla-sd.shop/account-deletion'), child: const Text('طلب حذف الحساب والبيانات')),
    const SizedBox(height: 12), OutlinedButton.icon(onPressed: controller.logout, icon: const Icon(Icons.logout), label: const Text('تسجيل الخروج')),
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
  @override
  void initState() { super.initState(); load(reset: true); }
  @override
  void dispose() { timer?.cancel(); search.dispose(); super.dispose(); }
  Future<void> load({bool reset = false}) async {
    if (loading && !reset) return;
    final ticket = ++generation, next = reset ? 1 : page + 1;
    setState(() { loading = true; error = null; if (reset) items.clear(); });
    try {
      final result = await widget.controller.read(widget.merchants ? 'merchants' : 'orders', query: {'page': next, 'q': search.text.trim()});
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
    Expanded(child: RefreshIndicator(onRefresh: () => load(reset: true), child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
      if (!loading && items.isEmpty && error == null) const Padding(padding: EdgeInsets.all(32), child: Text('لا توجد نتائج حاليًا.', textAlign: TextAlign.center)),
      for (final item in items) Card(child: ListTile(contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        title: Text(widget.merchants ? item['name'] as String : '#${item['orderNumber']}'),
        subtitle: Text(widget.merchants ? (item['status'] == 'ACTIVE' ? 'فعال' : 'قيد المتابعة') : '${item['customerName'] ?? 'عميل'} · ${orderStatusLabel(item['status'] as String)}'),
        trailing: widget.merchants ? null : Text('${item['total']} ${item['currency']}'),
        onTap: widget.merchants ? null : () async {
          await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BusinessOrderDetail(controller: widget.controller, id: item['id'] as String)));
          if (mounted) await load(reset: true);
        })),
      if (error != null) Padding(padding: const EdgeInsets.all(16), child: ErrorPanel(message: error!, retry: () => load(reset: page == 0))),
      if (loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
      if (hasMore && !loading) OutlinedButton(onPressed: load, child: const Text('عرض المزيد')),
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
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const Text('تفاصيل الطلب')),
    body: SafeArea(child: FutureBuilder<Map<String, dynamic>>(future: data, builder: (context, snapshot) {
      if (snapshot.hasError) return ErrorPanel(message: snapshot.error.toString(), retry: () => setState(() { data = widget.controller.read('orders/${widget.id}'); }));
      if (!snapshot.hasData) return const Center(child: CircularProgressIndicator());
      final order = snapshot.data!, items = order['items'] as List;
      return ListView(padding: const EdgeInsets.all(20), children: [
        Semantics(label: 'رقم الطلب ${order['orderNumber']}', child: ExcludeSemantics(child:
          SelectableText('#${order['orderNumber']}', textDirection: TextDirection.ltr, textAlign: TextAlign.right, style: Theme.of(context).textTheme.titleLarge))), const SizedBox(height: 8),
        Text(orderStatusLabel(order['status'] as String)), const SizedBox(height: 20),
        Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(order['customerName'] as String? ?? 'عميل'), const SizedBox(height: 8),
          Semantics(label: 'رقم الجوال ${order['customerPhone'] ?? ''}', child: ExcludeSemantics(child:
            SelectableText(order['customerPhone'] as String? ?? '', textDirection: TextDirection.ltr, textAlign: TextAlign.right))), const SizedBox(height: 8), Text(order['customerAddress'] as String? ?? ''),
        ]))),
        for (final item in items) Card(child: ListTile(title: Text(item['name'] as String), subtitle: Text('الكمية: ${item['quantity']}'), trailing: Text('${item['total']} ${order['currency']}'))),
        const SizedBox(height: 16), Text('الإجمالي: ${order['total']} ${order['currency']}', style: Theme.of(context).textTheme.titleLarge),
        if ((order['notes'] as String? ?? '').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 20), child: Text('ملاحظات الطلب: ${order['notes']}')),
        OrderFulfillment(controller: widget.controller, id: widget.id, onStatusChanged: reload),
      ]);
    })));
}

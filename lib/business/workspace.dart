import 'package:flutter/material.dart';
import 'dart:math';
import 'package:flutter/services.dart';
import 'app.dart';
import 'controller.dart';
import 'preferences.dart';
import 'strings.dart';
import 'models.dart';

String businessAssetUrl(String value) => Uri.parse(const String.fromEnvironment('BUSINESS_API_BASE_URL', defaultValue: 'https://wassla-sd.shop/api/business/')).resolve(value).toString();

class BusinessAppearance extends StatelessWidget {
  final bool compact;
  final bool sheet;
  const BusinessAppearance({super.key, this.compact = false, this.sheet = false});
  @override
  Widget build(BuildContext context) {
    final preferences = BusinessPreferencesScope.of(context);
    return Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (!compact) Row(children: [const Expanded(child: BText('المظهر واللغة', style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold))), if (sheet) IconButton(tooltip: bt(context, 'إغلاق'), onPressed: () => Navigator.pop(context), icon: const Icon(Icons.close))]),
      const SizedBox(height: 12), SegmentedButton<String>(segments: const [ButtonSegment(value: 'ar', label: Text('العربية')), ButtonSegment(value: 'en', label: Text('English'))], selected: {preferences.locale.languageCode}, onSelectionChanged: (s) => preferences.language(s.first)),
      const SizedBox(height: 12), SegmentedButton<ThemeMode>(showSelectedIcon: false, segments: [
        ButtonSegment(value: ThemeMode.light, icon: const Icon(Icons.light_mode_outlined), tooltip: compact ? bt(context, 'الوضع الفاتح') : null, label: compact ? null : const BText('فاتح')),
        ButtonSegment(value: ThemeMode.dark, icon: const Icon(Icons.dark_mode_outlined), tooltip: compact ? bt(context, 'الوضع الداكن') : null, label: compact ? null : const BText('داكن')),
        ButtonSegment(value: ThemeMode.system, icon: const Icon(Icons.brightness_auto_outlined), tooltip: compact ? bt(context, 'حسب الجهاز') : null, label: compact ? null : const BText('تلقائي')),
      ], selected: {preferences.themeMode}, onSelectionChanged: (s) => preferences.appearance(s.first)),
    ]));
  }
}

class BusinessPasswordReset extends StatefulWidget {
  final BusinessController controller;
  const BusinessPasswordReset({super.key, required this.controller});
  @override
  State<BusinessPasswordReset> createState() => _BusinessPasswordResetState();
}
class _BusinessPasswordResetState extends State<BusinessPasswordReset> {
  final email = TextEditingController(), form = GlobalKey<FormState>();
  bool busy = false, sent = false;
  String? error;
  @override
  void dispose() { email.dispose(); super.dispose(); }
  Future<void> submit() async {
    if (busy || !form.currentState!.validate()) return;
    setState(() { busy = true; error = null; });
    try { await widget.controller.repository.recoverPassword(email.text.trim()); if (mounted) setState(() => sent = true); }
    catch (e) { if (mounted) setState(() => error = e.toString()); }
    finally { if (mounted) setState(() => busy = false); }
  }
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const BText('استعادة كلمة المرور')), body: SafeArea(child: Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 460), child: ListView(shrinkWrap: true, padding: const EdgeInsets.all(24), children: [
    Icon(sent ? Icons.mark_email_read_outlined : Icons.lock_reset, size: 64, color: Theme.of(context).colorScheme.primary), const SizedBox(height: 24),
    if (sent) const BText('إذا كان الحساب موجودًا، ستصلك تعليمات الاستعادة على البريد.', textAlign: TextAlign.center)
    else Form(key: form, child: Column(children: [
      TextFormField(controller: email, enabled: !busy, keyboardType: TextInputType.emailAddress, textDirection: TextDirection.ltr, autocorrect: false, decoration: InputDecoration(labelText: bt(context, 'البريد الإلكتروني')), validator: (s) => s != null && RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(s.trim()) ? null : bt(context, 'أدخل قيمة صحيحة')),
      const SizedBox(height: 20), if (error != null) BText(error!), FilledButton(onPressed: busy ? null : submit, child: BText(busy ? 'جارٍ الحفظ…' : 'إرسال رابط الاستعادة')),
    ])),
  ])))));
}

class BusinessWorkspace extends StatefulWidget {
  final BusinessController controller;
  final String path, title;
  final bool embedded;
  const BusinessWorkspace({super.key, required this.controller, required this.path, required this.title, this.embedded = false});
  @override
  State<BusinessWorkspace> createState() => _BusinessWorkspaceState();
}
class _BusinessWorkspaceState extends State<BusinessWorkspace> {
  final search = TextEditingController();
  final items = <Map<String,dynamic>>[];
  Map<String,dynamic>? summary;
  bool busy = false, more = false;
  int page = 0, generation = 0;
  String? error;
  @override
  void initState() { super.initState(); load(true); }
  @override
  void dispose() { generation++; search.dispose(); super.dispose(); }
  Future<void> load(bool reset) async {
    if (busy && !reset) return;
    final ticket = ++generation, next = reset ? 1 : page + 1;
    setState(() { busy = true; error = null; if (reset) items.clear(); });
    try {
      final result = await widget.controller.read(widget.path, query: {'page': next, 'q': search.text.trim()});
      if (!mounted || ticket != generation) return;
      setState(() { summary = result; if (result['items'] is List) items.addAll((result['items'] as List).map((v) => Map<String,dynamic>.from(v as Map))); page = next; more = result['hasMore'] == true; });
    } catch (e) { if (mounted && ticket == generation) setState(() => error = e.toString()); }
    finally { if (mounted && ticket == generation) setState(() => busy = false); }
  }
  bool get editable => const ['products','categories','customers','inventory'].contains(widget.path);
  Future<void> edit([Map<String,dynamic>? item]) async {
    final result = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => BusinessEditor(controller: widget.controller, path: widget.path, item: item)));
    if (result == true && mounted) await load(true);
  }
  @override
  Widget build(BuildContext context) {
    final c = widget.controller.context!, canCreate = const ['products','categories','customers'].contains(widget.path) && c.can('${widget.path}:create');
    return Scaffold(appBar: widget.embedded ? null : AppBar(title: BText(widget.title), actions: [IconButton(tooltip: bt(context, 'إعادة المحاولة'), onPressed: () => load(true), icon: const Icon(Icons.refresh))]),
      floatingActionButton: canCreate ? FloatingActionButton.extended(onPressed: edit, icon: const Icon(Icons.add), label: BText({'products':'إضافة منتج','categories':'إضافة تصنيف','customers':'إضافة عميل'}[widget.path]!)) : null,
      body: SafeArea(child: RefreshIndicator(onRefresh: () => load(true), child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.fromLTRB(20, 12, 20, 100), children: [
        if (widget.embedded) Padding(padding: const EdgeInsets.only(bottom: 16), child: BText(widget.title, style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.bold))),
        if (const ['products','customers','inventory'].contains(widget.path)) Padding(padding: const EdgeInsets.only(bottom: 16), child: TextField(controller: search, textInputAction: TextInputAction.search, decoration: InputDecoration(labelText: bt(context, widget.path == 'customers' ? 'ابحث في العملاء' : 'ابحث في المنتجات'), prefixIcon: const Icon(Icons.search), suffixIcon: IconButton(icon: const Icon(Icons.arrow_forward), onPressed: () => load(true))), onSubmitted: (_) => load(true))),
        if (error != null) Padding(padding: const EdgeInsets.all(20), child: ErrorPanel(message: error!, retry: () => load(true))),
        if (widget.path == 'finance' && summary != null) ...[
          for (final field in const {'totalRevenue':'إجمالي المبيعات المكتملة','monthRevenue':'مبيعات هذا الشهر','estimatedCommission':'عمولة تقديرية','estimatedNet':'صافي تقديري'}.entries)
            Card(child: ListTile(title: BText(field.value), trailing: Text('${summary![field.key]} ${summary!['currency']}'))),
          const Padding(padding: EdgeInsets.all(16), child: BText('المبالغ التقديرية ليست رصيدًا متاحًا للسحب.')),
          for (final field in const {'finance/transactions':'الحركات المالية','finance/settlements':'التسويات'}.entries)
            Card(child: ListTile(title: BText(field.value), leading: const Icon(Icons.receipt_long_outlined), trailing: const Icon(Icons.chevron_right), onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BusinessWorkspace(controller: widget.controller, path: field.key, title: field.value))))),
        ],
        if (const ['settings','storefront'].contains(widget.path) && summary != null) ...[
          Card(child: ListTile(title: Text(summary!['name'] as String), subtitle: BText(widget.path == 'storefront' ? 'تخصيص المتجر' : 'إعدادات المتجر'), trailing: IconButton(icon: const Icon(Icons.edit_outlined), onPressed: c.can('settings:update') ? () => edit(summary) : null))),
          if (widget.path == 'storefront') ...[
            Card(child: Padding(padding: const EdgeInsets.all(20), child: Column(children: [Icon(Icons.storefront, size: 56, color: Color(int.parse((summary!['primaryColor'] as String).replaceFirst('#','ff'), radix: 16))), const SizedBox(height: 12), Text(summary!['welcomeText'] as String), const SizedBox(height: 12), BText(summary!['isOpen'] == true ? 'المتجر مفتوح' : 'المتجر مغلق')]))),
            OutlinedButton.icon(onPressed: () => openBusinessLink(context, summary!['storeUrl'] as String), icon: const Icon(Icons.open_in_new), label: const BText('معاينة المتجر')),
          ] else ...[for (final key in ['description','phone','address']) if ((summary![key] as String).isNotEmpty) Card(child: Padding(padding: const EdgeInsets.all(16), child: Text(summary![key] as String)))],
        ],
        for (final item in items) _row(c, item),
        if (!busy && error == null && items.isEmpty && !const ['settings','storefront','finance'].contains(widget.path)) const Padding(padding: EdgeInsets.all(40), child: BText('لا توجد نتائج حاليًا.', textAlign: TextAlign.center)),
        if (busy) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
        if (more && !busy) OutlinedButton(onPressed: () => load(false), child: const BText('عرض المزيد')),
      ]))));
  }
  Widget _row(dynamic c, Map<String,dynamic> item) {
    final stock = widget.path == 'inventory', finance = widget.path.startsWith('finance/');
    final name = stock ? (item['product'] as Map)['name'] : finance ? (item['description'] ?? item['reference'] ?? item['type'] ?? item['status']) : item['name'];
    final subtitle = stock ? '${bt(context, 'كمية متاحة')}: ${item['quantity']} · ${bt(context, 'محجوز')}: ${item['reservedQuantity']}' : widget.path == 'products' ? '${item['price']} · ${bt(context, item['isActive'] == true ? 'فعال' : 'غير نشط')}' : finance ? '${item['amount'] ?? item['netAmount']} ${item['currency']} · ${item['status'] ?? item['direction']}' : item['phone'] ?? item['description'] ?? '';
    final canEdit = editable && c.can(stock ? 'inventory:adjust' : '${widget.path}:update') as bool;
    final photos = (stock ? (item['product'] as Map)['images'] : item['images']) as List? ?? [];
    return Card(child: ListTile(contentPadding: const EdgeInsets.all(16), leading: photos.isNotEmpty ? ClipRRect(borderRadius: BorderRadius.circular(12), child: Image.network(businessAssetUrl(photos.first as String), width: 52, height: 52, fit: BoxFit.cover, errorBuilder: (_, error, stack) => const SizedBox(width: 52, height: 52, child: Icon(Icons.image_outlined)))) : CircleAvatar(child: Icon(stock ? Icons.inventory_2_outlined : finance ? Icons.account_balance_wallet_outlined : widget.path == 'customers' ? Icons.person_outline : Icons.category_outlined)), title: Text('$name', maxLines: 2, overflow: TextOverflow.ellipsis), subtitle: Text('$subtitle'), trailing: canEdit ? const Icon(Icons.edit_outlined) : null, onTap: canEdit ? () => edit(item) : null));
  }
}

class BusinessEditor extends StatefulWidget {
  final BusinessController controller;
  final String path;
  final Map<String,dynamic>? item;
  const BusinessEditor({super.key, required this.controller, required this.path, this.item});
  @override
  State<BusinessEditor> createState() => _BusinessEditorState();
}
class _BusinessEditorState extends State<BusinessEditor> {
  final form = GlobalKey<FormState>(), fields = <String,TextEditingController>{};
  final values = <String,dynamic>{};
  final images = <String>[];
  List<Map<String,dynamic>> categories = [];
  bool loading = false, saving = false;
  final requestKey = List.generate(16, (_) => Random.secure().nextInt(256).toRadixString(16).padLeft(2,'0')).join();
  Map<String,dynamic>? stockPayload;
  String? error;
  @override
  void initState() { super.initState(); initialize(); }
  @override
  void dispose() { for (final field in fields.values) { field.dispose(); } super.dispose(); }
  Future<void> initialize() async {
    values.addAll(widget.item ?? {});
    if (widget.path == 'inventory') values['quantity'] = '';
    if (widget.path == 'products') {
      loading = true;
      try { final r = await widget.controller.read('categories'); categories = (r['items'] as List).map((v) => Map<String,dynamic>.from(v as Map)).toList(); }
      catch (e) { error = e.toString(); }
      if (!mounted) return;
      images.addAll((values['images'] as List? ?? []).cast<String>());
    }
    for (final entry in definitions.entries) { fields[entry.key] = TextEditingController(text: '${values[entry.key] ?? ''}'); }
    for (final key in booleans.keys) { values[key] ??= key != 'isFeatured'; }
    if (mounted) setState(() => loading = false);
  }
  Map<String,String> get definitions => switch(widget.path) {
    'products' => {'name':'الاسم','description':'الوصف','price':'السعر','compareAtPrice':'سعر المقارنة','sku':'الرمز المرجعي SKU'},
    'categories' => {'name':'الاسم','description':'الوصف'},
    'customers' => {'name':'الاسم','phone':'رقم الجوال','email':'البريد الإلكتروني','notes':'ملاحظات'},
    'inventory' => {'quantity':'التغيير في الكمية','reason':'سبب التعديل', if (widget.controller.context!.can('inventory:update')) 'lowStockThreshold':'حد التنبيه'},
    'settings' => {'name':'اسم المتجر','description':'الوصف','phone':'جوال المتجر','address':'عنوان المتجر'},
    'storefront' => {'welcomeText':'نص الترحيب','minimumOrderAmount':'الحد الأدنى للطلب','primaryColor':'اللون الأساسي','accentColor':'لون التمييز'},
    _ => {},
  };
  Map<String,String> get booleans => switch(widget.path) {
    'products' => {'isActive':'نشط في المتجر','isFeatured':'منتج مميز'},
    'categories' => {'isActive':'نشط في المتجر'},
    'storefront' => {'isOpen':'المتجر مفتوح','deliveryEnabled':'إتاحة التوصيل','pickupEnabled':'إتاحة الاستلام'},
    'inventory' => {if (widget.controller.context!.can('inventory:update')) 'trackInventory':'تتبع المخزون'},
    _ => {},
  };
  bool number(String key) => const ['price','compareAtPrice','quantity','minimumOrderAmount','lowStockThreshold'].contains(key);
  Future<void> addCategory() async {
    final saved = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => BusinessEditor(controller: widget.controller, path: 'categories')));
    if (saved != true || !mounted) return;
    try {
      final result = await widget.controller.read('categories');
      if (!mounted) return;
      setState(() { categories = (result['items'] as List).map((v) => Map<String,dynamic>.from(v as Map)).toList(); if (categories.length == 1) values['categoryId'] = categories.first['id']; });
    } catch (e) { if (mounted) setState(() => error = e.toString()); }
  }
  Future<void> pickImage() async {
    if (saving || images.length >= 10) return;
    setState(() { saving = true; error = null; });
    try {
      final bytes = await const MethodChannel('shop.wassla.business/media').invokeMethod<Uint8List>('pickImage');
      if (bytes != null) { final image = await widget.controller.uploadImage(bytes); if (mounted) setState(() => images.add(image)); }
    } catch (e) { if (mounted) setState(() => error = e.toString()); }
    finally { if (mounted) setState(() => saving = false); }
  }
  Future<void> save() async {
    if (saving || !form.currentState!.validate()) return;
    final data = <String,dynamic>{};
    for (final entry in fields.entries) {
      final value = entry.value.text.trim();
      if ((entry.key == 'email' || entry.key == 'compareAtPrice') && value.isEmpty) continue;
      data[entry.key] = number(entry.key) ? num.parse(value) : value;
    }
    for (final key in booleans.keys) { data[key] = values[key]; }
    if (widget.path == 'products') { if (values['categoryId'] == null) { setState(() => error = bt(context, 'اختر تصنيفًا')); return; } data['categoryId'] = values['categoryId']; data['images'] = images; }
    var path = widget.path;
    if (path == 'inventory') { path = 'inventory/adjust'; data['productId'] = values['productId']; data['requestKey'] = requestKey; stockPayload ??= Map<String,dynamic>.from(data); }
    else if (widget.item != null && const ['products','categories','customers'].contains(path)) { path += '/${values['id']}'; }
    setState(() { saving = true; error = null; });
    try { await widget.controller.write(path, stockPayload ?? data); if (mounted) Navigator.of(context).pop(true); }
    catch (e) { if (mounted) setState(() { error = e.toString(); if (e is BusinessFailure && (e.status == 400 || e.status == 422)) stockPayload = null; }); }
    finally { if (mounted) setState(() => saving = false); }
  }
  @override
  Widget build(BuildContext context) => PopScope(canPop: !saving, child: Scaffold(appBar: AppBar(title: BText(widget.item == null ? 'إضافة' : 'تعديل')), body: SafeArea(child: loading ? const Center(child: CircularProgressIndicator()) : Form(key: form, child: ListView(padding: const EdgeInsets.all(20), children: [
    if (error != null) Padding(padding: const EdgeInsets.only(bottom: 16), child: BText(error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
    for (final entry in definitions.entries) Padding(padding: const EdgeInsets.only(bottom: 16), child: TextFormField(controller: fields[entry.key], enabled: !saving && stockPayload == null, maxLines: entry.key == 'description' || entry.key == 'notes' ? 3 : 1, textDirection: number(entry.key) || entry.key.contains('Color') || entry.key == 'phone' || entry.key == 'email' ? TextDirection.ltr : null, keyboardType: number(entry.key) ? const TextInputType.numberWithOptions(decimal: true, signed: true) : entry.key == 'email' ? TextInputType.emailAddress : TextInputType.text,
      decoration: InputDecoration(labelText: bt(context, entry.value)), validator: (v) {
        final s = v?.trim() ?? '';
        if ((entry.key == 'name' || entry.key == 'reason') && s.length < 2) return bt(context, 'أدخل اسمًا من حرفين على الأقل');
        if (number(entry.key) && !(entry.key == 'compareAtPrice' && s.isEmpty)) { final n = num.tryParse(s); if (n == null || !n.isFinite || entry.key != 'quantity' && n < 0 || entry.key == 'price' && n <= 0 || entry.key == 'quantity' && n != n.roundToDouble()) return bt(context, 'أدخل قيمة صحيحة'); }
        if (entry.key.contains('Color') && !RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(s)) return bt(context, 'أدخل قيمة صحيحة');
        if (entry.key == 'email' && s.isNotEmpty && !s.contains('@')) return bt(context, 'أدخل قيمة صحيحة');
        return null;
      })),
    if (widget.path == 'products') ...[
      if (categories.isEmpty) ...[const BText('أضف تصنيفًا أولًا لتنظيم منتجاتك.'), if (widget.controller.context!.can('categories:create')) TextButton.icon(onPressed: saving ? null : addCategory, icon: const Icon(Icons.add), label: const BText('إضافة تصنيف'))],
      DropdownButtonFormField<String>(initialValue: categories.any((v) => v['id'] == values['categoryId']) ? values['categoryId'] as String? : null, isExpanded: true, decoration: InputDecoration(labelText: bt(context, 'التصنيف')), items: categories.map((c) => DropdownMenuItem(value: c['id'] as String, child: Text(c['name'] as String, overflow: TextOverflow.ellipsis))).toList(), onChanged: saving ? null : (v) => setState(() => values['categoryId'] = v), validator: (v) => v == null ? bt(context, 'اختر تصنيفًا') : null),
      const SizedBox(height: 16), Wrap(spacing: 12, runSpacing: 12, children: [for (final image in images) SizedBox(width: 112, height: 128, child: Stack(children: [ClipRRect(borderRadius: BorderRadius.circular(16), child: Image.network(businessAssetUrl(image), width: 112, height: 112, fit: BoxFit.cover, errorBuilder: (_, error, stack) => const SizedBox(width: 112, height: 112, child: Icon(Icons.image_outlined)))), Positioned(top: 0, right: 0, child: IconButton.filledTonal(tooltip: bt(context, 'إزالة الصورة'), onPressed: saving ? null : () => setState(() => images.remove(image)), icon: const Icon(Icons.close, size: 18)))]))]),
      OutlinedButton.icon(onPressed: saving || images.length >= 10 ? null : pickImage, icon: const Icon(Icons.add_photo_alternate_outlined), label: const BText('اختيار صورة')),
    ],
    for (final entry in booleans.entries) SwitchListTile(contentPadding: EdgeInsets.zero, title: BText(entry.value), value: values[entry.key] == true, onChanged: saving || stockPayload != null ? null : (v) => setState(() => values[entry.key] = v)),
    const SizedBox(height: 20), FilledButton(onPressed: saving ? null : save, child: BText(saving ? 'جارٍ الحفظ…' : stockPayload != null ? 'إعادة التحقق من نفس الطلب' : 'حفظ')),
  ])))));
}

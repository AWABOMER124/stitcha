import 'strings.dart';
import 'dart:math';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'controller.dart';
import 'models.dart';
import 'app.dart' show ErrorPanel;

String salesState(String value) => const {
  'OPEN': 'جاهز للمشاركة', 'PENDING_APPROVAL': 'بانتظار موافقة المشرف',
  'EXPIRED': 'انتهت الصلاحية', 'CANCELLED': 'ملغي', 'CONVERTED': 'بدأ العميل إتمام الطلب',
  'PAID': 'مدفوع', 'REFUNDED': 'مسترد', 'PAYMENT_FAILED': 'تعذر الدفع',
}[value] ?? value;

class BusinessSales extends StatefulWidget {
  final BusinessController controller;
  const BusinessSales({super.key, required this.controller});
  @override
  State<BusinessSales> createState() => _BusinessSalesState();
}
class _BusinessSalesState extends State<BusinessSales> {
  late Future<Map<String, dynamic>> data;
  final search = TextEditingController();
  int page = 1;
  final items = <Map<String, dynamic>>[];
  @override
  void initState() { super.initState(); data = load(); }
  @override
  void dispose() { search.dispose(); super.dispose(); }
  Future<Map<String, dynamic>> load() async {
    final options = await widget.controller.read('sales/options');
    final list = await widget.controller.read('sales', query: {'page': page, 'q': search.text.trim()});
    if (page == 1) items.clear();
    items.addAll((list['items'] as List).map((e) => Map<String, dynamic>.from(e as Map)));
    return {...options, 'hasMore': list['hasMore']};
  }
  Future<void> reload() async { setState(() { page = 1; data = load(); }); try { await data; } catch (_) {} }
  Future<void> open([String? id]) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => id == null
      ? BusinessSaleEditor(controller: widget.controller)
      : BusinessSaleDetail(controller: widget.controller, id: id)));
    if (mounted) await reload();
  }
  @override
  Widget build(BuildContext context) => FutureBuilder<Map<String, dynamic>>(future: data, builder: (context, snapshot) {
    if (snapshot.hasError) return Padding(padding: const EdgeInsets.all(20), child: ErrorPanel(message: snapshot.error.toString(), retry: reload));
    if (!snapshot.hasData) return const Center(child: CircularProgressIndicator());
    return RefreshIndicator(onRefresh: reload, child: ListView(padding: const EdgeInsets.all(20), physics: const AlwaysScrollableScrollPhysics(), children: [
      BText('المبيعات الخاصة', style: Theme.of(context).textTheme.headlineSmall), const SizedBox(height: 12),
      if (snapshot.data!['canCreate'] == true && snapshot.data!['enabled'] == true)
        FilledButton.icon(onPressed: () => open(), icon: const Icon(Icons.add), label: const BText('تجهيز عرض جديد')),
      const SizedBox(height: 16), TextField(controller: search, textInputAction: TextInputAction.search, onSubmitted: (_) => reload(),
        decoration: InputDecoration(labelText: bt(context, 'ابحث باسم العميل أو الجوال'), suffixIcon: IconButton(tooltip: bt(context, 'بحث'), onPressed: reload, icon: const Icon(Icons.search)))),
      const SizedBox(height: 12), if (items.isEmpty) const Padding(padding: EdgeInsets.all(24), child: BText('جهّز أول عرض للعميل بالسعر المتفق عليه.')),
      for (final item in items) Card(child: ListTile(title: Text(item['customerName'] as String),
        subtitle: BText('${salesState(item['state'] as String)}\n${item['total']} ${item['currency']}'), isThreeLine: true,
        trailing: const Icon(Icons.chevron_left), onTap: () => open(item['id'] as String))),
      if (snapshot.data!['hasMore'] == true) OutlinedButton(onPressed: () => setState(() { page++; data = load(); }), child: const BText('عرض المزيد')),
    ]));
  });
}

class BusinessSaleDetail extends StatefulWidget {
  final BusinessController controller;
  final String id;
  const BusinessSaleDetail({super.key, required this.controller, required this.id});
  @override
  State<BusinessSaleDetail> createState() => _BusinessSaleDetailState();
}
class _BusinessSaleDetailState extends State<BusinessSaleDetail> {
  late Future<Map<String, dynamic>> data;
  bool busy = false;
  String? error;
  @override
  void initState() { super.initState(); data = widget.controller.read('sales/${widget.id}'); }
  void reload() => setState(() { data = widget.controller.read('sales/${widget.id}'); error = null; });
  Future<void> decision(Map<String, dynamic> sale, String decision) async {
    if (busy) return;
    final approved = await showDialog<bool>(context: context, builder: (context) => AlertDialog(
      title: Text(decision == 'CANCEL' ? 'إلغاء العرض؟' : 'اعتماد السعر المتفق عليه؟'),
      content: Text(decision == 'CANCEL' ? 'سيتوقف رابط هذا العرض عن استقبال الطلبات.' : 'الإجمالي ${sale['total']} ${sale['currency']}'),
      actions: [TextButton(onPressed: () => Navigator.pop(context, false), child: const BText('رجوع')),
        FilledButton(onPressed: () => Navigator.pop(context, true), child: const BText('تأكيد'))]));
    if (approved != true || !mounted) return;
    setState(() { busy = true; error = null; });
    try { await widget.controller.write('sales/${widget.id}/decision', {'version': sale['version'], 'decision': decision}); if (mounted) reload(); }
    catch (e) { if (mounted) setState(() => error = e.toString()); }
    finally { if (mounted) setState(() => busy = false); }
  }
  Future<void> share(Map<String, dynamic> sale) async {
    // Re-read before sharing: old revisions, approvals and expired links cannot
    // be shared from a stale detail screen.
    if (busy) return;
    setState(() { busy = true; error = null; });
    try {
      final current = await widget.controller.read('sales/${widget.id}');
      if (!mounted) return;
      if (current['link'] == null || current['message'] == null) { reload(); throw StateError('الرابط غير متاح حاليًا. حدّث العرض.'); }
      final text = current['message'] as String;
      try { await const MethodChannel('shop.wassla.business/share').invokeMethod<void>('shareText', {'text': text}); }
      on MissingPluginException { await Clipboard.setData(ClipboardData(text: text)); if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: BText('تم نسخ رسالة العميل والرابط'))); }
      on PlatformException catch (e) { throw BusinessFailure(e.message ?? 'تعذرت المشاركة. حاول مجددًا.'); }
    } catch (e) { if (mounted) setState(() => error = e.toString()); }
    finally { if (mounted) setState(() => busy = false); }
  }
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const BText('عرض العميل'), actions: [IconButton(tooltip: bt(context, 'تحديث'), onPressed: busy ? null : reload, icon: const Icon(Icons.refresh))]),
    body: SafeArea(child: FutureBuilder<Map<String, dynamic>>(future: data, builder: (context, snapshot) {
      if (snapshot.hasError) return ErrorPanel(message: snapshot.error.toString(), retry: reload);
      if (!snapshot.hasData) return const Center(child: CircularProgressIndicator());
      final sale = snapshot.data!;
      return ListView(padding: const EdgeInsets.all(20), children: [
        Text(sale['customerName'] as String, style: Theme.of(context).textTheme.headlineSmall), const SizedBox(height: 8),
        Text(sale['customerPhone'] as String, textDirection: TextDirection.ltr, textAlign: TextAlign.right), const SizedBox(height: 12),
        BText(salesState(sale['state'] as String)), const SizedBox(height: 16),
        for (final raw in sale['items'] as List) Card(child: ListTile(title: Text(raw['name'] as String), subtitle: BText('الكمية: ${raw['quantity']}'), trailing: BText('${raw['total']} ${sale['currency']}'))),
        BText('التوصيل: ${sale['deliveryFee']} ${sale['currency']}'), const SizedBox(height: 12),
        BText('الإجمالي: ${sale['total']} ${sale['currency']}', style: Theme.of(context).textTheme.titleLarge), const SizedBox(height: 12),
        BText(sale['paymentMethod'] == 'ONLINE' ? 'دفع إلكتروني' : 'الدفع عند الاستلام'),
        BText(sale['deliveryMethod'] == 'PICKUP' ? 'استلام من المتجر' : 'توصيل للعميل'),
        if (sale['link'] != null) ...[
          const SizedBox(height: 20), const BText('يراجع العميل العرض ويكمل بياناته والدفع من الرابط.'),
          const SizedBox(height: 12), FilledButton.icon(onPressed: busy ? null : () => share(sale), icon: const Icon(Icons.share_outlined), label: const BText('مشاركة رابط العميل')),
          const SizedBox(height: 12), SelectableText(sale['link'] as String, textDirection: TextDirection.ltr),
        ],
        if (sale['canEdit'] == true) OutlinedButton.icon(onPressed: busy ? null : () async {
          await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BusinessSaleEditor(controller: widget.controller, existing: sale)));
          if (mounted) reload();
        }, icon: const Icon(Icons.edit_outlined), label: const BText('تعديل السعر وطريقة الدفع')),
        if (sale['canApprove'] == true) FilledButton(onPressed: busy ? null : () => decision(sale, 'APPROVE'), child: const BText('اعتماد العرض')),
        if (sale['canCancel'] == true) TextButton(onPressed: busy ? null : () => decision(sale, 'CANCEL'), child: const BText('إلغاء العرض')),
        if (error != null) Semantics(liveRegion: true, child: BText(error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
      ]);
    })));
}

class _SaleLine {
  final String id, name;
  final TextEditingController quantity, price;
  _SaleLine(this.id, this.name, dynamic quantity, dynamic price) : quantity = TextEditingController(text: '$quantity'), price = TextEditingController(text: '$price');
  void dispose() { quantity.dispose(); price.dispose(); }
}
class BusinessSaleEditor extends StatefulWidget {
  final BusinessController controller;
  final Map<String, dynamic>? existing;
  const BusinessSaleEditor({super.key, required this.controller, this.existing});
  @override
  State<BusinessSaleEditor> createState() => _BusinessSaleEditorState();
}
class _BusinessSaleEditorState extends State<BusinessSaleEditor> {
  final form = GlobalKey<FormState>();
  final name = TextEditingController(), phone = TextEditingController(), fee = TextEditingController(), expiry = TextEditingController(), notes = TextEditingController();
  final lines = <_SaleLine>[];
  late Future<Map<String, dynamic>> options;
  String payment = 'ONLINE', delivery = 'MERCHANT_DELIVERY';
  String? error;
  bool busy = false, uncertain = false;
  final requestKey = List<int>.generate(16, (_) => Random.secure().nextInt(256)).map((n) => n.toRadixString(16).padLeft(2, '0')).join();
  Map<String, dynamic>? submittedBody;
  @override
  void initState() {
    super.initState();
    final sale = widget.existing;
    if (sale != null) {
      name.text = sale['customerName'] as String; phone.text = sale['customerPhone'] as String; fee.text = '${sale['deliveryFee']}'; expiry.text = '${sale['expiryHours']}';
      notes.text = sale['notes'] as String; payment = sale['paymentMethod'] as String; delivery = sale['deliveryMethod'] as String;
      for (final raw in sale['items'] as List) { lines.add(_SaleLine(raw['productId'] as String, raw['name'] as String, raw['quantity'], raw['unitPrice'])); }
    }
    options = loadOptions();
  }
  Future<Map<String, dynamic>> loadOptions() async {
    final result = await widget.controller.read('sales/options');
    if (widget.existing == null) { fee.text = '${result['deliveryFee']}'; expiry.text = '${result['expiryHours']}'; }
    return result;
  }
  @override
  void dispose() { for (final c in [name, phone, fee, expiry, notes]) { c.dispose(); } for (final line in lines) { line.dispose(); } super.dispose(); }
  String? money(String? text) { final n = double.tryParse(text ?? ''); return n == null || !n.isFinite || n < 0 || n > 999999 || (n * 100 - (n * 100).round()).abs() > 0.00001 ? bt(context, 'أدخل مبلغًا صحيحًا بمنزلتين كحد أقصى') : null; }
  String get total {
    var minor = 0;
    for (final line in lines) {
      final price = double.tryParse(line.price.text), quantity = int.tryParse(line.quantity.text);
      if (price != null && price.isFinite && price >= 0 && price <= 999999 && quantity != null && quantity > 0 && quantity <= 10000) minor += (price * 100).round() * quantity;
    }
    final deliveryFee = double.tryParse(fee.text);
    if (delivery != 'PICKUP' && deliveryFee != null && deliveryFee.isFinite && deliveryFee >= 0 && deliveryFee <= 999999) minor += (deliveryFee * 100).round();
    return (minor / 100).toStringAsFixed(2);
  }
  Future<void> addProduct() async {
    final product = await showModalBottomSheet<Map<String, dynamic>>(context: context, isScrollControlled: true, useSafeArea: true,
      builder: (_) => FractionallySizedBox(heightFactor: .85, child: _ProductPicker(controller: widget.controller)));
    if (product == null || !mounted) return;
    if (lines.any((line) => line.id == product['id'])) { setState(() => error = 'المنتج مضاف بالفعل؛ عدّل كميته.'); return; }
    setState(() { lines.add(_SaleLine(product['id'] as String, product['name'] as String, 1, product['price'])); error = null; });
  }
  Future<void> submit() async {
    if (busy) return;
    if (!uncertain) {
      // ListView may unmount fields above the viewport. Validate every
      // controller as well as the currently mounted form fields.
      String? invalid;
      if (name.text.trim().length < 2 || name.text.trim().length > 120) { invalid = 'أدخل اسم العميل من 2 إلى 120 حرفًا.'; }
      else if (!RegExp(r'^\+?[0-9]{9,15}$').hasMatch(phone.text.trim())) { invalid = 'راجع جوال العميل مع رمز الدولة.'; }
      else if (lines.isEmpty) { invalid = 'أضف منتجًا واحدًا على الأقل.'; }
      for (final line in lines) {
        final quantity = int.tryParse(line.quantity.text);
        if (quantity == null || quantity < 1 || quantity > 10000 || money(line.price.text) != null) invalid ??= 'راجع كمية وسعر ${line.name}.';
      }
      if (delivery != 'PICKUP' && money(fee.text) != null) invalid ??= 'راجع رسوم التوصيل.';
      final hours = int.tryParse(expiry.text);
      if (hours == null || hours < 1 || hours > 720) invalid ??= 'صلاحية العرض من ساعة إلى 720 ساعة.';
      if (notes.text.trim().length > 1000) invalid ??= 'اختصر الملاحظات إلى 1000 حرف.';
      final visibleValid = form.currentState!.validate();
      if (invalid != null || !visibleValid) { setState(() => error = invalid ?? 'راجع البيانات المدخلة.'); return; }
    }
    final body = submittedBody ?? {'quote': {'customerName': name.text.trim(), 'customerPhone': phone.text.trim(),
      'items': lines.map((line) => {'productId': line.id, 'quantity': int.parse(line.quantity.text), 'unitPrice': double.parse(line.price.text)}).toList(),
      'deliveryFee': delivery == 'PICKUP' ? 0 : double.parse(fee.text), 'expiryHours': int.parse(expiry.text),
      'paymentMethod': payment, 'deliveryMethod': delivery, 'notes': notes.text.trim()},
      if (widget.existing == null) 'requestKey': requestKey else 'version': widget.existing!['version']};
    setState(() { busy = true; error = null; submittedBody = body; });
    try {
      final result = await widget.controller.write(widget.existing == null ? 'sales' : 'sales/${widget.existing!['id']}', body);
      if (!mounted) return;
      if (widget.existing != null) { Navigator.pop(context); }
      else {
        await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BusinessSaleDetail(controller: widget.controller, id: result['id'] as String)));
        if (mounted) Navigator.pop(context);
      }
    } catch (e) {
      if (mounted) { setState(() {
        uncertain = e is! BusinessFailure || e.status == null || e.status! >= 500 || e.status == 409;
        if (!uncertain) submittedBody = null;
        error = '$e${uncertain ? '\nراجع قائمة العروض قبل إنشاء عرض آخر. إعادة المحاولة تستخدم نفس الطلب.' : ''}';
      }); }
    } finally { if (mounted) setState(() => busy = false); }
  }
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: BText(widget.existing == null ? 'تجهيز عرض جديد' : 'تعديل العرض')),
    body: SafeArea(child: FutureBuilder<Map<String, dynamic>>(future: options, builder: (context, snapshot) {
      if (snapshot.hasError) return ErrorPanel(message: snapshot.error.toString(), retry: () => setState(() { options = loadOptions(); }));
      if (!snapshot.hasData) return const Center(child: CircularProgressIndicator());
      final config = snapshot.data!, disabled = busy || uncertain;
      return Form(key: form, child: ListView(padding: const EdgeInsets.all(20), children: [
        BText('حد الخصم دون موافقة: ${config['discountLimit']}٪. المبلغ النهائي يتحقق منه الخادم.'), const SizedBox(height: 16),
        if (config['gatewayReady'] != true) const Padding(padding: EdgeInsets.only(bottom: 16), child: BText('الدفع الإلكتروني غير جاهز في هذا المتجر؛ لن يتمكن العميل من الدفع حتى تفعيله.')),
        TextFormField(controller: name, enabled: !disabled, decoration: InputDecoration(labelText: bt(context, 'اسم العميل')), validator: (s) => (s?.trim().length ?? 0) < 2 || s!.length > 120 ? bt(context, 'أدخل اسم العميل من 2 إلى 120 حرفًا') : null), const SizedBox(height: 16),
        TextFormField(controller: phone, enabled: !disabled, textDirection: TextDirection.ltr, keyboardType: TextInputType.phone, decoration: InputDecoration(labelText: bt(context, 'جوال العميل مع رمز الدولة')), validator: (s) => RegExp(r'^\+?[0-9]{9,15}$').hasMatch(s?.trim() ?? '') ? null : 'أدخل رقمًا صحيحًا مع رمز الدولة'), const SizedBox(height: 16),
        for (final line in lines) Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(line.name, style: Theme.of(context).textTheme.titleMedium), const SizedBox(height: 12),
          TextFormField(controller: line.quantity, enabled: !disabled, onChanged: (_) => setState(() {}), keyboardType: TextInputType.number, decoration: InputDecoration(labelText: bt(context, 'الكمية')), validator: (s) { final n = int.tryParse(s ?? ''); return n == null || n < 1 || n > 10000 ? bt(context, 'الكمية من 1 إلى 10000') : null; }), const SizedBox(height: 12),
          TextFormField(controller: line.price, enabled: !disabled, onChanged: (_) => setState(() {}), keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: '${bt(context, 'سعر الوحدة المتفق عليه')} (${config['currency']})'), validator: money),
          TextButton.icon(onPressed: disabled ? null : () => setState(() { lines.remove(line); line.dispose(); }), icon: const Icon(Icons.delete_outline), label: const BText('حذف المنتج')),
        ]))),
        OutlinedButton.icon(onPressed: disabled || lines.length >= 100 ? null : addProduct, icon: const Icon(Icons.add), label: const BText('إضافة منتج')), const SizedBox(height: 16),
        DropdownButtonFormField<String>(initialValue: payment, isExpanded: true, decoration: InputDecoration(labelText: bt(context, 'طريقة الدفع')), items: [const DropdownMenuItem(value: 'ONLINE', child: BText('دفع إلكتروني')), if (config['allowCod'] == true || payment == 'CASH') const DropdownMenuItem(value: 'CASH', child: BText('الدفع عند الاستلام'))], onChanged: disabled ? null : (v) => setState(() => payment = v!)), const SizedBox(height: 16),
        DropdownButtonFormField<String>(initialValue: delivery, isExpanded: true, decoration: InputDecoration(labelText: bt(context, 'طريقة التسليم')), items: [const DropdownMenuItem(value: 'MERCHANT_DELIVERY', child: BText('توصيل للعميل')), if (config['allowPickup'] == true || delivery == 'PICKUP') const DropdownMenuItem(value: 'PICKUP', child: BText('استلام من المتجر'))], onChanged: disabled ? null : (v) => setState(() => delivery = v!)), const SizedBox(height: 16),
        if (delivery != 'PICKUP') TextFormField(controller: fee, enabled: !disabled, onChanged: (_) => setState(() {}), keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: '${bt(context, 'رسوم التوصيل')} (${config['currency']})'), validator: money), const SizedBox(height: 16),
        TextFormField(controller: expiry, enabled: !disabled, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: bt(context, 'صلاحية الرابط بالساعات')), validator: (s) { final n = int.tryParse(s ?? ''); return n == null || n < 1 || n > 720 ? bt(context, 'من ساعة إلى 720 ساعة') : null; }), const SizedBox(height: 16),
        TextFormField(controller: notes, enabled: !disabled, maxLines: 3, maxLength: 1000, decoration: InputDecoration(labelText: bt(context, 'ملاحظات الطلب (اختياري)'))), const SizedBox(height: 16),
        BText('إجمالي العرض: $total ${config['currency']}', style: Theme.of(context).textTheme.titleLarge), const SizedBox(height: 16),
        if (error != null) Semantics(liveRegion: true, child: Padding(padding: const EdgeInsets.only(bottom: 16), child: BText(error!, style: TextStyle(color: Theme.of(context).colorScheme.error)))),
        FilledButton(onPressed: busy ? null : submit, child: BText(busy ? 'جارٍ الحفظ…' : uncertain ? 'إعادة التحقق من نفس الطلب' : 'حفظ العرض ومراجعة الرابط')),
      ]));
    })));
}

class _ProductPicker extends StatefulWidget {
  final BusinessController controller;
  const _ProductPicker({required this.controller});
  @override
  State<_ProductPicker> createState() => _ProductPickerState();
}
class _ProductPickerState extends State<_ProductPicker> {
  final query = TextEditingController();
  final items = <Map<String, dynamic>>[];
  bool busy = false, more = true;
  int page = 0;
  String? error;
  @override
  void initState() { super.initState(); load(reset: true); }
  @override
  void dispose() { query.dispose(); super.dispose(); }
  Future<void> load({bool reset = false}) async {
    if (busy) return;
    setState(() { busy = true; error = null; });
    try {
      final result = await widget.controller.read('sales/products', query: {'q': query.text.trim(), 'page': reset ? 1 : page + 1});
      if (!mounted) return;
      setState(() { if (reset) { items.clear(); page = 0; } items.addAll((result['items'] as List).map((e) => Map<String, dynamic>.from(e as Map))); page++; more = result['hasMore'] == true; });
    } catch (e) { if (mounted) setState(() => error = e.toString()); }
    finally { if (mounted) setState(() => busy = false); }
  }
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.all(20), child: Column(children: [
    TextField(controller: query, enabled: !busy, textInputAction: TextInputAction.search, onSubmitted: (_) => load(reset: true), decoration: InputDecoration(labelText: bt(context, 'ابحث عن منتج'), suffixIcon: IconButton(tooltip: bt(context, 'بحث المنتجات'), onPressed: busy ? null : () => load(reset: true), icon: const Icon(Icons.search)))), const SizedBox(height: 12),
    Expanded(child: ListView(children: [for (final item in items) ListTile(title: Text(item['name'] as String), subtitle: BText('السعر الأساسي: ${item['price']}'), onTap: () => Navigator.pop(context, item)),
      if (!busy && items.isEmpty && error == null) const BText('لا توجد منتجات مطابقة.'),
      if (error != null) ErrorPanel(message: error!, retry: () => load(reset: page == 0)),
      if (busy) const Center(child: CircularProgressIndicator()), if (more && !busy) TextButton(onPressed: load, child: const BText('عرض المزيد'))])),
  ]));
}

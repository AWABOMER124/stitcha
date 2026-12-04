import 'strings.dart';
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'app.dart' show ErrorPanel;
import 'controller.dart';
import 'models.dart';

String shipmentLabel(String status) => const {'REQUESTED': 'جارٍ إصدار الشحنة', 'ASSIGNED': 'تم تعيين المندوب', 'PICKED_UP': 'استلمت الشركة الشحنة', 'IN_TRANSIT': 'الشحنة في الطريق', 'OUT_FOR_DELIVERY': 'خرجت للتسليم', 'DELIVERED': 'تم التسليم', 'FAILED': 'تعذر التسليم', 'RETURNED': 'تم الإرجاع', 'CANCELLED': 'ملغاة'}[status] ?? status;
String actionLabel(String status) => const {'ACCEPTED': 'قبول الطلب', 'REJECTED': 'رفض الطلب', 'CANCELLED': 'إلغاء الطلب', 'PREPARING': 'بدء التجهيز', 'READY': 'جاهز للتسليم', 'OUT_FOR_DELIVERY': 'خرج للتوصيل', 'DELIVERED': 'تأكيد التسليم'}[status] ?? status;
String eventTime(BuildContext context, dynamic raw) {
 final time = DateTime.tryParse('$raw')?.toLocal();
 if (time == null) return '';
 final labels = MaterialLocalizations.of(context);
 return '${labels.formatCompactDate(time)} · ${labels.formatTimeOfDay(TimeOfDay.fromDateTime(time))}';
}

class OrderFulfillment extends StatefulWidget {
 final BusinessController controller;
 final String id;
 final VoidCallback? onStatusChanged;
 const OrderFulfillment({super.key, required this.controller, required this.id, this.onStatusChanged});
 @override
 State<OrderFulfillment> createState() => _OrderFulfillmentState();
}
class _OrderFulfillmentState extends State<OrderFulfillment> {
 late Future<Map<String, dynamic>> data;
 Timer? timer;
 bool busy = false, submitting = false;
 String? error;
 String? lastStatus;
 Future<Map<String, dynamic>> fetch() async {
  final result = await widget.controller.read('orders/${widget.id}/fulfillment');
  if (mounted) {
   final status = result['status'] as String?;
   if (lastStatus != null && status != lastStatus) WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted) widget.onStatusChanged?.call(); });
   lastStatus = status;
  }
  return result;
 }
 @override
 void initState() {
  super.initState(); data = fetch();
  timer = Timer.periodic(const Duration(seconds: 20), (_) {
   if (mounted && !busy && WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed) reload();
  });
 }
 @override
 void dispose() { timer?.cancel(); super.dispose(); }
 void reload() => setState(() { data = fetch(); });
 Future<void> change(Map<String, dynamic> current, String status) async {
  if (busy) return;
  setState(() { busy = true; error = null; });
  try {
   final confirm = await showDialog<bool>(context: context, builder: (context) => AlertDialog(
    title: BText('${actionLabel(status)}؟'), content: const BText('سيتم تحديث حالة الطلب في المتجر.'),
    actions: [TextButton(onPressed: () => Navigator.pop(context, false), child: const BText('رجوع')),
     FilledButton(onPressed: () => Navigator.pop(context, true), child: const BText('تأكيد'))]));
   if (confirm != true || !mounted) return;
   setState(() => submitting = true);
   await widget.controller.write('orders/${widget.id}/status', {'expectedStatus': current['status'], 'status': status});
   if (mounted) reload();
  } catch (e) { if (mounted) { setState(() => error = '$e\nحدّث الحالة قبل تكرار الإجراء.'); reload(); } }
  finally { if (mounted) setState(() { busy = false; submitting = false; }); }
 }
 Future<void> carriers() async {
  if (busy) return;
  setState(() { busy = true; submitting = true; error = null; });
  try {
   final result = await widget.controller.write('orders/${widget.id}/carriers', {});
   if (!mounted) return;
   final items = result['items'] as List;
   setState(() => submitting = false);
   if (items.isEmpty) { setState(() => error = 'لا توجد شركة مفعلة تغطي عنوان هذا الطلب. راجع ربط الشركات والعنوان.'); return; }
   final selected = await showModalBottomSheet<Map<String, dynamic>>(context: context, useSafeArea: true, isScrollControlled: true,
    builder: (context) => FractionallySizedBox(heightFactor: .7, child: ListView(padding: const EdgeInsets.all(20), children: [
     BText('اختيار شركة الشحن', style: Theme.of(context).textTheme.titleLarge), const SizedBox(height: 12),
     const BText('هذه تكلفة شركة الشحن على المتجر. مبلغ العميل يبقى حسب الطلب المتفق عليه.'), const SizedBox(height: 12),
     for (final raw in items) Card(child: ListTile(title: Text(raw['carrier'] as String), subtitle: BText('${raw['fee']} ${raw['currency']}'),
      trailing: const Icon(Icons.chevron_left), onTap: () => Navigator.pop(context, Map<String, dynamic>.from(raw as Map)))),
    ])));
   if (selected == null || !mounted) return;
   final confirm = await showDialog<bool>(context: context, builder: (context) => AlertDialog(
    title: const BText('إصدار شحنة لدى الشركة؟'), content: BText('${selected['carrier']}\nتكلفة الشحن: ${selected['fee']} ${selected['currency']}'),
    actions: [TextButton(onPressed: () => Navigator.pop(context, false), child: const BText('رجوع')),
     FilledButton(onPressed: () => Navigator.pop(context, true), child: const BText('إصدار الشحنة'))]));
   if (confirm != true || !mounted) return;
   setState(() => submitting = true);
   await widget.controller.write('orders/${widget.id}/shipment', {'quoteId': selected['quoteId']});
   if (mounted) reload();
  } catch (e) { if (mounted) { setState(() => error = '$e\nحدّث الحالة للتحقق من إصدار الشحنة قبل المحاولة مجددًا.'); reload(); } }
  finally { if (mounted) setState(() { busy = false; submitting = false; }); }
 }
 Future<void> printWaybill() async {
  if (busy) return;
  setState(() { busy = true; submitting = true; error = null; });
  try {
   final bytes = await widget.controller.download('orders/${widget.id}/waybill');
   if (!mounted) return;
   await const MethodChannel('shop.wassla.business/printing').invokeMethod<void>('printPdf', {'bytes': bytes});
  } on MissingPluginException { if (mounted) setState(() => error = 'طباعة البوليصة متاحة داخل تطبيق أندرويد.'); }
  catch (e) { if (mounted) setState(() => error = e is PlatformException ? e.message ?? 'تعذر فتح الطباعة.' : e.toString()); }
  finally { if (mounted) setState(() { busy = false; submitting = false; }); }
 }
 @override
 Widget build(BuildContext context) => Padding(padding: const EdgeInsets.only(top: 24), child: FutureBuilder<Map<String, dynamic>>(future: data, builder: (context, snapshot) {
  if (snapshot.hasError) return ErrorPanel(message: snapshot.error.toString(), retry: reload);
  if (!snapshot.hasData) return const Center(child: CircularProgressIndicator());
  final current = snapshot.data!, shipment = current['shipment'] as Map?;
  return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
   Row(children: [Expanded(child: BText('التجهيز والشحن', style: Theme.of(context).textTheme.titleLarge)), IconButton(tooltip: bt(context, 'تحديث الشحن والحالات'), onPressed: busy ? null : reload, icon: const Icon(Icons.refresh))]),
   BText(orderStatusLabel(current['status'] as String? ?? 'NEW')),
   if (current['paymentMethod'] != null) BText('الدفع: ${current['paymentMethod'] == 'CASH' ? 'عند الاستلام' : current['paymentStatus'] == 'COMPLETED' ? 'مؤكد' : 'بانتظار التأكيد'}'),
   if ((current['customerCity'] as String? ?? '').isNotEmpty) BText('${current['customerCity']} · ${current['customerDistrict'] ?? ''}'),
   if ((current['customerShortAddress'] as String? ?? '').isNotEmpty) BText('العنوان المختصر: ${current['customerShortAddress']}'),
   const SizedBox(height: 12),
   for (final status in current['actions'] as List? ?? []) Padding(padding: const EdgeInsets.only(bottom: 10), child:
    OutlinedButton(onPressed: busy ? null : () => change(current, status as String), child: Text(actionLabel(status as String)))),
   if (current['canChooseCarrier'] == true) FilledButton.icon(onPressed: busy ? null : carriers, icon: const Icon(Icons.local_shipping_outlined), label: const BText('اختيار شركة الشحن')),
   if (shipment != null) Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Text(shipment['carrier'] as String), const SizedBox(height: 8), BText(shipmentLabel(shipment['status'] as String)),
    const SizedBox(height: 8), Semantics(label: 'رقم الشحنة ${shipment['trackingCode']}', child: ExcludeSemantics(child:
     SelectableText('${shipment['trackingCode']}', textDirection: TextDirection.ltr, textAlign: TextAlign.right))),
    if (shipment['canPrint'] == true) OutlinedButton.icon(onPressed: busy ? null : printWaybill, icon: const Icon(Icons.print_outlined), label: const BText('طباعة بوليصة الشركة')),
    for (final event in shipment['events'] as List? ?? []) ListTile(dense: true, contentPadding: EdgeInsets.zero,
     title: BText(shipmentLabel(event['status'] as String)), subtitle: Text(eventTime(context, event['occurredAt']))),
   ]))),
   if (submitting) const Padding(padding: EdgeInsets.all(12), child: LinearProgressIndicator()),
   if (error != null) Semantics(liveRegion: true, child: BText(error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
   const SizedBox(height: 16), const BText('سجل حالات الطلب'),
   for (final event in current['history'] as List? ?? []) ListTile(dense: true, contentPadding: EdgeInsets.zero,
    title: BText(orderStatusLabel(event['status'] as String)), subtitle: Text(eventTime(context, event['createdAt']))),
  ]);
 }));
}

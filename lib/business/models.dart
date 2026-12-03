class WorkContext {
  final String id, name, role, kind;
  final List<String> permissions;
  const WorkContext({required this.id, required this.name, required this.role,
    required this.kind, required this.permissions});
  factory WorkContext.fromJson(Map<String, dynamic> j) => WorkContext(
    id: j['id'] as String, name: j['name'] as String, role: j['role'] as String,
    kind: j['kind'] as String,
    permissions: (j['permissions'] as List).cast<String>());
  bool get platform => kind == 'platform';
  bool can(String permission) => (!platform && role == 'MERCHANT_OWNER') || permissions.contains(permission);
}

class BusinessProfile {
  final String name;
  final List<WorkContext> contexts;
  const BusinessProfile(this.name, this.contexts);
  factory BusinessProfile.fromJson(Map<String, dynamic> j) => BusinessProfile(
    (j['user'] as Map)['name'] as String,
    (j['contexts'] as List).map((v) => WorkContext.fromJson(Map<String, dynamic>.from(v as Map))).toList());
}

String orderStatusLabel(String status) => const {
  'NEW': 'جديد', 'ACCEPTED': 'مقبول', 'PREPARING': 'قيد التجهيز', 'READY': 'جاهز',
  'OUT_FOR_DELIVERY': 'خرج للتوصيل', 'DELIVERED': 'تم التسليم',
  'CANCELLED': 'ملغي', 'REJECTED': 'مرفوض', 'RETURNED': 'مرتجع',
}[status] ?? 'قيد المتابعة';

class BusinessFailure implements Exception {
  final String message;
  final int? status;
  const BusinessFailure(this.message, [this.status]);
  @override
  String toString() => message;
}

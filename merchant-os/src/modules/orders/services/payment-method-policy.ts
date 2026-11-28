export function checkoutStarted(metadata: unknown) {
  return Boolean(metadata && typeof metadata === 'object' && !Array.isArray(metadata)
    && ('onlineCheckoutStartedAt' in metadata || 'checkoutSessionId' in metadata || 'attemptId' in metadata));
}

export function paymentMethodChangeReason(order: {
  status: string; paymentMethod: string;
  platformShipment?: unknown; delivery?: { providerReference?: string | null } | null;
  payment?: { status: string; method: string; transactionRef?: string | null; paidAt?: unknown; metadata?: unknown; manualProof?: unknown } | null;
}, hasProviderAttempt = false): string | null {
  if (order.status !== 'NEW') return 'تغيير طريقة الدفع متاح للطلب الجديد فقط، قبل قبوله.';
  if (!['CASH', 'ONLINE'].includes(order.paymentMethod) || !order.payment || !['CASH', 'ONLINE'].includes(order.payment.method)) return 'طريقة الدفع الحالية تحتاج مراجعة مالية ولا يمكن تحويلها من هنا.';
  if (order.payment.status !== 'PENDING' || order.payment.paidAt) return 'لا يمكن تغيير طريقة الدفع بعد التحصيل أو معالجة نتيجة الدفع.';
  if (order.platformShipment || order.delivery?.providerReference) return 'لا يمكن تغيير طريقة الدفع بعد إنشاء الشحنة.';
  if (hasProviderAttempt || order.payment.transactionRef || order.payment.manualProof || checkoutStarted(order.payment.metadata)) return 'بدأت محاولة دفع لهذا الطلب. راجع نتيجتها قبل تغيير طريقة الدفع.';
  return null;
}

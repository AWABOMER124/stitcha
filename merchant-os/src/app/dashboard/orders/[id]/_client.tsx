"use client";

import { useState, useTransition } from "react";
import { advanceOrderStatusAction } from "@/modules/fulfillment/actions";
import {
  STATUS_TRANSITIONS,
  TERMINAL_STATUSES,
} from "@/modules/fulfillment/types";
import type { ActiveOrder, OrderStatus } from "@/modules/fulfillment/types";
import { useRouter } from "next/navigation";
import { useLocale } from "@/lib/i18n/context";
import { ExternalImage } from "@/components/external-image";
import { reviewOrderPaymentAction } from "@/modules/store-payments/actions";
import {
  acceptMerchantDeliveryQuoteAction,
  requestMerchantDeliveryQuotesAction,
} from "@/modules/delivery-partners/actions";
import { createInvoiceAction } from "@/modules/invoices/actions";
import { editOrderAction, prepareOrderPaymentLinkAction } from "@/modules/orders/actions";
import { paymentMethodChangeReason } from '@/modules/orders/services/payment-method-policy';
import { DeliveryAddressFields } from "@/components/orders/delivery-address-fields";

type DeliveryQuoteOption = {
  id: string;
  fee: number | string;
  currency: string;
  etaMinutesMin: number | null;
  etaMinutesMax: number | null;
  expiresAt: string | Date;
  partner: { name: string; rating: number | string; supportsCod: boolean };
};

const STATUS_COLORS: Record<string, string> = {
  NEW: "bg-blue-100 text-blue-700",
  ACCEPTED: "bg-indigo-100 text-indigo-700",
  PREPARING: "bg-amber-100 text-amber-700",
  READY: "bg-emerald-100 text-emerald-700",
  OUT_FOR_DELIVERY: "bg-purple-100 text-purple-700",
  DELIVERED: "bg-green-100 text-green-700",
  CANCELLED: "bg-red-100 text-red-700",
  REJECTED: "bg-stone-100 text-stone-600",
};

function StatusTimeline({
  history,
}: {
  history: ActiveOrder["statusHistory"];
}) {
  const { dict, locale } = useLocale();
  const statusLabel = dict.ordersPage.statusLabel;
  const dateLocale = locale === "ar" ? "ar-SD" : "en-US";
  return (
    <div className="space-y-3">
      {[...history].reverse().map((entry, i) => (
        <div key={entry.id} className="flex items-start gap-3">
          <div className="flex flex-col items-center">
            <div
              className={`h-3 w-3 rounded-full border-2 ${i === 0 ? "border-[var(--primary)] bg-[var(--primary)]" : "border-[var(--border)] bg-[var(--card)]"}`}
            />
            {i < history.length - 1 && (
              <div
                className="mt-1 h-full w-px bg-[var(--border)]"
                style={{ minHeight: "24px" }}
              />
            )}
          </div>
          <div className="pb-4 min-w-0">
            <p className="text-sm font-semibold text-[var(--foreground)]">
              {statusLabel[entry.status as keyof typeof statusLabel] ??
                entry.status}
            </p>
            {entry.note && (
              <p className="text-xs text-[var(--muted-foreground)]">
                {entry.note}
              </p>
            )}
            <p className="text-[11px] text-[var(--muted-foreground)]">
              {new Date(entry.createdAt).toLocaleString(dateLocale, {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

export function OrderDetailClient({
  order: initialOrder,
  platformDeliveryEnabled,
  country = 'SD',
  currency = 'SDG',
  onlineReady = false,
  hasProviderAttempt = false,
}: {
  order: ActiveOrder;
  platformDeliveryEnabled: boolean;
  country?: string;
  currency?: string;
  onlineReady?: boolean;
  hasProviderAttempt?: boolean;
}) {
  const { dict, locale } = useLocale();
  const t = dict.orderDetailPage;
  const ot = dict.ordersPage;
  const ft = dict.fulfillmentPage;
  const dateLocale = locale === "ar" ? "ar-SD" : "en-US";
  const [order, setOrder] = useState(initialOrder);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [paymentReason, setPaymentReason] = useState("");
  const [deliveryQuotes, setDeliveryQuotes] = useState<DeliveryQuoteOption[]>(
    [],
  );
  const [editing, setEditing] = useState(false);
  const [paymentLink, setPaymentLink] = useState<{ url: string; phone: string; message: string } | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const methodBlocked = paymentMethodChangeReason(order, hasProviderAttempt);
  const [addressEditVersion, setAddressEditVersion] = useState(0);
  const router = useRouter();

  const status = order.status as OrderStatus;
  const isTerminal = TERMINAL_STATUSES.includes(status);
  const nextStatuses = STATUS_TRANSITIONS[status] ?? [];
  const primaryNext = nextStatuses[0] as OrderStatus | undefined;
  const cancelNext = nextStatuses[1] as OrderStatus | undefined;
  const nextLabel =
    ft.nextStatusLabel[status as keyof typeof ft.nextStatusLabel];

  async function handleAdvance(newStatus: OrderStatus) {
    setError(null);
    startTransition(async () => {
      const result = await advanceOrderStatusAction(order.id, {
        status: newStatus,
      });
      if (result.success) {
        setOrder(result.data);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  function handlePaymentReview(decision: "VERIFY" | "REJECT") {
    if (!order.payment) return;
    setError(null);
    startTransition(async () => {
      const result = await reviewOrderPaymentAction({
        paymentId: order.payment!.id,
        orderId: order.id,
        decision,
        reason: paymentReason,
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setOrder((previous) =>
        previous.payment?.manualProof
          ? {
              ...previous,
              payment: {
                ...previous.payment,
                status: decision === "VERIFY" ? "COMPLETED" : "FAILED",
                manualProof: {
                  ...previous.payment.manualProof,
                  status: decision === "VERIFY" ? "VERIFIED" : "REJECTED",
                  rejectionReason: decision === "REJECT" ? paymentReason : null,
                },
              },
            }
          : previous,
      );
      router.refresh();
    });
  }

  function requestDeliveryQuotes() {
    setError(null);
    startTransition(async () => {
      const result = await requestMerchantDeliveryQuotesAction(order.id);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setDeliveryQuotes(result.data as DeliveryQuoteOption[]);
      if (result.data.length === 0)
        setError(
          locale === "ar"
            ? "لا توجد شركة تغطي هذا الموقع حالياً."
            : "No delivery partner currently covers this location.",
        );
    });
  }

  function acceptDeliveryQuote(quoteId: string) {
    setError(null);
    startTransition(async () => {
      const result = await acceptMerchantDeliveryQuoteAction(order.id, quoteId);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setDeliveryQuotes([]);
      router.refresh();
    });
  }

  function openInvoice() {
    if (order.invoice) {
      router.push(`/dashboard/invoices/${order.invoice.id}`);
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await createInvoiceAction(order.id);
      if (!result.success) {
        setError(result.error);
        return;
      }
      router.push(`/dashboard/invoices/${result.data.id}`);
    });
  }

  function saveOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setError(null);
    startTransition(async () => {
      const result = await editOrderAction(order.id, values);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setEditing(false);
      router.refresh();
    });
  }

  function preparePaymentLink() {
    setError(null);
    startTransition(async () => {
      const result = await prepareOrderPaymentLinkAction(order.id);
      if (!result.success) { setError(result.error);return; }
      const data = result.data;
      setPaymentLink({ url: data.url, phone: (data.customerPhone || '').replace(/\D/g, ''), message: `مرحبًا ${data.customerName}، طلبك من ${data.storeName} بقيمة ${data.total.toFixed(2)} ${data.currency}. راجع التفاصيل وأكمل الدفع: ${data.url}` });
    });
  }

  const snapshot = (item: ActiveOrder["items"][0]) =>
    item.productSnapshot as { name?: string; image?: string };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-black text-[var(--foreground)]">
              {t.orderNumberPrefix}
              {order.orderNumber}
            </h1>
            <span
              className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold ${STATUS_COLORS[status] ?? "bg-gray-100 text-gray-700"}`}
            >
              {ot.statusLabel[status as keyof typeof ot.statusLabel] ?? status}
            </span>
          </div>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            {new Date(order.createdAt).toLocaleString(dateLocale, {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
        </div>

        {/* Status actions */}
        <div className="flex items-center gap-2">
          {!isTerminal && (
            <button
              disabled={isPending}
              onClick={() => { setAddressEditVersion(0); setError(null); setEditing(true); }}
              className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-bold"
            >
              {locale === "ar" ? "تعديل الطلب" : "Edit order"}
            </button>
          )}
          <button
            disabled={isPending}
            onClick={openInvoice}
            className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-bold text-[var(--foreground)] disabled:opacity-50"
          >
            {order.invoice ? "عرض الفاتورة" : "إنشاء فاتورة"}
          </button>
          {!isTerminal && (
            <>
              {cancelNext && (
                <button
                  disabled={isPending}
                  onClick={() => handleAdvance(cancelNext)}
                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-100 disabled:opacity-50 transition-colors"
                >
                  {cancelNext === "CANCELLED" ? t.cancelOrder : t.rejectOrder}
                </button>
              )}
              {primaryNext && nextLabel && (
                <button
                  disabled={isPending}
                  onClick={() => handleAdvance(primaryNext)}
                  className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  {isPending ? "..." : nextLabel}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          dir={locale === "ar" ? "rtl" : "ltr"}
        >
          <button
            aria-label="Close"
            className="absolute inset-0 bg-black/50"
            onClick={() => setEditing(false)}
          />
          <form
            onSubmit={saveOrder}
            data-action-guard="off"
            className="relative max-h-[90dvh] w-full max-w-xl overflow-y-auto space-y-4 rounded-3xl bg-[var(--card)] p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-black">
                  {locale === "ar"
                    ? "تعديل بيانات الطلب"
                    : "Edit order details"}
                </h2>
                <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                  {locale === "ar"
                    ? "متاح قبل بدء التوصيل، وكل تعديل يُسجل في سجل الطلب."
                    : "Available before delivery starts; edits are audited."}
                </p>
              </div>
              <button type="button" onClick={() => setEditing(false)}>
                ✕
              </button>
            </div>
            {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <EditField
                name="customerName"
                label={locale === "ar" ? "اسم العميل" : "Customer name"}
                value={order.customerName ?? order.customer?.name ?? ""}
              />
              <EditField
                name="customerPhone"
                label={locale === "ar" ? "الهاتف" : "Phone"}
                value={order.customerPhone ?? order.customer?.phone ?? ""}
              />
            </div>
            <EditField
              name="customerAddress"
              label={locale === "ar" ? "عنوان التوصيل" : "Delivery address"}
              value={order.customerAddress ?? ""}
              onChange={() => setAddressEditVersion(version => version + 1)}
            />
            <DeliveryAddressFields country={country} locale={locale} initialState={order.delivery?.state ?? ''} initialCity={order.delivery?.city ?? ''} initialDistrict={order.delivery?.area ?? ''} initialDescription={order.delivery?.notes ?? ''} required={order.deliveryMethod !== 'PICKUP' && !order.platformShipment} onLocationChange={() => setAddressEditVersion(version => version + 1)} />
            <div className="grid gap-3 sm:grid-cols-2" key={String(addressEditVersion)}>
              <EditField name="deliveryLat" type="number" label={locale === 'ar' ? 'خط عرض التوصيل (اختياري)' : 'Delivery latitude'} value={addressEditVersion > 0 ? '' : String(order.delivery?.lat ?? '')} />
              <EditField name="deliveryLng" type="number" label={locale === 'ar' ? 'خط طول التوصيل (اختياري)' : 'Delivery longitude'} value={addressEditVersion > 0 ? '' : String(order.delivery?.lng ?? '')} />
            </div>
            <p className="text-xs text-[var(--muted-foreground)]">{locale === 'ar' ? 'عند تغيير المدينة أو الحي أو العنوان، حدّث الإحداثيات أو اتركها فارغة لإعادة تحديد الموقع قبل طلب عروض الشحن.' : 'When the address changes, update the coordinates or leave them blank until the delivery location is verified again.'}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <EditField
                name="deliveryFee"
                type="number"
                label={locale === "ar" ? "رسوم التوصيل" : "Delivery fee"}
                value={String(Number(order.deliveryFee))}
              />
              <EditField
                name="notes"
                label={locale === "ar" ? "ملاحظة العميل" : "Customer note"}
                value={order.notes ?? ""}
              />
            </div>
            <label className="block text-sm font-bold">{locale === 'ar' ? 'طريقة الدفع' : 'Payment method'}
              <select name="paymentMethod" defaultValue={order.paymentMethod} disabled={Boolean(methodBlocked) || isPending} className="mt-2 min-h-12 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 py-3 text-base">
                <option value="CASH">{locale === 'ar' ? 'الدفع عند الاستلام' : 'Cash on delivery'}</option>
                <option value="ONLINE" disabled={!onlineReady && order.paymentMethod !== 'ONLINE'}>{locale === 'ar' ? 'الدفع الإلكتروني' : 'Online payment'}</option>
                {!['CASH', 'ONLINE'].includes(order.paymentMethod) && <option value={order.paymentMethod}>{order.paymentMethod === 'MANUAL_TRANSFER' ? 'تحويل بنكي' : order.paymentMethod === 'WALLET' ? 'محفظة' : 'بطاقة'}</option>}
              </select>
            </label>
            <p className="text-xs leading-6 text-[var(--muted-foreground)]">{methodBlocked || (!onlineReady ? 'الدفع الإلكتروني يحتاج تفعيل بوابة المتجر واستكمال التوثيق.' : 'يمكن التغيير قبل قبول الطلب وبدء الدفع أو إنشاء شحنة. اختيار الدفع الإلكتروني يوقف التجهيز حتى تأكيد السداد.')}</p>
            <label className="block text-sm font-bold">
              {locale === "ar" ? "ملاحظة داخلية" : "Internal note"}
              <textarea
                name="internalNotes"
                defaultValue={order.internalNotes ?? ""}
                rows={3}
                className="mt-2 w-full rounded-xl border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
            <button
              disabled={isPending}
              className="w-full rounded-xl bg-[var(--primary)] px-4 py-3 font-bold text-white disabled:opacity-50"
            >
              {isPending
                ? "…"
                : locale === "ar"
                  ? "حفظ التعديلات"
                  : "Save changes"}
            </button>
          </form>
        </div>
      )}

      {order.status === 'NEW' && order.paymentMethod === 'ONLINE' && order.payment?.status === 'PENDING' && <section className="space-y-3 rounded-2xl border bg-[var(--card)] p-4 sm:p-5" aria-label="إرسال رابط الدفع"><h2 className="font-black">رابط الدفع للعميل</h2><p className="text-sm leading-7 text-[var(--muted-foreground)]">جهّز الرابط، ثم شاركه مع العميل على واتساب ليكمل دفع نفس الطلب. لا ينشأ طلب جديد ولا يُخصم المخزون مرة أخرى.</p><button disabled={isPending || !onlineReady} onClick={preparePaymentLink} className="min-h-12 w-full rounded-xl bg-teal-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50 sm:w-auto">{isPending ? 'جارٍ تجهيز الرابط…' : 'تجهيز رابط الدفع'}</button>{!onlineReady && <p className="text-sm text-amber-700">أكمل إعدادات الدفع والتوثيق لإتاحة الرابط الإلكتروني.</p>}{paymentLink && <div className="grid gap-2 sm:grid-cols-3"><a href={`https://wa.me/${paymentLink.phone}?text=${encodeURIComponent(paymentLink.message)}`} target="_blank" rel="noopener noreferrer" className="flex min-h-12 items-center justify-center rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white">مشاركة واتساب</a><button onClick={async () => { try { await navigator.clipboard.writeText(paymentLink.url);setLinkCopied(true); } catch { setError('تعذر النسخ. افتح معاينة الرابط وانسخ عنوانه.'); } }} className="min-h-12 rounded-xl border px-4 py-3 text-sm">{linkCopied ? 'تم نسخ الرابط' : 'نسخ الرابط'}</button><a href={paymentLink.url} target="_blank" rel="noopener noreferrer" className="flex min-h-12 items-center justify-center rounded-xl border px-4 py-3 text-sm">معاينة رابط العميل</a></div>}</section>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Main content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Order items */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--card)]">
            <div className="border-b border-[var(--border)] px-5 py-4">
              <h2 className="font-semibold text-[var(--foreground)]">
                {t.itemsTitle}
              </h2>
            </div>
            <div className="divide-y divide-[var(--border)]">
              {order.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between px-5 py-3 gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-[var(--muted)] text-sm">
                      {snapshot(item).image ? (
                        <ExternalImage
                          src={snapshot(item).image!}
                          alt={snapshot(item).name ?? t.unknownProduct}
                          width={36}
                          height={36}
                          className="h-9 w-9 rounded-lg object-cover"
                        />
                      ) : (
                        "🍽"
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--foreground)] truncate">
                        {snapshot(item).name ?? t.unknownProduct}
                      </p>
                      {item.notes && (
                        <p className="text-xs text-[var(--muted-foreground)]">
                          {t.noteLabel} {item.notes}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-4 flex-shrink-0 text-sm">
                    <span className="text-[var(--muted-foreground)]">
                      ×{item.quantity}
                    </span>
                    <span className="font-semibold text-[var(--foreground)] tabular-nums">
                      {Number(item.unitPrice).toLocaleString()} {currency}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            {/* Totals */}
            <div className="border-t border-[var(--border)] px-5 py-4 space-y-1.5">
              {[
                { label: t.subtotal, value: Number(order.subtotal) },
                { label: t.deliveryFee, value: Number(order.deliveryFee) },
                { label: t.discount, value: -Number(order.discount) },
                { label: t.tax, value: Number(order.tax) },
              ].map(({ label, value }) =>
                value !== 0 ? (
                  <div key={label} className="flex justify-between text-sm">
                    <span className="text-[var(--muted-foreground)]">
                      {label}
                    </span>
                    <span className="tabular-nums text-[var(--foreground)]">
                      {value.toLocaleString()} {currency}
                    </span>
                  </div>
                ) : null,
              )}
              <div className="flex justify-between border-t border-[var(--border)] pt-2 text-base font-black">
                <span className="text-[var(--foreground)]">{t.total}</span>
                <span className="text-[var(--primary)] tabular-nums">
                  {Number(order.total).toLocaleString()} {currency}
                </span>
              </div>
            </div>
          </div>

          {/* Status timeline */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
            <h2 className="mb-4 font-semibold text-[var(--foreground)]">
              {t.statusHistoryTitle}
            </h2>
            <StatusTimeline history={order.statusHistory} />
          </div>
        </div>

        {/* Sidebar info */}
        <div className="space-y-4">
          {/* Customer */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
            <h2 className="mb-3 text-sm font-semibold text-[var(--foreground)]">
              {t.customerInfoTitle}
            </h2>
            <div className="space-y-2 text-sm">
              <p className="font-medium text-[var(--foreground)]">
                {order.customerName ?? order.customer?.name ?? "—"}
              </p>
              {(order.customerPhone ?? order.customer?.phone) && (
                <a
                  href={`tel:${order.customerPhone ?? order.customer?.phone}`}
                  className="flex items-center gap-1.5 text-[var(--primary)] hover:underline"
                >
                  📞 {order.customerPhone ?? order.customer?.phone}
                </a>
              )}
              {order.customerAddress && (
                <p className="text-[var(--muted-foreground)] text-xs leading-relaxed">
                  📍 {order.customerAddress}
                </p>
              )}
              <p className="text-xs text-[var(--muted-foreground)]">{locale === 'ar' ? 'الولاية' : 'State'}: {order.delivery?.state || '—'} · {locale === 'ar' ? 'المدينة' : 'City'}: {order.delivery?.city || '—'} · {locale === 'ar' ? 'الحي' : 'District'}: {order.delivery?.area || '—'}</p>
              {order.delivery?.notes && <p className="whitespace-pre-wrap text-xs text-[var(--muted-foreground)]">{locale === 'ar' ? 'وصف العنوان' : 'Address description'}: {order.delivery.notes}</p>}
            </div>
          </div>

          {/* Delivery & Payment */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              {t.deliveryPaymentTitle}
            </h2>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--muted-foreground)]">
                  {t.deliveryMethodLabel}
                </span>
                <span className="font-medium text-[var(--foreground)]">
                  {t.deliveryMethods[
                    order.deliveryMethod as keyof typeof t.deliveryMethods
                  ] ?? order.deliveryMethod}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--muted-foreground)]">
                  {t.paymentMethodLabel}
                </span>
                <span className="font-medium text-[var(--foreground)]">
                  {t.paymentMethods[
                    order.paymentMethod as keyof typeof t.paymentMethods
                  ] ?? order.paymentMethod}
                </span>
              </div>
              {order.branch && (
                <div className="flex justify-between">
                  <span className="text-[var(--muted-foreground)]">
                    {t.branchLabel}
                  </span>
                  <span className="font-medium text-[var(--foreground)]">
                    {order.branch.name}
                  </span>
                </div>
              )}
            </div>
            {order.payment?.manualProof && (
              <div className="border-t border-[var(--border)] pt-3 space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-[var(--muted-foreground)]">
                    حالة إشعار التحويل
                  </span>
                  <strong>{order.payment.manualProof.status}</strong>
                </div>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {order.payment.manualProof.accountLabel} ·{" "}
                  {order.payment.manualProof.transactionRef}
                </p>
                <a
                  href={`/api/order-payments/${order.payment.id}/proof`}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded-lg border border-[var(--border)] px-3 py-2 text-center text-sm font-semibold"
                >
                  عرض الإشعار الخاص
                </a>
                {order.payment.manualProof.status === "PENDING" && (
                  <div className="space-y-2">
                    <button
                      disabled={isPending}
                      onClick={() => handlePaymentReview("VERIFY")}
                      className="w-full rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
                    >
                      مطابقة التحويل
                    </button>
                    <div className="flex gap-2">
                      <input
                        value={paymentReason}
                        onChange={(event) =>
                          setPaymentReason(event.target.value)
                        }
                        maxLength={500}
                        placeholder="سبب الرفض"
                        className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
                      />
                      <button
                        disabled={isPending || !paymentReason.trim()}
                        onClick={() => handlePaymentReview("REJECT")}
                        className="rounded-lg bg-red-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
                      >
                        رفض
                      </button>
                    </div>
                  </div>
                )}
                {order.payment.manualProof.rejectionReason && (
                  <p className="rounded-lg bg-red-50 p-2 text-xs text-red-700">
                    {order.payment.manualProof.rejectionReason}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Platform delivery */}
          {order.deliveryMethod !== "PICKUP" && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[var(--foreground)]">
                {locale === "ar" ? "توصيل وصلة" : "Wasla delivery"}
              </h2>
              {order.platformShipment ? (
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-[var(--muted-foreground)]">
                      {locale === "ar" ? "الشركة" : "Partner"}
                    </span>
                    <strong>{order.platformShipment.partner.name}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--muted-foreground)]">
                      {locale === "ar" ? "الحالة" : "Status"}
                    </span>
                    <strong>{order.platformShipment.status}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--muted-foreground)]">
                      {locale === "ar" ? "رقم التتبع" : "Tracking code"}
                    </span>
                    <span className="font-mono font-semibold">
                      {order.platformShipment.trackingCode}
                    </span>
                  </div>
                  {order.platformShipment.courier && (
                    <div className="rounded-lg bg-[var(--muted)]/40 p-3">
                      <strong className="block">
                        {order.platformShipment.courier.name}
                      </strong>
                      <a
                        href={`tel:${order.platformShipment.courier.phone}`}
                        className="text-[var(--primary)]"
                      >
                        {order.platformShipment.courier.phone}
                      </a>
                    </div>
                  )}
                  {order.platformShipment.codCollection && (
                    <div className="flex justify-between">
                      <span className="text-[var(--muted-foreground)]">
                        COD
                      </span>
                      <strong>
                        {order.platformShipment.codCollection.status} ·{" "}
                        {Number(
                          order.platformShipment.codCollection.expectedAmount,
                        ).toLocaleString()}{" "}
                        {order.platformShipment.codCollection.currency}
                      </strong>
                    </div>
                  )}
                </div>
              ) : !platformDeliveryEnabled ? (
                <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
                  {locale === "ar"
                    ? "الخدمة جاهزة تقنياً لكنها متوقفة لحين اعتماد شركات التوصيل والأسعار في الإنتاج."
                    : "Technically ready, but disabled until production partners and pricing are approved."}
                </p>
              ) : !order.delivery?.city?.trim() || !order.delivery?.area?.trim() || !(order.delivery?.address || order.customerAddress)?.trim() ? (
                <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
                  {locale === "ar"
                    ? "أكمل المدينة والحي والعنوان التفصيلي لطلب عرض توصيل. الموقع على الخريطة اختياري."
                    : "Complete the city, district and delivery address. Map location is optional."}
                </p>
              ) : order.paymentMethod !== "CASH" && !(country === 'SA' && order.payment?.status === 'COMPLETED') ? (
                <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
                  {locale === "ar"
                    ? "أكمل الدفع قبل الشحن، أو اختر الدفع عند الاستلام."
                    : "Complete payment before shipping, or use cash on delivery."}
                </p>
              ) : (
                <div className="space-y-3">
                  {country === 'SA' && <p className="rounded-lg bg-blue-50 p-3 text-xs leading-6 text-blue-950">{locale === 'ar' ? 'الشحن 20 ريال على المتجر، والتحصيل النقدي 2% من قيمة البضاعة بعد الخصم فقط. اختيار الشركة لا يغيّر إجمالي فاتورة العميل.' : 'Shipping costs the store SAR 20; COD adds 2% of discounted goods only. Selecting a carrier does not change the customer invoice.'}</p>}
                  <button
                    type="button"
                    onClick={requestDeliveryQuotes}
                    disabled={isPending}
                    className="w-full rounded-lg bg-[var(--primary)] px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
                  >
                    {isPending
                      ? "..."
                      : locale === "ar"
                        ? "طلب عروض التوصيل"
                        : "Request delivery quotes"}
                  </button>
                  {deliveryQuotes.map((quote) => (
                    <div
                      key={quote.id}
                      className="rounded-lg border border-[var(--border)] p-3 text-sm"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <strong className="block">
                            {quote.partner.name}
                          </strong>
                          <span className="text-xs text-[var(--muted-foreground)]">
                            {quote.etaMinutesMin != null
                              ? `${quote.etaMinutesMin}–${quote.etaMinutesMax ?? quote.etaMinutesMin} ${locale === "ar" ? "دقيقة" : "min"}`
                              : locale === "ar"
                                ? "المدة تؤكدها الشركة"
                                : "ETA confirmed by partner"}
                          </span>
                        </div>
                        <strong>
                          {Number(quote.fee).toLocaleString()} {quote.currency}
                        </strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => acceptDeliveryQuote(quote.id)}
                        disabled={isPending}
                        className="mt-3 w-full rounded-lg border border-[var(--primary)] px-3 py-2 text-xs font-bold text-[var(--primary)] disabled:opacity-50"
                      >
                        {locale === "ar" ? "اختيار هذا العرض" : "Select quote"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Notes */}
          {(order.notes || order.internalNotes) && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 space-y-2">
              <h2 className="text-sm font-semibold text-[var(--foreground)]">
                {t.notesTitle}
              </h2>
              {order.notes && (
                <p className="text-sm text-[var(--muted-foreground)]">
                  <span className="font-medium text-[var(--foreground)]">
                    {t.customerNotePrefix}{" "}
                  </span>
                  {order.notes}
                </p>
              )}
              {order.internalNotes && (
                <p className="text-sm text-[var(--muted-foreground)]">
                  <span className="font-medium text-[var(--foreground)]">
                    {t.internalNotePrefix}{" "}
                  </span>
                  {order.internalNotes}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function EditField({
  name,
  label,
  value,
  type = "text",
  onChange,
}: {
  name: string;
  label: string;
  value: string;
  type?: string;
  onChange?: () => void;
}) {
  return (
    <label className="block text-sm font-bold">
      {label}
      <input
        name={name}
        type={type}
        step={type === "number" ? (name === 'deliveryLat' || name === 'deliveryLng' ? '0.000001' : '0.01') : undefined}
        onChange={onChange}
        required={["customerName", "customerPhone", "deliveryFee"].includes(
          name,
        )}
        defaultValue={value}
        className="mt-2 w-full rounded-xl border border-[var(--border)] bg-transparent px-3 py-2"
      />
    </label>
  );
}

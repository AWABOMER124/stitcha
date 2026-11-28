import { notFound } from 'next/navigation';
import prisma from '@/lib/db/prisma';
import { OrderPaymentButton } from './button';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'إتمام دفع الطلب | وصلة', robots: { index: false, follow: false }, referrer: 'no-referrer' as const };
export default async function OrderPaymentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;if (!/^[a-f0-9]{64}$/.test(token)) notFound();
  const order = await prisma.order.findUnique({ where: { paymentLinkToken: token }, include: { payment: true, items: true, merchant: { select: { name: true, status: true, currency: true } } } });
  if (!order) notFound();
  const paid = order.payment?.status === 'COMPLETED';
  const available = order.merchant.status === 'ACTIVE' && !['CANCELLED', 'REJECTED'].includes(order.status) && order.paymentMethod === 'ONLINE' && order.payment?.method === 'ONLINE' && (paid || order.status === 'NEW' && order.payment.status === 'PENDING');
  const money = (v: unknown) => new Intl.NumberFormat('ar-SA', { style: 'currency', currency: order.merchant.currency }).format(Number(v));
  return <main dir="rtl" className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900"><div className="mx-auto max-w-xl"><p className="mb-6 text-lg font-black">{order.merchant.name} · عبر وصلة</p><section className="rounded-3xl border bg-white p-5 shadow-sm sm:p-8"><h1 className="text-2xl font-black">{!available ? 'هذا الطلب غير متاح للدفع حاليًا' : paid ? 'تم الدفع بنجاح' : 'أكمل دفع طلبك'}</h1><p className="mt-3 text-sm text-slate-500">رقم الطلب: {order.orderNumber}</p>{available ? <><p className="mt-4 text-sm">مرحبًا {order.customerName}، هذه تفاصيل طلبك بالمبلغ المتفق عليه.</p><ul className="mt-6 divide-y">{order.items.map(item => <li key={item.id} className="flex justify-between gap-3 py-4 text-sm"><span>{String((item.productSnapshot as { name?: string })?.name || 'منتج')} × {item.quantity}</span><strong>{money(item.total)}</strong></li>)}</ul><dl className="mt-3 space-y-3 text-sm"><div className="flex justify-between"><dt>المنتجات</dt><dd>{money(order.subtotal)}</dd></div>{Number(order.discount) > 0 && <div className="flex justify-between"><dt>الخصم</dt><dd>− {money(order.discount)}</dd></div>}{Number(order.tax) > 0 && <div className="flex justify-between"><dt>الضريبة</dt><dd>{money(order.tax)}</dd></div>}<div className="flex justify-between"><dt>التوصيل</dt><dd>{money(order.deliveryFee)}</dd></div><div className="flex justify-between border-t pt-4 text-xl font-black"><dt>الإجمالي النهائي</dt><dd>{money(order.total)}</dd></div></dl>{paid ? <p className="mt-6 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">وصل تأكيد السداد من بوابة الدفع. سيتابع المتجر تجهيز طلبك.</p> : <OrderPaymentButton token={token} />}</> : <p className="mt-5 text-sm leading-7">تواصل مع موظف المبيعات لمراجعة حالة الطلب وطريقة الدفع.</p>}</section></div></main>;
}

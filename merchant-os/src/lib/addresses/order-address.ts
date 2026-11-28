import { z } from 'zod';
import { SUDAN_STATES } from '@/lib/geography/sudan';
import { SAUDI_REGIONS, saudiRegionForCity, canonicalSaudiRegion } from '@/lib/geography/saudi';
import { normalizePlace, stateForCity } from '@/lib/geography/regional-coverage';

const optionalText = (max: number) => z.preprocess(value => typeof value === 'string' ? value.trim() || undefined : value == null ? undefined : value,
  z.string().trim().max(max).refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value), 'نص العنوان غير صالح').optional());
export const shortAddressSchema = z.preprocess(value => typeof value === 'string' ? value.replace(/\s/g, '').toUpperCase().replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632)) || undefined : value == null ? undefined : value,
  z.string().regex(/^[A-Z]{4}[0-9]{4}$/, 'العنوان المختصر يتكون من 4 أحرف إنجليزية و4 أرقام، مثل RYSA1654.').optional());
export const orderAddressFields = {
  customerShortAddress: shortAddressSchema,
  customerState: optionalText(120).refine(value => !value || !!canonicalSaudiRegion(value) || SUDAN_STATES.some(item => normalizePlace(item.name) === normalizePlace(value)), 'اختر ولاية أو منطقة صحيحة.').transform(value => canonicalSaudiRegion(value) ?? SUDAN_STATES.find(item => normalizePlace(item.name) === normalizePlace(value))?.name ?? value).optional(),
  customerCity: optionalText(120),
  customerDistrict: optionalText(120),
  customerAddressDescription: optionalText(1000),
  deliveryAddressVersion: z.enum(['2', '3']).optional(),
};
export type OrderAddressInput = {
  customerState?: string; customerCity?: string; customerDistrict?: string; customerAddress?: string;
  customerShortAddress?: string;
  customerAddressDescription?: string; deliveryAddressVersion?: '2' | '3'; deliveryMethod?: string;
};
export function validateOrderAddress(value: OrderAddressInput, context: z.RefinementCtx) {
  if (value.customerShortAddress && (value.customerAddress?.length ?? 0) + value.customerShortAddress.length + 2 > 500) context.addIssue({ code: 'custom', path: ['customerAddress'], message: 'اختصر العنوان التفصيلي إلى 490 حرفًا عند إضافة العنوان المختصر.' });
  const knownStates = [...SUDAN_STATES, ...SAUDI_REGIONS].filter(state => state.cities.some(city => normalizePlace(city.name) === normalizePlace(value.customerCity))).map(state => state.name);
  if (value.customerState && knownStates.length && !knownStates.some(state => normalizePlace(state) === normalizePlace(value.customerState))) context.addIssue({ code: 'custom', path: ['customerState'], message: 'المدينة لا تتبع الولاية أو المنطقة المختارة.' });
  if (!value.deliveryAddressVersion || value.deliveryMethod === 'PICKUP') return;
  if (value.deliveryAddressVersion === '3' && !value.customerState) context.addIssue({ code: 'custom', path: ['customerState'], message: 'اختر الولاية.' });
  for (const [key, label] of [['customerCity', 'المدينة'], ['customerDistrict', 'الحي'], ['customerAddress', 'العنوان التفصيلي']] as const) {
    if (!value[key]?.trim() || value[key]!.trim().length < 2) context.addIssue({ code: 'custom', path: [key], message: `أدخل ${label}` });
  }
}
export function getOrderDeliveryAddress(order: {
  customerAddress?: string | null; customer?: { address?: string | null } | null;
  delivery?: { shortAddress?: string | null; state?: string | null; city?: string | null; area?: string | null; address?: string | null; notes?: string | null } | null;
}) {
  const text = (value: string | null | undefined) => value?.trim() || null;
  return { ...(text(order.delivery?.shortAddress) ? { shortAddress: text(order.delivery?.shortAddress)! } : {}), state: text(order.delivery?.state) ?? stateForCity(order.delivery?.city) ?? saudiRegionForCity(order.delivery?.city), city: text(order.delivery?.city), district: text(order.delivery?.area),
    address: text(order.delivery?.address) ?? text(order.customerAddress) ?? text(order.customer?.address),
    addressDescription: text(order.delivery?.notes) };
}

export function hasCompleteDeliveryAddress(address: ReturnType<typeof getOrderDeliveryAddress>) {
  return [address.city, address.district, address.address].every(value => !!value && value.trim().length >= 2);
}

/** Older carriers already print the address; include the new short code there
 * as well as in its dedicated property, without altering existing payloads. */
export function carrierDeliveryAddress<T extends { address?: string | null; shortAddress?: string | null }>(address: T): T {
  return address.shortAddress ? { ...address, address: `${address.shortAddress}، ${address.address ?? ''}`.trim() } : address;
}

import prisma from '@/lib/db/prisma';
import { Prisma } from '@prisma/client';
import { BusinessRuleError } from '@/lib/errors';
import { coversDelivery } from './delivery-coverage';
import { isQiadIntegration } from './partner-protocol';
import { customerRatesSchema, matchCustomerRate } from './customer-rate-policy';
import { SAUDI_REGIONS } from '@/lib/geography/saudi';
import { normalizePlace } from '@/lib/geography/place-normalization';

export type CustomerDeliveryOption = { partnerId: string; name: string; fee: number; currency: string; rateName: string; supportsCod: boolean };
type Address = { state?: string | null; city?: string | null; district?: string | null };
export async function hasCustomerRates(merchantId: string) {
  return (await prisma.merchantDeliveryPartner.count({ where: { merchantId, customerRates: { not: Prisma.DbNull }, isActive: true, revokedAt: null } })) > 0;
}

export async function customerDeliveryOptions(merchantId: string, address: Address): Promise<CustomerDeliveryOption[]> {
  if (!address.state?.trim() || !address.city?.trim()) return [];
  const merchant = await prisma.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { subscriptionMarket: true, currency: true } });
  if (merchant.subscriptionMarket === 'SA' && !SAUDI_REGIONS.some(region => normalizePlace(region.name) === normalizePlace(address.state) && region.cities.some(city => normalizePlace(city.name) === normalizePlace(address.city)))) return [];
  const connections = await prisma.merchantDeliveryPartner.findMany({
    where: { merchantId, isActive: true, revokedAt: null, partner: { isActive: true, status: 'ACTIVE', appStatus: 'PUBLISHED', providerConfig: { isActive: true, market: merchant.subscriptionMarket } } },
    include: { partner: { include: { providerConfig: true, serviceAreas: { where: { isActive: true } } } } },
  });
  return connections.flatMap(connection => {
    if (connection.partner.providerConfig?.integrationMode === 'APP_V1' && (!Array.isArray(connection.scopes) || !connection.scopes.includes('shipping.read_write'))) return [];
    if (isQiadIntegration(connection.partner.providerConfig?.outboundWebhookUrl) && connection.providerSyncStatus !== 'READY') return [];
    if (!connection.customerRates) return [];
    const parsed = customerRatesSchema.safeParse(connection.customerRates);
    if (!parsed.success) return []; // Invalid persisted configuration cannot become a free quote.
    const rate = matchCustomerRate(parsed.data, address.state!, address.city!);
    if (!rate || !connection.partner.serviceAreas.some(area => coversDelivery(area, null, { ...address, city: address.city!, district: address.district ?? null }))) return [];
    return [{ partnerId: connection.partnerId, name: connection.partner.appName ?? connection.partner.name, fee: rate.fee, currency: merchant.currency, rateName: rate.name, supportsCod: connection.partner.supportsCod }];
  }).sort((a, b) => a.fee - b.fee || a.partnerId.localeCompare(b.partnerId));
}

export async function resolveCustomerDelivery(merchantId: string, input: Address & { deliveryMethod?: string; deliveryPartnerId?: string; expectedDeliveryFee?: number; paymentMethod?: string }) {
  if (input.deliveryMethod === 'PICKUP') return { fee: 0, partnerId: undefined };
  const configured = await hasCustomerRates(merchantId);
  // An unconfigured store retains its existing own-delivery flow. The presence
  // of a configured tariff must never silently fall back to free delivery.
  if (!configured && !input.deliveryPartnerId) return { fee: 0, partnerId: undefined };
  const options = await customerDeliveryOptions(merchantId, input);
  const eligible = options.filter(o => input.paymentMethod !== 'CASH' || o.supportsCod);
  const selected = input.deliveryPartnerId ? eligible.find(o => o.partnerId === input.deliveryPartnerId) : eligible[0];
  if (!selected) throw new BusinessRuleError('لا تتوفر شركة شحن مفعلة وتسعيرة مناسبة لهذا العنوان. راجع المدينة أو تواصل مع المتجر.');
  if (input.expectedDeliveryFee !== undefined && Math.round(input.expectedDeliveryFee * 100) !== Math.round(selected.fee * 100)) throw new BusinessRuleError('تغير سعر التوصيل. حدّث خيارات الشحن وراجع الإجمالي قبل تأكيد الطلب.');
  return { fee: selected.fee, partnerId: selected.partnerId };
}

export async function saveCustomerRates(merchantId: string, partnerId: string, input: unknown) {
  const rates = customerRatesSchema.parse(input);
  const result = await prisma.merchantDeliveryPartner.updateMany({ where: { merchantId, partnerId, isActive: true, revokedAt: null }, data: { customerRates: rates } });
  if (result.count !== 1) throw new BusinessRuleError('فعّل شركة الشحن لهذا المتجر أولًا.');
  return rates;
}

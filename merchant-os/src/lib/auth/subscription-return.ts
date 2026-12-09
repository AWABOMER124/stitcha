/** A narrowly scoped login return for private subscription offers. */
export function subscriptionOfferReturnPath(value: string | null, role?: string): string | null {
  return ['MERCHANT_OWNER','MERCHANT_ADMIN'].includes(role ?? '') && typeof value === 'string' && /^\/subscription\/offer\/[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const lookup = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
vi.mock('@/modules/merchant-domains/merchant-domains.service', () => ({ resolveMerchantByCustomHostname: lookup }));
vi.mock('@/lib/logger', () => ({ logger: { warn } }));
import { proxy } from './proxy';

beforeEach(() => { lookup.mockReset(); warn.mockReset(); });
describe('Server Action request boundary', () => {
  it.each(['x', 'y', '', 'g'.repeat(42), 'a'.repeat(41), 'a'.repeat(43), 'a'.repeat(1000)])('rejects malformed action headers before any tenant query', async action => {
    const result = await proxy(new NextRequest('https://custom.synthetic.example/dashboard', { method: 'POST', headers: { 'next-action': action } }));
    expect(result.status).toBe(400);
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(lookup).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith('invalid_server_action_request', { status: 400 });
  });
  it.each(['a'.repeat(40), '00' + 'a'.repeat(40)])('leaves plausible action lookup and authorization to Next.js', async action => {
    const result = await proxy(new NextRequest('https://wassla-sd.shop/dashboard', { method: 'POST', headers: { 'next-action': action } }));
    expect(result.headers.get('x-middleware-next')).toBe('1');
    expect(warn).not.toHaveBeenCalled();
  });
  it('preserves normal native forms without action headers and public GETs', async () => {
    for (const request of [new NextRequest('https://wassla-sd.shop/login', { method: 'POST' }), new NextRequest('https://wassla-sd.shop/', { headers: { 'next-action': 'x' } })]) {
      expect((await proxy(request)).headers.get('x-middleware-next')).toBe('1');
    }
  });
  it('preserves custom storefront resolution for ordinary requests', async () => {
    lookup.mockResolvedValue('synthetic-store');
    const result = await proxy(new NextRequest('https://custom.synthetic.example/products', { headers: { host: 'custom.synthetic.example' } }));
    expect(result.headers.get('x-middleware-rewrite')).toBe('https://custom.synthetic.example/store/synthetic-store/products');
    expect(lookup).toHaveBeenCalledExactlyOnceWith('custom.synthetic.example');
  });
});

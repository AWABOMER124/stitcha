import { beforeEach, describe, expect, it, vi } from 'vitest';

const txMock = {
  merchant: { create: vi.fn() },
  user: { create: vi.fn() },
  merchantUser: { create: vi.fn() },
  branch: { create: vi.fn() },
  storefrontSettings: { create: vi.fn() },
};
const prismaMock = {
  user: { findFirst: vi.fn() },
  $transaction: vi.fn(async (callback: (tx: typeof txMock) => Promise<unknown>) => callback(txMock)),
};

vi.mock('@/lib/db/prisma', () => ({ default: prismaMock }));
vi.mock('bcryptjs', () => ({ default: { hash: vi.fn().mockResolvedValue('password-hash') } }));
vi.mock('@/lib/security/rate-limit', () => ({
  checkRateLimit: vi.fn().mockReturnValue(true),
  getClientIp: vi.fn().mockReturnValue('127.0.0.1'),
}));
vi.mock('@/modules/account-verification/account-verification.service', () => ({
  accountVerificationChannels: vi.fn(() => ({ email: true, whatsapp: false })),
  sendAccountCode: vi.fn().mockResolvedValue({ target: 'owner@example.com', alreadyVerified: false }),
}));

const { POST } = await import('./route');

describe('POST /api/auth/register', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    Object.values(txMock).forEach((model) => Object.values(model).forEach((fn) => fn.mockReset()));
    prismaMock.user.findFirst.mockReset().mockResolvedValue(null);
    prismaMock.$transaction.mockClear();
    txMock.merchant.create.mockResolvedValue({ id: 'merchant_1', slug: 'store-1' });
    txMock.user.create.mockResolvedValue({ id: 'user_1' });
  });
  it('defaults a Saudi visitor to SAR when no business country was supplied', async () => {
    vi.stubEnv('PRICING_TRUST_PROXY','traefik');
    const response = await POST(new Request('http://localhost/api/auth/register', { method: 'POST', headers: { 'x-real-ip':'2.59.52.0' }, body: JSON.stringify({ merchantName: 'Saudi Store', ownerName: 'Owner', email: 'location@example.com', phone: '+249111222334', password: 'password123' }) }));
    expect(response.status).toBe(201);
    expect(txMock.merchant.create).toHaveBeenCalledWith({ data: expect.objectContaining({ subscriptionMarket:'SA', currency:'SAR', timezone:'Asia/Riyadh' }) });
  });
  it('respects an explicit business country instead of repricing by travel location', async () => {
    vi.stubEnv('PRICING_TRUST_PROXY','traefik');
    const response = await POST(new Request('http://localhost/api/auth/register', { method: 'POST', headers: { 'x-real-ip':'2.59.52.0' }, body: JSON.stringify({ merchantName:'Sudan Store', ownerName:'Owner', email:'sd@example.com', phone:'+249111222334', password:'password123', subscriptionMarket:'SD' }) }));
    expect(response.status).toBe(201);
    expect(txMock.merchant.create).toHaveBeenCalledWith({ data: expect.objectContaining({ subscriptionMarket:'SD', currency:'SDG' }) });
  });

  it('uses the selected business market independently of the owner phone country', async () => {
    const response = await POST(new Request('http://localhost/api/auth/register', {
      method: 'POST', body: JSON.stringify({ merchantName: 'Saudi Store', ownerName: 'Owner', email: 'sa-owner@example.com', phone: '+249111222334', password: 'password123', subscriptionMarket: 'SA' }),
    }));
    expect(response.status).toBe(201);
    expect(txMock.merchant.create).toHaveBeenCalledWith({ data: expect.objectContaining({ subscriptionMarket: 'SA', currency: 'SAR', timezone: 'Asia/Riyadh' }) });
  });

  it('rejects an unsupported market before creating an account', async () => {
    const response = await POST(new Request('http://localhost/api/auth/register', {
      method: 'POST', body: JSON.stringify({ merchantName: 'Store', ownerName: 'Owner', email: 'owner@example.com', phone: '+249111222334', password: 'password123', subscriptionMarket: 'OTHER' }),
    }));
    expect(response.status).toBe(400);
    expect(txMock.merchant.create).not.toHaveBeenCalled();
  });

  it('creates a pending free-plan merchant and starts email verification', async () => {
    const response = await POST(new Request('http://localhost/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        merchantName: 'Test Store', ownerName: 'Owner', email: 'owner@example.com',
        phone: '+249111222333', password: 'password123', businessType: 'RETAIL',
      }),
    }));

    expect(response.status).toBe(201);
    expect(txMock.merchant.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        status: 'PENDING',
        registrationToken: expect.any(String),
        registrationTokenExpiresAt: expect.any(Date),
        subscription: { create: { plan: { connect: { code: 'FREE' } } } },
      }),
    });
    await expect(response.json()).resolves.toEqual(expect.objectContaining({
      slug: 'store-1', verificationRequired: true, verificationToken: expect.any(String),
      phone: '+249111222333', verificationChannel: 'EMAIL',
      availableChannels: { email: true, whatsapp: false }, otpSent: true,
    }));
  });
});

import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import prisma from '@/lib/db/prisma';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { z } from 'zod';
import crypto from 'crypto';
import { isValidInternationalPhone, normalizeInternationalPhone } from '@/lib/utils/formatting';
import { attachMerchantReferral } from '@/modules/merchant-referrals/merchant-referrals.service';
import { attachMarketerMerchantReferral } from '@/modules/marketer-referrals/marketer-referrals.service';
import { accountVerificationChannels, sendAccountCode } from '@/modules/account-verification/account-verification.service';
import { detectedPricingMarket } from '@/lib/pricing/visitor-market';

const directMerchantRegistrationSchema = z.object({
  merchantName: z.string().trim().min(2).max(120),
  ownerName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().min(9).max(24),
  countryCode: z.string().trim().max(4).optional(),
  subscriptionMarket: z.enum(['SD', 'SA']).default('SD'),
  password: z.string().min(8).max(128),
  businessType: z.enum(['RESTAURANT', 'CAFE', 'GROCERY', 'PHARMACY', 'RETAIL', 'OTHER']).default('RETAIL'),
  referralCode: z.string().trim().max(32).optional(),
});

export async function POST(req: Request) {
  if (!checkRateLimit(`register:${getClientIp(req)}`, 5, 60 * 60_000)) {
    return NextResponse.json({ error: 'Too many attempts, try again later' }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const candidate = body && typeof body === 'object' && !Array.isArray(body) && !('subscriptionMarket' in body)
    ? { ...body, subscriptionMarket: detectedPricingMarket(req.headers) ?? 'SD' } : body;
  const parsed = directMerchantRegistrationSchema.safeParse(candidate);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid registration details' }, { status: 400 });
  const { merchantName, ownerName, email, password, businessType } = parsed.data;

  const normalizedEmail = String(email).trim().toLowerCase();
  const phone = normalizeInternationalPhone(parsed.data.phone, parsed.data.countryCode);
  if (!isValidInternationalPhone(phone)) {
    return NextResponse.json({ error: 'أدخل رقم هاتف دولياً صحيحاً مع مفتاح الدولة' }, { status: 400 });
  }

  const existing = await prisma.user.findFirst({
    where: {
      OR: [
        { email: { equals: normalizedEmail, mode: 'insensitive' } },
        { phone: { in: [phone, parsed.data.phone.trim()] } },
      ],
    },
  });
  if (existing) {
    return NextResponse.json({ error: 'البريد الإلكتروني أو رقم الهاتف مستخدم مسبقاً' }, { status: 409 });
  }

  const baseSlug = merchantName
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  const slug = `${baseSlug || 'store'}-${Date.now().toString(36)}`;

  const passwordHash = await bcrypt.hash(password, 12);
  const availableChannels = accountVerificationChannels();
  if (!availableChannels.email) {
    return NextResponse.json({ error: 'تأكيد البريد غير متاح مؤقتاً. تواصل مع دعم وصلة.' }, { status: 503 });
  }
  const verificationEnabled = true;
  const registrationToken = crypto.randomBytes(32).toString('base64url');
  const registrationTokenExpiresAt = new Date(Date.now() + 30 * 60 * 1000);

  const registration = await prisma.$transaction(async (tx) => {
    const newMerchant = await tx.merchant.create({
      data: {
        name: merchantName,
        slug,
        email: normalizedEmail,
        phone,
        businessType,
        subscriptionMarket: parsed.data.subscriptionMarket,
        currency: parsed.data.subscriptionMarket === 'SA' ? 'SAR' : 'SDG',
        timezone: parsed.data.subscriptionMarket === 'SA' ? 'Asia/Riyadh' : 'Africa/Khartoum',
        status: verificationEnabled ? 'PENDING' : 'ACTIVE',
        registrationToken,
        registrationTokenExpiresAt,
        subscription: {
          create: { plan: { connect: { code: 'FREE' } } },
        },
      },
    });

    const user = await tx.user.create({
      data: {
        name: ownerName,
        email: normalizedEmail,
        phone,
        passwordHash,
        role: 'MERCHANT_OWNER',
      },
    });

    await tx.merchantUser.create({
      data: {
        userId: user.id,
        merchantId: newMerchant.id,
        role: 'MERCHANT_OWNER',
        isOwner: true,
      },
    });

    await tx.branch.create({
      data: {
        merchantId: newMerchant.id,
        name: 'Main Branch',
        phone,
        isMain: true,
      },
    });

    await tx.storefrontSettings.create({
      data: { merchantId: newMerchant.id },
    });

    const marketerReferral = await attachMarketerMerchantReferral(tx, {
      code: parsed.data.referralCode,
      referredMerchantId: newMerchant.id,
      email: normalizedEmail,
      phone,
      activated: !verificationEnabled,
    });
    const referral = marketerReferral ?? await attachMerchantReferral(tx, {
      code: parsed.data.referralCode, referredMerchantId: newMerchant.id, email: normalizedEmail, phone, activated: !verificationEnabled,
    });

    return { merchant: newMerchant, user, referralAccepted: !!referral && referral.status !== 'REJECTED' };
  });

  if (!verificationEnabled) {
    return NextResponse.json({ slug: registration.merchant.slug, verificationRequired: false, referralAccepted: registration.referralAccepted }, { status: 201 });
  }

  const verificationChannel = 'EMAIL' as const;
  let otpSent = true;
  let warning: string | undefined;
  try {
    await sendAccountCode(registration.user.id, 'EMAIL', 'merchant');
  } catch (error) {
    otpSent = false;
    warning = error instanceof Error ? error.message : 'تعذر إرسال رمز البريد';
  }

  return NextResponse.json({
    slug: registration.merchant.slug,
    verificationRequired: true,
    verificationToken: registrationToken,
    verificationChannel,
    availableChannels,
    email: normalizedEmail,
    phone,
    expiresInMinutes: 10,
    otpSent,
    referralAccepted: registration.referralAccepted,
    ...(warning && { warning }),
  }, { status: 201 });
}

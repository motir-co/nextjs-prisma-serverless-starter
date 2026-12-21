import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';
import { db } from '@/lib/db';
import { truncateBillingTables } from './helpers/db';

vi.mock('server-only', () => ({}));
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getSession: auth.getSession }));

const stripe = vi.hoisted(() => ({
  customers: { create: vi.fn() },
  checkout: { sessions: { create: vi.fn() } },
  billingPortal: { sessions: { create: vi.fn() } },
  webhooks: { constructEvent: vi.fn() },
}));
const getStripe = vi.hoisted(() => vi.fn());
vi.mock('@/lib/billing/stripe', () => ({ getStripe }));

import { POST as checkout } from '@/app/api/billing/checkout/route';
import { POST as portal } from '@/app/api/billing/portal/route';
import { POST as webhook } from '@/app/api/billing/webhook/route';

const SECRET = 'whsec_test_secret';
const real = new Stripe('sk_placeholder_for_signing_only');

beforeEach(async () => {
  await truncateBillingTables();
  getStripe.mockReturnValue(stripe);
  vi.stubEnv('BILLING_ENABLED', 'true');
  vi.stubEnv('STRIPE_SECRET_KEY', 'k');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', SECRET);
  vi.stubEnv('STRIPE_PRICE_ID', 'price_1');
  vi.stubEnv('BETTER_AUTH_URL', 'https://app.example.com');
  auth.getSession.mockResolvedValue({ user: { id: 'u1', email: 'ada@example.com' } });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

afterAll(async () => {
  await db.$disconnect();
});

describe('flag off', () => {
  it.each([undefined, 'false', '1'])(
    'answers 404 and never builds a Stripe client (%s)',
    async (flag) => {
      vi.stubEnv('BILLING_ENABLED', flag ?? '');
      const req = () => new Request('http://x/api', { method: 'POST', body: '{}' });
      expect((await checkout()).status).toBe(404);
      expect((await portal()).status).toBe(404);
      expect((await webhook(req())).status).toBe(404);
      expect(getStripe).not.toHaveBeenCalled();
      expect(auth.getSession).not.toHaveBeenCalled();
    },
  );
});

describe('POST /api/billing/checkout', () => {
  it('answers 401 without a session', async () => {
    auth.getSession.mockResolvedValue(null);
    expect((await checkout()).status).toBe(401);
    expect(getStripe).not.toHaveBeenCalled();
  });

  it('creates a customer once and returns the Checkout URL with client_reference_id', async () => {
    stripe.customers.create.mockResolvedValue({ id: 'cus_1' });
    stripe.checkout.sessions.create.mockResolvedValue({ url: 'https://checkout.stripe.test/s' });
    const res = await checkout();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: 'https://checkout.stripe.test/s' });
    expect(stripe.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'subscription',
        customer: 'cus_1',
        client_reference_id: 'u1',
        line_items: [{ price: 'price_1', quantity: 1 }],
        success_url: 'https://app.example.com/billing?checkout=success',
        cancel_url: 'https://app.example.com/billing?checkout=cancelled',
      }),
    );
    await checkout();
    expect(stripe.customers.create).toHaveBeenCalledTimes(1);
    expect(await db.billingSubscription.count()).toBe(1);
  });

  it('fails loudly when Stripe returns no URL', async () => {
    stripe.customers.create.mockResolvedValue({ id: 'cus_1' });
    stripe.checkout.sessions.create.mockResolvedValue({ url: null });
    await expect(checkout()).rejects.toThrow('no URL');
  });
});

describe('POST /api/billing/portal', () => {
  it('answers 401 without a session', async () => {
    auth.getSession.mockResolvedValue(null);
    expect((await portal()).status).toBe(401);
  });

  it('answers 409 when the user has no customer yet', async () => {
    expect((await portal()).status).toBe(409);
    expect(stripe.billingPortal.sessions.create).not.toHaveBeenCalled();
  });

  it('returns the portal URL for an existing customer', async () => {
    await db.billingSubscription.create({ data: { userId: 'u1', stripeCustomerId: 'cus_1' } });
    stripe.billingPortal.sessions.create.mockResolvedValue({ url: 'https://portal.stripe.test/p' });
    const res = await portal();
    expect(await res.json()).toEqual({ url: 'https://portal.stripe.test/p' });
    expect(stripe.billingPortal.sessions.create).toHaveBeenCalledWith({
      customer: 'cus_1',
      return_url: 'https://app.example.com/billing',
    });
  });
});

function subscriptionEvent(
  type: string,
  created: number,
  status = 'active',
  customer = 'cus_1',
): Stripe.Event {
  return {
    id: `evt_${created}`,
    type,
    created,
    data: {
      object: {
        id: 'sub_1',
        customer,
        status,
        items: { data: [{ current_period_end: 1_800_000_000 }] },
      },
    },
  } as unknown as Stripe.Event;
}

function signedRequest(event: Stripe.Event, signature?: string | null): Request {
  const payload = JSON.stringify(event);
  const header =
    signature === undefined
      ? real.webhooks.generateTestHeaderString({ payload, secret: SECRET })
      : signature;
  return new Request('http://x/api/billing/webhook', {
    method: 'POST',
    body: payload,
    headers: header ? { 'stripe-signature': header } : {},
  });
}

describe('POST /api/billing/webhook', () => {
  beforeEach(async () => {
    stripe.webhooks.constructEvent.mockImplementation((p: string, h: string, s: string) =>
      real.webhooks.constructEvent(p, h, s),
    );
    await db.billingSubscription.create({ data: { userId: 'u1', stripeCustomerId: 'cus_1' } });
  });

  it('applies a correctly signed event and answers 200', async () => {
    const res = await webhook(
      signedRequest(subscriptionEvent('customer.subscription.updated', 1000)),
    );
    expect(res.status).toBe(200);
    const row = await db.billingSubscription.findUniqueOrThrow({ where: { userId: 'u1' } });
    expect(row.status).toBe('active');
    expect(row.stripeSubscriptionId).toBe('sub_1');
    expect(row.currentPeriodEnd?.getTime()).toBe(1_800_000_000 * 1000);
  });

  it('answers 400 and changes nothing without a signature', async () => {
    const res = await webhook(
      signedRequest(subscriptionEvent('customer.subscription.updated', 1000), null),
    );
    expect(res.status).toBe(400);
    expect(
      (await db.billingSubscription.findUniqueOrThrow({ where: { userId: 'u1' } })).status,
    ).toBeNull();
  });

  it('answers 400 and changes nothing for a bad signature', async () => {
    const res = await webhook(
      signedRequest(subscriptionEvent('customer.subscription.updated', 1000), 't=1,v1=deadbeef'),
    );
    expect(res.status).toBe(400);
    expect(
      (await db.billingSubscription.findUniqueOrThrow({ where: { userId: 'u1' } })).status,
    ).toBeNull();
  });

  it('rethrows an error that is not a signature failure', async () => {
    stripe.webhooks.constructEvent.mockImplementation(() => {
      throw new Error('boom');
    });
    await expect(
      webhook(signedRequest(subscriptionEvent('customer.subscription.updated', 1000))),
    ).rejects.toThrow('boom');
  });

  it('ignores an older event than the stored one', async () => {
    await webhook(
      signedRequest(subscriptionEvent('customer.subscription.updated', 2000, 'active')),
    );
    const res = await webhook(
      signedRequest(subscriptionEvent('customer.subscription.updated', 1000, 'canceled')),
    );
    expect(res.status).toBe(200);
    expect(
      (await db.billingSubscription.findUniqueOrThrow({ where: { userId: 'u1' } })).status,
    ).toBe('active');
  });

  it('leaves the row unchanged on a replay', async () => {
    const event = subscriptionEvent('customer.subscription.updated', 1000);
    await webhook(signedRequest(event));
    const first = await db.billingSubscription.findUniqueOrThrow({ where: { userId: 'u1' } });
    await webhook(signedRequest(event));
    const second = await db.billingSubscription.findUniqueOrThrow({ where: { userId: 'u1' } });
    expect(second.status).toBe(first.status);
    expect(second.lastEventAt).toEqual(first.lastEventAt);
    expect(second.currentPeriodEnd).toEqual(first.currentPeriodEnd);
  });

  it('maps a deleted subscription to canceled', async () => {
    await webhook(
      signedRequest(subscriptionEvent('customer.subscription.deleted', 1000, 'canceled')),
    );
    expect(
      (await db.billingSubscription.findUniqueOrThrow({ where: { userId: 'u1' } })).status,
    ).toBe('canceled');
  });

  it('answers 200 for an unhandled event type and for an unknown customer', async () => {
    expect((await webhook(signedRequest(subscriptionEvent('invoice.paid', 1000)))).status).toBe(
      200,
    );
    expect(
      (
        await webhook(
          signedRequest(
            subscriptionEvent('customer.subscription.updated', 1000, 'active', 'cus_other'),
          ),
        )
      ).status,
    ).toBe(200);
    expect(
      (await db.billingSubscription.findUniqueOrThrow({ where: { userId: 'u1' } })).status,
    ).toBeNull();
  });

  it('accepts an expanded customer object and a subscription with no items', async () => {
    const event = subscriptionEvent('customer.subscription.updated', 1000);
    const sub = event.data.object as unknown as Record<string, unknown>;
    sub['customer'] = { id: 'cus_1' };
    sub['items'] = { data: [] };
    expect((await webhook(signedRequest(event))).status).toBe(200);
    const row = await db.billingSubscription.findUniqueOrThrow({ where: { userId: 'u1' } });
    expect(row.status).toBe('active');
    expect(row.currentPeriodEnd).toBeNull();
  });
});

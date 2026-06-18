const Stripe = require('stripe');
const { z } = require('zod');

const { config } = require('../config');
const { prisma } = require('../lib/prisma');
const { verifyAccessToken } = require('../lib/jwt');
const { errorBody } = require('../lib/errors');
const { getAccessTokenFromRequest } = require('../lib/authCookies');
const { syncSubadminRoleForUser } = require('../lib/subscriptions');
const { createUserNotification } = require('../lib/userNotifications');

function requireUserIdFromRequest(app, request) {
  const token = getAccessTokenFromRequest(request);
  if (!token) {
    app.log.warn('Missing access token');
    throw new Error('UNAUTHORIZED');
  }
  const payload = verifyAccessToken({ tokenSecret: config.JWT_ACCESS_SECRET, token });
  return payload.sub;
}

function createStripeClient() {
  if (!config.STRIPE_SECRET_KEY) throw new Error('STRIPE_NOT_CONFIGURED');
  return new Stripe(config.STRIPE_SECRET_KEY, { apiVersion: '2025-01-27.acacia' });
}

async function createSubscriptionNotification({ userId, status, source }) {
  const isActive = status === 'active';
  await createUserNotification({
    userId,
    type: 'subscription_info',
    meta: {
      status,
      source,
      planName: 'Subscription',
      title: isActive ? 'Subscription active' : 'Subscription update',
      message: isActive
        ? 'Your subscription is active and premium access is now available.'
        : 'Your subscription is inactive or needs attention. Check your billing status.',
    },
    sourceKey: `subscription_info:${status}:${source}`,
    throttleMs: 5 * 60 * 1000,
  });
}

async function registerBillingRoutes(app) {
  const checkoutBody = z.object({
    successPath: z.string().min(1).default('/profile'),
    cancelPath: z.string().min(1).default('/profile'),
    priceId: z.string().min(1).optional()
  });

  async function listConfiguredPlans() {
    const stripe = createStripeClient();

    if (config.STRIPE_PRODUCT_ID) {
      const priceList = await stripe.prices.list({
        product: config.STRIPE_PRODUCT_ID,
        active: true,
        limit: 20
      });

      return priceList.data
        .filter((price) => price.type === 'recurring' && price.active && price.recurring)
        .sort((a, b) => (a.unit_amount ?? 0) - (b.unit_amount ?? 0))
        .map((price) => ({
          id: price.id,
          unitAmount: price.unit_amount,
          currency: price.currency,
          interval: price.recurring?.interval,
          intervalCount: price.recurring?.interval_count ?? 1
        }));
    }

    if (!config.STRIPE_PRICE_ID) return [];

    const price = await stripe.prices.retrieve(config.STRIPE_PRICE_ID);
    return [
      {
        id: price.id,
        unitAmount: price.unit_amount,
        currency: price.currency,
        interval: price.recurring?.interval,
        intervalCount: price.recurring?.interval_count ?? 1
      }
    ];
  }

  app.get('/billing/plans', async (request, reply) => {
    if (!config.STRIPE_SECRET_KEY || (!config.STRIPE_PRODUCT_ID && !config.STRIPE_PRICE_ID)) {
      return reply
        .status(503)
        .send(errorBody({ request, code: 'STRIPE_NOT_CONFIGURED', message: 'Stripe is not configured' }));
    }

    try {
      const plans = await listConfiguredPlans();
      return reply.send({ plans });
    } catch (err) {
      request.log.error({ err }, 'stripe plans fetch failed');
      return reply
        .status(500)
        .send(errorBody({ request, code: 'STRIPE_PLANS_FETCH_FAILED', message: 'Could not load Stripe plans' }));
    }
  });

  app.post('/billing/checkout-session', async (request, reply) => {
    if (!config.STRIPE_SECRET_KEY || (!config.STRIPE_PRODUCT_ID && !config.STRIPE_PRICE_ID)) {
      return reply
        .status(503)
        .send(errorBody({ request, code: 'STRIPE_NOT_CONFIGURED', message: 'Stripe is not configured' }));
    }

    let userId;
    try {
      userId = requireUserIdFromRequest(app, request);
    } catch {
      return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
    }

    const body = checkoutBody.safeParse(request.body ?? {});
    if (!body.success) {
      return reply.status(400).send(
        errorBody({ request, code: 'INVALID_PAYLOAD', message: 'Invalid payload', details: body.error.issues })
      );
    }

    const stripe = createStripeClient();
    const configuredPlans = await listConfiguredPlans();
    const base = config.APP_BASE_URL.replace(/\/$/, '');
    const successUrl = `${base}${body.data.successPath}?stripe=success`;
    const cancelUrl = `${base}${body.data.cancelPath}?stripe=cancel`;

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true } });
    if (!user) {
      return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
    }

    const selectedPriceId = body.data.priceId || config.STRIPE_PRICE_ID || configuredPlans[0]?.id;
    const selectedPlan = configuredPlans.find((plan) => plan.id === selectedPriceId);
    if (!selectedPriceId || !selectedPlan) {
      return reply.status(400).send(errorBody({ request, code: 'INVALID_PRICE', message: 'Invalid Stripe price' }));
    }

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      client_reference_id: user.id,
      customer_email: user.email,
      line_items: [{ price: selectedPriceId, quantity: 1 }],
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: { userId: user.id, priceId: selectedPriceId },
      subscription_data: {
        metadata: { userId: user.id, priceId: selectedPriceId }
      }
    });

    return reply.send({ sessionId: session.id, url: session.url });
  });

  // Stripe webhook: sets subscription active/inactive and syncs subadmin role.
  app.post('/billing/stripe/webhook', { config: { rawBody: true } }, async (request, reply) => {
    if (!config.STRIPE_SECRET_KEY || !config.STRIPE_WEBHOOK_SECRET) {
      return reply.status(503).send('stripe not configured');
    }

    const stripe = createStripeClient();
    const sig = request.headers['stripe-signature'];
    if (!sig || typeof sig !== 'string') {
      return reply.status(400).send('missing stripe-signature');
    }
    const raw = request.rawBody;
    if (!raw) {
      return reply.status(400).send('missing raw body');
    }

    let event;
    try {
      event = stripe.webhooks.constructEvent(raw, sig, config.STRIPE_WEBHOOK_SECRET);
    } catch (err) {
      request.log.warn({ err }, 'stripe webhook signature verification failed');
      return reply.status(400).send('invalid signature');
    }

    try {
      if (event.type === 'checkout.session.completed') {
        const session = event.data.object;
        const userId = session?.metadata?.userId || session?.client_reference_id;
        if (userId) {
          await prisma.subscription.upsert({
            where: { userId },
            update: { status: 'active', expiresAt: null },
            create: { userId, status: 'active', expiresAt: null }
          });
          await syncSubadminRoleForUser({ userId });
          await createSubscriptionNotification({ userId, status: 'active', source: 'stripe_checkout' });
        }
      }

      if (event.type === 'customer.subscription.deleted') {
        const sub = event.data.object;
        const userId = sub?.metadata?.userId;
        if (userId) {
          await prisma.subscription.upsert({
            where: { userId },
            update: { status: 'inactive' },
            create: { userId, status: 'inactive' }
          });
          await syncSubadminRoleForUser({ userId });
          await createSubscriptionNotification({ userId, status: 'inactive', source: 'stripe_cancelled' });
        }
      }

      if (event.type === 'invoice.payment_failed') {
        const invoice = event.data.object;
        const userId = invoice?.subscription_details?.metadata?.userId || invoice?.metadata?.userId;
        if (userId) {
          await prisma.subscription.upsert({
            where: { userId },
            update: { status: 'inactive' },
            create: { userId, status: 'inactive' }
          });
          await syncSubadminRoleForUser({ userId });
          await createSubscriptionNotification({ userId, status: 'inactive', source: 'stripe_payment_failed' });
        }
      }
    } catch (err) {
      request.log.error({ err, type: event?.type }, 'stripe webhook handler failed');
      return reply.status(500).send('handler failed');
    }

    return reply.send({ received: true });
  });
}

module.exports = { registerBillingRoutes };


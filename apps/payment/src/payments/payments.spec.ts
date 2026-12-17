import { createHmac } from 'node:crypto';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { KafkaProducer } from '../kafka.producer.js';
import { CreatePayment1797333738533 } from '../migrations/1797333738533-CreatePayment.js';
import { AddStripeGateway1797346657565 } from '../migrations/1797346657565-AddStripeGateway.js';
import { AddProcessedEvents1797346880018 } from '../migrations/1797346880018-AddProcessedEvents.js';

const keys = await generateKeyPair('RS256');
const keySet = { keys: [await exportJWK(keys.publicKey)] };
const bearer = async (userId: number) =>
  `Bearer ${await new SignJWT({ userId, roles: ['CUSTOMER'] })
    .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' })
    .setIssuer('http://localhost:3001/oidc')
    .setAudience('http://localhost:3002')
    .setExpirationTime('5m')
    .sign(keys.privateKey)}`;
const hmac = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest('hex');
const publish = vi.fn();
const razorpayEvent = (event: string, linkId: string) =>
  JSON.stringify({ event, payload: { payment_link: { entity: { id: linkId } }, payment: { entity: { email: 'buyer@example.com' } } } });
const stripeEvent = (id: string, linkId: string, paymentStatus = 'paid') =>
  JSON.stringify({
    id,
    type: 'checkout.session.completed',
    data: { object: { payment_link: linkId, payment_status: paymentStatus, customer_details: { email: 'buyer@example.com' } } },
  });
const stripeSignature = (body: string, { t = Math.floor(Date.now() / 1000), secret = 'whsec_test' } = {}) => ({
  'stripe-signature': `t=${t},v1=${hmac(secret, `${t}.${body}`)}`,
});

describe('payment routes on PostgreSQL', () => {
  let container: StartedPostgreSqlContainer;
  let dataSource: DataSource;
  let app: INestApplication<App>;
  let fetchMock: MockInstance<typeof fetch>;
  let order: { status: string; items: { price: number; quantity: number }[] } | undefined;
  let razorpayFails: boolean;
  let orderPaidStatus: number;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18').start();
    dataSource = await new DataSource({
      type: 'postgres',
      url: container.getConnectionUri(),
      migrations: [CreatePayment1797333738533, AddStripeGateway1797346657565, AddProcessedEvents1797346880018],
      migrationsRun: true,
    }).initialize();
    process.env.PAYMENT_DATABASE_URL = container.getConnectionUri();
    process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
    process.env.RAZORPAY_KEY_SECRET = 'test-secret';
    process.env.RAZORPAY_CALLBACK_URL = 'http://localhost:3000/orders';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp-webhook-secret';
    process.env.STRIPE_SECRET_KEY = 'sk_test_key';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    process.env.ORDER_SERVICE_KEY = 'order-service-key';
    const { AppModule } = await import('../app.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(KafkaProducer).useValue({ publish }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await dataSource?.destroy();
    await container?.stop();
  }, 30_000);

  beforeEach(() => {
    order = {
      status: 'CREATED',
      items: [
        { price: 10, quantity: 2 },
        { price: 19.99, quantity: 3 },
      ],
    };
    razorpayFails = false;
    orderPaidStatus = 200;
    fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === 'http://localhost:3001/oidc/jwks') return Response.json(keySet);
      if (url.startsWith('http://localhost:3004/orders/')) {
        return order ? Response.json({ id: Number(url.split('/').pop()), ...order }) : Response.json({ message: 'Order not found', statusCode: 404 }, { status: 404 });
      }
      if (url.startsWith('http://localhost:3004/internal/orders/')) return new Response(null, { status: orderPaidStatus });
      if (url === 'https://api.stripe.com/v1/payment_links') {
        const orderId = new URLSearchParams(String(init?.body)).get('line_items[0][price_data][product_data][name]')?.split(' ')[1];
        return Response.json({ id: `plink_stripe_${orderId}`, url: `https://buy.stripe.com/test_${orderId}` });
      }
      if (url !== 'https://api.razorpay.com/v1/payment_links/') throw new Error(`unexpected fetch ${url}`);
      if (razorpayFails) return Response.json({ error: { code: 'BAD_REQUEST_ERROR', description: 'The api key provided is invalid' } }, { status: 401 });
      const { reference_id } = JSON.parse(String(init?.body));
      return Response.json({ id: `plink_${reference_id}`, short_url: `https://rzp.io/i/${reference_id}`, status: 'created' });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    publish.mockClear();
  });

  const pay = (body: object, token?: string) => {
    const req = request(app.getHttpServer()).post('/payments');
    if (token) req.set('Authorization', token);
    return req.send(body);
  };
  const callsTo = (prefix: string) => fetchMock.mock.calls.filter(([input]) => String(input).startsWith(prefix)).map(([, init]) => init);
  const rows = (orderId: number) => dataSource.query('SELECT amount, status FROM payments WHERE "orderId" = $1', [orderId]);
  const webhook = (gateway: 'razorpay' | 'stripe', body: string, headers: Record<string, string>) =>
    request(app.getHttpServer()).post(`/webhooks/${gateway}`).set({ 'content-type': 'application/json', ...headers }).send(body);

  it('POST /payments creates a Razorpay link for the order total and saves a PENDING payment', async () => {
    const token = await bearer(1);
    const res = await pay({ orderId: 1, amount: 1 }, token).expect(201);

    expect(res.body).toMatchObject({ orderId: 1, amount: 7997, gateway: 'RAZORPAY', status: 'PENDING', linkId: 'plink_1', linkUrl: 'https://rzp.io/i/1' });
    expect(new Headers(callsTo('http://localhost:3004/orders/1')[0]?.headers).get('authorization')).toBe(token);
    const [razorpay] = callsTo('https://api.razorpay.com/');
    expect(new Headers(razorpay?.headers).get('authorization')).toBe(`Basic ${btoa('rzp_test_key:test-secret')}`);
    const sent = JSON.parse(String(razorpay?.body));
    expect(sent).toMatchObject({ amount: 7997, currency: 'INR', reference_id: '1', callback_url: 'http://localhost:3000/orders', callback_method: 'get' });
    expect(sent.expire_by).toBeGreaterThan(Date.now() / 1000 + 15 * 60);
    expect(await rows(1)).toEqual([{ amount: 7997, status: 'PENDING' }]);
  });

  it('paying the same order again returns the same payment without a new link', async () => {
    const token = await bearer(1);
    const first = await pay({ orderId: 2 }, token).expect(201);
    const second = await pay({ orderId: 2 }, token).expect(201);

    expect(second.body).toEqual(first.body);
    expect(callsTo('https://api.razorpay.com/')).toHaveLength(1);
    expect(await rows(2)).toHaveLength(1);
  });

  it('an order that is not CREATED answers 409 and creates no link', async () => {
    order!.status = 'PAID';
    await pay({ orderId: 3 }, await bearer(1)).expect(409);

    expect(callsTo('https://api.razorpay.com/')).toHaveLength(0);
    expect(await rows(3)).toHaveLength(0);
  });

  it("an order the order app does not show to this user answers 404", async () => {
    order = undefined;
    await pay({ orderId: 4 }, await bearer(2)).expect(404);

    expect(callsTo('https://api.razorpay.com/')).toHaveLength(0);
  });

  it('a Razorpay error answers 502 and saves nothing', async () => {
    razorpayFails = true;
    const res = await pay({ orderId: 5 }, await bearer(1)).expect(502);

    expect(res.body).toMatchObject({ message: 'razorpay answered 401', error: 'The api key provided is invalid' });
    expect(await rows(5)).toHaveLength(0);
  });

  it('a missing or non-integer orderId answers 400', async () => {
    const token = await bearer(1);
    await pay({}, token).expect(400);
    await pay({ orderId: 'abc' }, token).expect(400);
  });

  it('a request without a token answers 401', async () => {
    await pay({ orderId: 1 }).expect(401);
  });

  it('POST /payments with gateway STRIPE creates a Stripe payment link for the order total', async () => {
    const token = await bearer(1);
    const res = await pay({ orderId: 6, gateway: 'STRIPE' }, token).expect(201);

    expect(res.body).toMatchObject({ orderId: 6, amount: 7997, gateway: 'STRIPE', status: 'PENDING', linkId: 'plink_stripe_6', linkUrl: 'https://buy.stripe.com/test_6' });
    const [stripe] = callsTo('https://api.stripe.com/');
    expect(new Headers(stripe?.headers).get('authorization')).toBe('Bearer sk_test_key');
    expect(Object.fromEntries(new URLSearchParams(String(stripe?.body)))).toEqual({
      'line_items[0][price_data][currency]': 'inr',
      'line_items[0][price_data][product_data][name]': 'Order 6',
      'line_items[0][price_data][unit_amount]': '7997',
      'line_items[0][quantity]': '1',
      'restrictions[completed_sessions][limit]': '1',
    });
    expect(callsTo('https://api.razorpay.com/')).toHaveLength(0);
    await pay({ orderId: 7, gateway: 'PAYPAL' }, token).expect(400);
  });

  it('a Razorpay webhook with a bad signature answers 400; a signed paid event marks the payment SUCCESS and the order PAID once', async () => {
    await pay({ orderId: 8 }, await bearer(1)).expect(201);
    const paid = razorpayEvent('payment_link.paid', 'plink_8');
    const signed = { 'x-razorpay-event-id': 'rzp_evt_1', 'x-razorpay-signature': hmac('rzp-webhook-secret', paid) };

    await webhook('razorpay', paid, { ...signed, 'x-razorpay-signature': hmac('wrong-secret', paid) }).expect(400);
    await webhook('razorpay', paid, { 'x-razorpay-event-id': 'rzp_evt_1' }).expect(400);
    process.env.RAZORPAY_WEBHOOK_SECRET = '';
    await webhook('razorpay', paid, { ...signed, 'x-razorpay-signature': hmac('', paid) }).expect(400);
    process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp-webhook-secret';
    const cancelled = razorpayEvent('payment_link.cancelled', 'plink_8');
    await webhook('razorpay', cancelled, { 'x-razorpay-event-id': 'rzp_evt_0', 'x-razorpay-signature': hmac('rzp-webhook-secret', cancelled) }).expect(200);
    expect(await rows(8)).toEqual([{ amount: 7997, status: 'PENDING' }]);
    expect(callsTo('http://localhost:3004/internal/')).toHaveLength(0);

    await webhook('razorpay', paid, signed).expect(200);
    await webhook('razorpay', paid, signed).expect(200);
    await webhook('razorpay', paid, { ...signed, 'x-razorpay-event-id': 'rzp_evt_2' }).expect(200);
    expect(await rows(8)).toEqual([{ amount: 7997, status: 'SUCCESS' }]);
    expect(await dataSource.query('SELECT id FROM processed_events WHERE id = $1', ['rzp_evt_1'])).toHaveLength(1);
    const marks = callsTo('http://localhost:3004/internal/orders/8/paid');
    expect(marks).toHaveLength(1);
    expect(marks[0]?.method).toBe('PATCH');
    expect(new Headers(marks[0]?.headers).get('x-service-key')).toBe('order-service-key');
    expect(publish).toHaveBeenCalledExactlyOnceWith('payment.succeeded', '8', { orderId: 8, amount: 7997, email: 'buyer@example.com' });
  });

  it('a Stripe webhook with a bad or old signature answers 400; a signed paid session marks the payment SUCCESS and the order PAID once', async () => {
    await pay({ orderId: 9, gateway: 'STRIPE' }, await bearer(1)).expect(201);
    const paid = stripeEvent('evt_1', 'plink_stripe_9');

    await webhook('stripe', paid, stripeSignature(paid, { secret: 'whsec_wrong' })).expect(400);
    await webhook('stripe', paid, stripeSignature(paid, { t: Math.floor(Date.now() / 1000) - 600 })).expect(400);
    await webhook('stripe', paid, {}).expect(400);
    process.env.STRIPE_WEBHOOK_SECRET = '';
    await webhook('stripe', paid, stripeSignature(paid, { secret: '' })).expect(400);
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    const unpaid = stripeEvent('evt_0', 'plink_stripe_9', 'unpaid');
    await webhook('stripe', unpaid, stripeSignature(unpaid)).expect(200);
    expect(await rows(9)).toEqual([{ amount: 7997, status: 'PENDING' }]);
    expect(callsTo('http://localhost:3004/internal/')).toHaveLength(0);

    await webhook('stripe', paid, stripeSignature(paid)).expect(200);
    await webhook('stripe', paid, stripeSignature(paid)).expect(200);
    expect(await rows(9)).toEqual([{ amount: 7997, status: 'SUCCESS' }]);
    expect(callsTo('http://localhost:3004/internal/orders/9/paid')).toHaveLength(1);
    expect(publish).toHaveBeenCalledExactlyOnceWith('payment.succeeded', '9', { orderId: 9, amount: 7997, email: 'buyer@example.com' });
  });

  it('when the order app fails the webhook answers 502 and the retry is handled; a 409 from the order app counts as done', async () => {
    await pay({ orderId: 10 }, await bearer(1)).expect(201);
    const paid = razorpayEvent('payment_link.paid', 'plink_10');
    const signed = { 'x-razorpay-event-id': 'rzp_evt_3', 'x-razorpay-signature': hmac('rzp-webhook-secret', paid) };

    orderPaidStatus = 500;
    await webhook('razorpay', paid, signed).expect(502);
    expect(await rows(10)).toEqual([{ amount: 7997, status: 'PENDING' }]);
    expect(publish).not.toHaveBeenCalled();
    orderPaidStatus = 409;
    await webhook('razorpay', paid, signed).expect(200);
    expect(await rows(10)).toEqual([{ amount: 7997, status: 'SUCCESS' }]);
    expect(callsTo('http://localhost:3004/internal/orders/10/paid')).toHaveLength(2);
    expect(publish).toHaveBeenCalledOnce();
  });

  it('an event ID that is already in processed_events changes nothing', async () => {
    await pay({ orderId: 11 }, await bearer(1)).expect(201);
    const paid = razorpayEvent('payment_link.paid', 'plink_11');
    await dataSource.query('INSERT INTO processed_events (id) VALUES ($1)', ['rzp_evt_4']);

    await webhook('razorpay', paid, { 'x-razorpay-event-id': 'rzp_evt_4', 'x-razorpay-signature': hmac('rzp-webhook-secret', paid) }).expect(200);
    expect(await rows(11)).toEqual([{ amount: 7997, status: 'PENDING' }]);
    expect(callsTo('http://localhost:3004/internal/')).toHaveLength(0);
    expect(publish).not.toHaveBeenCalled();
  });
});

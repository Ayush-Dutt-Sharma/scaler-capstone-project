import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { CreatePayment1797333738533 } from '../migrations/1797333738533-CreatePayment.js';

const keys = await generateKeyPair('RS256');
const keySet = { keys: [await exportJWK(keys.publicKey)] };
const bearer = async (userId: number) =>
  `Bearer ${await new SignJWT({ userId, roles: ['CUSTOMER'] })
    .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' })
    .setIssuer('http://localhost:3001/oidc')
    .setAudience('http://localhost:3002')
    .setExpirationTime('5m')
    .sign(keys.privateKey)}`;

describe('payment routes on PostgreSQL', () => {
  let container: StartedPostgreSqlContainer;
  let dataSource: DataSource;
  let app: INestApplication<App>;
  let fetchMock: MockInstance<typeof fetch>;
  let order: { status: string; items: { price: number; quantity: number }[] } | undefined;
  let razorpayFails: boolean;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18').start();
    dataSource = await new DataSource({
      type: 'postgres',
      url: container.getConnectionUri(),
      migrations: [CreatePayment1797333738533],
      migrationsRun: true,
    }).initialize();
    process.env.PAYMENT_DATABASE_URL = container.getConnectionUri();
    process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
    process.env.RAZORPAY_KEY_SECRET = 'test-secret';
    process.env.RAZORPAY_CALLBACK_URL = 'http://localhost:3000/orders';
    const { AppModule } = await import('../app.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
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
    fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === 'http://localhost:3001/oidc/jwks') return Response.json(keySet);
      if (url.startsWith('http://localhost:3004/orders/')) {
        return order ? Response.json({ id: Number(url.split('/').pop()), ...order }) : Response.json({ message: 'Order not found', statusCode: 404 }, { status: 404 });
      }
      if (url !== 'https://api.razorpay.com/v1/payment_links/') throw new Error(`unexpected fetch ${url}`);
      if (razorpayFails) return Response.json({ error: { code: 'BAD_REQUEST_ERROR', description: 'The api key provided is invalid' } }, { status: 401 });
      const { reference_id } = JSON.parse(String(init?.body));
      return Response.json({ id: `plink_${reference_id}`, short_url: `https://rzp.io/i/${reference_id}`, status: 'created' });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const pay = (body: object, token?: string) => {
    const req = request(app.getHttpServer()).post('/payments');
    if (token) req.set('Authorization', token);
    return req.send(body);
  };
  const callsTo = (prefix: string) => fetchMock.mock.calls.filter(([input]) => String(input).startsWith(prefix)).map(([, init]) => init);
  const rows = (orderId: number) => dataSource.query('SELECT amount, status FROM payments WHERE "orderId" = $1', [orderId]);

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
});

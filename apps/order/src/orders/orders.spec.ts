import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateOrderAndOrderItem1797250767331 } from '../migrations/1797250767331-CreateOrderAndOrderItem.js';

const keys = await generateKeyPair('RS256');
const keySet = { keys: [await exportJWK(keys.publicKey)] };
const bearer = async (userId: number, roles = ['CUSTOMER']) =>
  `Bearer ${await new SignJWT({ userId, roles })
    .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' })
    .setIssuer('http://localhost:3001/oidc')
    .setAudience('http://localhost:3002')
    .setExpirationTime('5m')
    .sign(keys.privateKey)}`;

describe('order routes on PostgreSQL', () => {
  let container: StartedPostgreSqlContainer;
  let dataSource: DataSource;
  let app: INestApplication<App>;
  let prices: Map<number, number>;
  let catalogDown: boolean;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18').start();
    dataSource = await new DataSource({
      type: 'postgres',
      url: container.getConnectionUri(),
      migrations: [CreateOrderAndOrderItem1797250767331],
      migrationsRun: true,
    }).initialize();
    process.env.ORDER_DATABASE_URL = container.getConnectionUri();
    process.env.ORDER_SERVICE_KEY = 'order-service-key';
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
    prices = new Map([
      [1, 10],
      [2, 25.5],
    ]);
    catalogDown = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'http://localhost:3001/oidc/jwks') return Response.json(keySet);
      if (!url.startsWith('http://localhost:3002/products/')) throw new Error(`unexpected fetch ${url}`);
      if (catalogDown) throw new TypeError('fetch failed');
      const id = Number(url.split('/').pop());
      const price = prices.get(id);
      return price === undefined ? Response.json({ message: 'Not Found' }, { status: 404 }) : Response.json({ id, title: `Product ${id}`, price });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const send = (method: 'get' | 'post' | 'patch', path: string, token?: string, body?: object) => {
    const req = request(app.getHttpServer())[method](path);
    if (token) req.set('Authorization', token);
    return body ? req.send(body) : req;
  };

  const placeOrder = async (token: string) =>
    (await send('post', '/orders', token, { items: [{ productId: 1, quantity: 2 }, { productId: 2, quantity: 1 }] }).expect(201)).body;

  it('POST /orders saves the items with the catalog prices in status CREATED', async () => {
    const res = await send('post', '/orders', await bearer(1), { items: [{ productId: 1, quantity: 2, price: 0.01 }, { productId: 2, quantity: 1 }] }).expect(201);

    expect(res.body).toMatchObject({
      userId: 1,
      status: 'CREATED',
      items: [
        { productId: 1, title: 'Product 1', price: 10, quantity: 2 },
        { productId: 2, title: 'Product 2', price: 25.5, quantity: 1 },
      ],
    });
  });

  it('an order keeps the prices from the time it was placed', async () => {
    const token = await bearer(2);
    const order = await placeOrder(token);
    prices.set(1, 99);

    const res = await send('get', `/orders/${order.id}`, token).expect(200);

    expect(res.body.items.map((item: { price: number }) => item.price)).toEqual([10, 25.5]);
  });

  it('GET /orders and GET /orders/:id show only the orders of the logged-in user', async () => {
    const [owner, other] = [await bearer(3), await bearer(4)];
    const order = await placeOrder(owner);

    expect((await send('get', '/orders', owner).expect(200)).body).toMatchObject([{ id: order.id, items: [{}, {}] }]);
    expect((await send('get', '/orders', other).expect(200)).body).toEqual([]);
    await send('get', `/orders/${order.id}`, other).expect(404);
  });

  it('an unknown product answers 400 and saves nothing', async () => {
    const token = await bearer(5);

    const res = await send('post', '/orders', token, { items: [{ productId: 1, quantity: 1 }, { productId: 999, quantity: 1 }] }).expect(400);

    expect(res.body.message).toBe('Product 999 not found');
    expect((await send('get', '/orders', token).expect(200)).body).toEqual([]);
  });

  it('POST /orders answers 502 when the catalog is down', async () => {
    catalogDown = true;

    await send('post', '/orders', await bearer(6), { items: [{ productId: 1, quantity: 1 }] }).expect(502);
  });

  it('POST /orders with an empty list or a zero quantity answers 400', async () => {
    const token = await bearer(7);

    await send('post', '/orders', token, { items: [] }).expect(400);
    await send('post', '/orders', token, { items: [{ productId: 1, quantity: 0 }] }).expect(400);
  });

  it('a request without a token answers 401', async () => {
    await send('get', '/orders').expect(401);
    await send('post', '/orders', undefined, { items: [{ productId: 1, quantity: 1 }] }).expect(401);
  });

  it('the owner can cancel a CREATED order once', async () => {
    const token = await bearer(8);
    const order = await placeOrder(token);

    expect((await send('patch', `/orders/${order.id}`, token, { status: 'CANCELLED' }).expect(200)).body.status).toBe('CANCELLED');
    await send('patch', `/orders/${order.id}`, token, { status: 'CANCELLED' }).expect(409);
  });

  it("another user cannot cancel someone's order", async () => {
    const order = await placeOrder(await bearer(9));

    await send('patch', `/orders/${order.id}`, await bearer(10), { status: 'CANCELLED' }).expect(404);
  });

  it('only an ADMIN can mark an order PAID, and a PAID order cannot be cancelled', async () => {
    const token = await bearer(11);
    const order = await placeOrder(token);

    await send('patch', `/orders/${order.id}`, token, { status: 'PAID' }).expect(403);
    const admin = await bearer(12, ['CUSTOMER', 'ADMIN']);
    expect((await send('patch', `/orders/${order.id}`, admin, { status: 'PAID' }).expect(200)).body.status).toBe('PAID');
    await send('patch', `/orders/${order.id}`, token, { status: 'CANCELLED' }).expect(409);
  });

  it('PATCH /orders/:id with any other status answers 400', async () => {
    const token = await bearer(13);
    const order = await placeOrder(token);

    await send('patch', `/orders/${order.id}`, token, { status: 'CREATED' }).expect(400);
  });

  it('PATCH /internal/orders/:id/paid marks the order PAID only with the service key', async () => {
    const order = await placeOrder(await bearer(14));
    const markPaid = (key?: string) => {
      const req = request(app.getHttpServer()).patch(`/internal/orders/${order.id}/paid`);
      return key ? req.set('x-service-key', key) : req;
    };

    await markPaid().expect(401);
    await markPaid('wrong-service-key').expect(401);
    delete process.env.ORDER_SERVICE_KEY;
    await markPaid().expect(401);
    process.env.ORDER_SERVICE_KEY = 'order-service-key';
    expect((await markPaid('order-service-key').expect(200)).body.status).toBe('PAID');
    await markPaid('order-service-key').expect(409);
  });
});

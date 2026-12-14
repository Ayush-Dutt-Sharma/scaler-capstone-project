import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MongoDBContainer, type StartedMongoDBContainer } from '@testcontainers/mongodb';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const keys = await generateKeyPair('RS256');
const keySet = { keys: [await exportJWK(keys.publicKey)] };
const bearer = async (userId: number) =>
  `Bearer ${await new SignJWT({ userId, roles: ['CUSTOMER'] })
    .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' })
    .setIssuer('http://localhost:3001/oidc')
    .setAudience('http://localhost:3002')
    .setExpirationTime('5m')
    .sign(keys.privateKey)}`;

describe('cart routes on MongoDB', () => {
  let container: StartedMongoDBContainer;
  let app: INestApplication<App>;
  let orderApp: (init: RequestInit) => Promise<Response>;

  beforeAll(async () => {
    container = await new MongoDBContainer('mongo:8').start();
    process.env.CART_DATABASE_URL = `${container.getConnectionString()}/cart?directConnection=true`;
    const { AppModule } = await import('../app.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  }, 30_000);

  beforeEach(() => {
    orderApp = vi.fn(async () => Response.json({ id: 1, status: 'CREATED' }, { status: 201 }));
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === 'http://localhost:3001/oidc/jwks') return Response.json(keySet);
      if (url === 'http://localhost:3004/orders') return orderApp(init!);
      throw new Error(`unexpected fetch ${url}`);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const send = (method: 'get' | 'put' | 'post' | 'delete', path: string, token?: string, body?: object) => {
    const req = request(app.getHttpServer())[method](path);
    if (token) req.set('Authorization', token);
    return body ? req.send(body) : req;
  };

  const fill = async (token: string) => {
    await send('put', '/cart/items/1', token, { quantity: 2 }).expect(200);
    await send('put', '/cart/items/2', token, { quantity: 1 }).expect(200);
  };

  it('adds an item, changes its quantity and removes an item', async () => {
    const token = await bearer(1);
    await fill(token);
    await send('put', '/cart/items/1', token, { quantity: 3 }).expect(200);

    const res = await send('delete', '/cart/items/2', token).expect(200);

    expect(res.body).toEqual({ items: [{ productId: 1, quantity: 3 }] });
    expect((await send('get', '/cart', token).expect(200)).body).toEqual({ items: [{ productId: 1, quantity: 3 }] });
  });

  it('each user sees only their own cart', async () => {
    await fill(await bearer(2));

    expect((await send('get', '/cart', await bearer(3)).expect(200)).body).toEqual({ items: [] });
  });

  it('a quantity below 1 or above 100 answers 400', async () => {
    const token = await bearer(4);

    await send('put', '/cart/items/1', token, { quantity: 0 }).expect(400);
    await send('put', '/cart/items/1', token, { quantity: 101 }).expect(400);
  });

  it('a request without a token answers 401', async () => {
    await send('get', '/cart').expect(401);
    await send('post', '/cart/checkout').expect(401);
  });

  it("checkout sends the cart to the order app with the user's token and empties the cart", async () => {
    const token = await bearer(5);
    await fill(token);

    const res = await send('post', '/cart/checkout', token).expect(201);

    expect(res.body).toEqual({ id: 1, status: 'CREATED' });
    const [init] = vi.mocked(orderApp).mock.calls[0];
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authorization).toBe(token);
    expect(JSON.parse(init.body as string)).toEqual({ items: [{ productId: 1, quantity: 2 }, { productId: 2, quantity: 1 }] });
    expect((await send('get', '/cart', token).expect(200)).body).toEqual({ items: [] });
  });

  it('checkout of an empty cart answers 400 without calling the order app', async () => {
    const res = await send('post', '/cart/checkout', await bearer(6)).expect(400);

    expect(res.body.message).toBe('Cart is empty');
    expect(orderApp).not.toHaveBeenCalled();
  });

  it("checkout passes on the order app's error and keeps the cart", async () => {
    const token = await bearer(7);
    await fill(token);
    orderApp = async () => Response.json({ statusCode: 400, message: 'Product 2 not found' }, { status: 400 });

    const res = await send('post', '/cart/checkout', token).expect(400);

    expect(res.body.message).toBe('Product 2 not found');
    expect((await send('get', '/cart', token).expect(200)).body.items).toHaveLength(2);
  });

  it('checkout answers 502 and keeps the cart when the order app is down', async () => {
    const token = await bearer(8);
    await fill(token);
    orderApp = async () => {
      throw new TypeError('fetch failed');
    };

    await send('post', '/cart/checkout', token).expect(502);

    expect((await send('get', '/cart', token).expect(200)).body.items).toHaveLength(2);
  });
});

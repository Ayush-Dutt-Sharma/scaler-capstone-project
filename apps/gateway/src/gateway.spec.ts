import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const apps = { USER_AUTH_URL: 'user-auth', CATALOG_URL: 'catalog', CART_URL: 'cart', ORDER_URL: 'order', PAYMENT_URL: 'payment' };

describe('gateway', () => {
  const servers = new Map<string, Server>();
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    for (const [key, name] of Object.entries(apps)) {
      const server = createServer(async (req, res) => {
        let body = '';
        for await (const chunk of req) body += chunk;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ app: name, method: req.method, url: req.url, requestId: req.headers['x-request-id'], body }));
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      servers.set(name, server);
      process.env[key] = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    }
    const { AppModule } = await import('./app.module.js');
    app = await NestFactory.create(AppModule, { logger: false, bodyParser: false });
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  });

  afterAll(async () => {
    await app?.close();
    for (const server of servers.values()) server.close();
  });

  it.each([
    ['POST', '/auth/login', 'user-auth'],
    ['GET', '/products?sort=price,desc', 'catalog'],
    ['PUT', '/cart/items/1', 'cart'],
    ['GET', '/orders', 'order'],
    ['POST', '/payments', 'payment'],
  ])('%s %s goes to %s with its body and the request ID', async (method, path, name) => {
    const body = method === 'GET' ? '' : '{"quantity":2}';
    const res = await fetch(url + path, { method, body: body || undefined, headers: { 'content-type': 'application/json' } });
    expect(await res.json()).toEqual({ app: name, method, url: path, requestId: res.headers.get('x-request-id'), body });
  });

  it('answers paths of no app itself, so /internal/orders stays private', async () => {
    expect((await fetch(`${url}/internal/orders/1/paid`, { method: 'PATCH' })).status).toBe(404);
    expect((await fetch(`${url}/authors`)).status).toBe(404);
    expect(await (await fetch(`${url}/health`)).json()).toEqual({ status: 'ok' });
  });

  it('answers 504 while an app is down', async () => {
    await new Promise((resolve) => servers.get('cart')!.close(resolve));
    expect((await fetch(`${url}/cart`)).status).toBe(504);
  });
});

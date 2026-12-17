import { type INestApplication, NotFoundException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllExceptionsFilter } from '../all-exceptions.filter.js';
import { ProductService } from './product.service.js';
import { ProductsController } from './products.controller.js';

const fields = { title: 'Desk lamp', description: 'LED lamp', price: 20, imageUrl: 'https://example.com/lamp.png', category: 'lamps' };
const keys = await generateKeyPair('RS256');
const otherKeys = await generateKeyPair('RS256');
const keySet = { keys: [await exportJWK(keys.publicKey)] };
const bearer = async (roles: string[], { key = keys.privateKey, audience = 'http://localhost:3002' } = {}) =>
  `Bearer ${await new SignJWT({ userId: 1, roles })
    .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' })
    .setIssuer('http://localhost:3001/oidc')
    .setAudience(audience)
    .setExpirationTime('5m')
    .sign(key)}`;
const serveKeys = () => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(keySet));

describe('ProductsController', () => {
  const service = { findAll: vi.fn(), search: vi.fn(), findOne: vi.fn(), create: vi.fn() };
  let app: INestApplication<App>;

  beforeEach(async () => {
    vi.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [ProductsController],
      providers: [{ provide: ProductService, useValue: service }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  it('GET /products/1 answers 200 with the product', async () => {
    service.findOne.mockResolvedValue({ id: 1, ...fields });

    const res = await request(app.getHttpServer()).get('/products/1').expect(200);

    expect(res.body).toEqual({ id: 1, ...fields });
    expect(service.findOne).toHaveBeenCalledWith(1);
  });

  it('GET /products/abc answers 400 without calling the service', async () => {
    await request(app.getHttpServer()).get('/products/abc').expect(400);

    expect(service.findOne).not.toHaveBeenCalled();
  });

  it('POST /products with a negative price answers 400 without calling the service', async () => {
    serveKeys();

    const res = await request(app.getHttpServer())
      .post('/products')
      .set('Authorization', await bearer(['CUSTOMER', 'ADMIN']))
      .send({ ...fields, price: -5 })
      .expect(400);

    expect(res.body.message).toEqual(['price must be a positive number']);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('POST /products twice as an admin answers 201 and fetches the keys from user-auth once', async () => {
    const fetch = serveKeys();
    const admin = await bearer(['CUSTOMER', 'ADMIN']);
    service.create.mockResolvedValue({ id: 1, ...fields });

    await request(app.getHttpServer()).post('/products').set('Authorization', admin).send(fields).expect(201);
    await request(app.getHttpServer()).post('/products').set('Authorization', admin).send(fields).expect(201);

    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith('http://localhost:3001/oidc/jwks', expect.objectContaining({ method: 'GET' }));
    expect(service.create).toHaveBeenCalledWith(fields);
  });

  it('POST /products without a token answers 401 without asking user-auth', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');

    await request(app.getHttpServer()).post('/products').send(fields).expect(401);

    expect(fetch).not.toHaveBeenCalled();
    expect(service.create).not.toHaveBeenCalled();
  });

  it.each([
    ['signed with another key', { key: otherKeys.privateKey }],
    ['meant for another audience', { audience: 'test-client' }],
  ])('POST /products answers 401 for a token %s', async (_, options) => {
    serveKeys();

    await request(app.getHttpServer())
      .post('/products')
      .set('Authorization', await bearer(['CUSTOMER', 'ADMIN'], options))
      .send(fields)
      .expect(401);

    expect(service.create).not.toHaveBeenCalled();
  });

  it('POST /products as a customer answers 403 without calling the service', async () => {
    serveKeys();

    await request(app.getHttpServer()).post('/products').set('Authorization', await bearer(['CUSTOMER'])).send(fields).expect(403);

    expect(service.create).not.toHaveBeenCalled();
  });

  it('POST /products answers 502 when the keys cannot be fetched from user-auth', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));

    await request(app.getHttpServer())
      .post('/products')
      .set('Authorization', await bearer(['CUSTOMER', 'ADMIN']))
      .send(fields)
      .expect(502);

    expect(service.create).not.toHaveBeenCalled();
  });

  it('GET /products/999 answers 404 when the service finds nothing', async () => {
    service.findOne.mockRejectedValue(new NotFoundException('Product 999 not found'));

    const res = await request(app.getHttpServer()).get('/products/999').expect(404);

    expect(res.body).toMatchObject({ statusCode: 404, message: 'Product 999 not found', path: '/products/999' });
  });

  it('GET /products asks for page 0 with 10 products in id order by default', async () => {
    const page = { content: [{ id: 1, ...fields }], totalElements: 1, page: 0, size: 10 };
    service.findAll.mockResolvedValue(page);

    const res = await request(app.getHttpServer()).get('/products').expect(200);

    expect(res.body).toEqual(page);
    expect(service.findAll).toHaveBeenCalledWith({ page: 0, size: 10, sort: 'id,asc' });
  });

  it('GET /products passes the page, size, sort and price on as numbers', async () => {
    service.findAll.mockResolvedValue({ content: [], totalElements: 0, page: 3, size: 5 });

    await request(app.getHttpServer()).get('/products?page=3&size=5&sort=price,desc&minPrice=10').expect(200);

    expect(service.findAll).toHaveBeenCalledWith({ page: 3, size: 5, sort: 'price,desc', minPrice: 10 });
  });

  it.each(['page=-1', 'page=1.5', 'page=9007199254740992', 'size=0', 'size=101', 'sort=title,asc', 'sort=price'])(
    'GET /products?%s answers 400 without calling the service',
    async (query) => {
      await request(app.getHttpServer()).get(`/products?${query}`).expect(400);

      expect(service.findAll).not.toHaveBeenCalled();
    },
  );

  it('POST /products/search answers 200 with the page and fills in the paging defaults', async () => {
    const page = { content: [{ id: 1, ...fields }], totalElements: 1, page: 0, size: 10 };
    service.search.mockResolvedValue(page);

    const res = await request(app.getHttpServer())
      .post('/products/search')
      .send({ query: 'shirt', category: 'clothing', maxPrice: 50, sort: 'price,asc' })
      .expect(200);

    expect(res.body).toEqual(page);
    expect(service.search).toHaveBeenCalledWith({ page: 0, size: 10, sort: 'price,asc', query: 'shirt', category: 'clothing', maxPrice: 50 });
  });

  it.each([{ query: 5 }, { category: ['clothing'] }, { sort: 'title,asc' }, { size: 101 }, { minPrice: -1 }])(
    'POST /products/search with %j answers 400 without calling the service',
    async (body) => {
      await request(app.getHttpServer()).post('/products/search').send(body).expect(400);

      expect(service.search).not.toHaveBeenCalled();
    },
  );
});

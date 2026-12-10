import { type INestApplication, NotFoundException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { UnsecuredJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllExceptionsFilter } from '../all-exceptions.filter.js';
import { ProductService } from './product.service.js';
import { ProductsController } from './products.controller.js';

const fields = { title: 'Desk lamp', description: 'LED lamp', price: 20, imageUrl: 'https://example.com/lamp.png', category: 'lamps' };
const bearer = (roles: string[]) => `Bearer ${new UnsecuredJWT({ roles }).encode()}`;
const validated = () => vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({}));

describe('ProductsController', () => {
  const service = { findAll: vi.fn(), findOne: vi.fn(), create: vi.fn() };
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
    validated();

    const res = await request(app.getHttpServer())
      .post('/products')
      .set('Authorization', bearer(['CUSTOMER', 'ADMIN']))
      .send({ ...fields, price: -5 })
      .expect(400);

    expect(res.body.message).toEqual(['price must be a positive number']);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('POST /products as an admin answers 201 after user-auth checks the token', async () => {
    const fetch = validated();
    const admin = bearer(['CUSTOMER', 'ADMIN']);
    service.create.mockResolvedValue({ id: 1, ...fields });

    await request(app.getHttpServer()).post('/products').set('Authorization', admin).send(fields).expect(201);

    expect(fetch).toHaveBeenCalledWith('http://localhost:3001/auth/validate', {
      method: 'POST',
      headers: { Authorization: admin },
      signal: expect.any(AbortSignal),
    });
    expect(service.create).toHaveBeenCalledWith(fields);
  });

  it('POST /products without a token answers 401 without asking user-auth', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');

    await request(app.getHttpServer()).post('/products').send(fields).expect(401);

    expect(fetch).not.toHaveBeenCalled();
    expect(service.create).not.toHaveBeenCalled();
  });

  it('POST /products answers 401 when user-auth rejects the token', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 401 }));

    await request(app.getHttpServer()).post('/products').set('Authorization', 'Bearer ended-token').send(fields).expect(401);

    expect(service.create).not.toHaveBeenCalled();
  });

  it('POST /products as a customer answers 403 without calling the service', async () => {
    validated();

    await request(app.getHttpServer()).post('/products').set('Authorization', bearer(['CUSTOMER'])).send(fields).expect(403);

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
});

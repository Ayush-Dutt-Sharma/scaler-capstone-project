import { NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { Category } from './category.entity.js';
import { DbProductService } from './db-product.service.js';
import type { ElasticsearchClient } from './elasticsearch.client.js';
import type { ProductDto } from './product.dto.js';
import type { Product } from './product.entity.js';
import type { RedisClient } from './redis.client.js';

const lamps = { id: 1, name: 'lamps' } as Category;
const fields = { title: 'Desk lamp', description: 'LED lamp', price: 20, imageUrl: 'https://example.com/lamp.png' };

function setup() {
  const products = {
    findOneBy: vi.fn(async (): Promise<Product | null> => ({ id: 1, ...fields, category: Promise.resolve(lamps) }) as Product),
    create: vi.fn((product: Partial<Product>) => ({ ...product }) as Product),
    merge: vi.fn((product: Product, changes: Partial<Product>) => Object.assign(product, changes)),
    save: vi.fn(async (product: Product) => ({ ...product, id: product.id ?? 2 }) as Product),
    softRemove: vi.fn(async (product: Product) => product),
  };
  const insertCategory = {
    insert: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    orIgnore: vi.fn().mockReturnThis(),
    execute: vi.fn(),
  };
  const categories = {
    createQueryBuilder: vi.fn(() => insertCategory),
    findOneByOrFail: vi.fn(async ({ name }: { name: string }) => ({ id: 4, name }) as Category),
  };
  const elasticsearch = { createIndex: vi.fn(), save: vi.fn(async (product: ProductDto) => product), remove: vi.fn(), search: vi.fn() };
  const redis = { connect: vi.fn(), get: vi.fn(async (): Promise<ProductDto | undefined> => undefined), set: vi.fn(), del: vi.fn() };
  const service = new DbProductService(
    products as unknown as Repository<Product>,
    categories as unknown as Repository<Category>,
    elasticsearch as unknown as ElasticsearchClient,
    redis as unknown as RedisClient,
  );
  return { service, products, categories, insertCategory, elasticsearch, redis };
}

describe('DbProductService', () => {
  it('finds a product by id', async () => {
    const { service, products } = setup();

    await expect(service.findOne(1)).resolves.toEqual({ id: 1, ...fields, category: 'lamps' });
    expect(products.findOneBy).toHaveBeenCalledWith({ id: 1 });
  });

  it('throws NotFoundException for an unknown id and caches nothing', async () => {
    const { service, products, redis } = setup();
    products.findOneBy.mockResolvedValueOnce(null);

    await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('answers from the cache without reading PostgreSQL', async () => {
    const { service, products, redis } = setup();
    const cached = { id: 1, ...fields, category: 'lamps' };
    redis.get.mockResolvedValueOnce(cached);

    await expect(service.findOne(1)).resolves.toBe(cached);
    expect(redis.get).toHaveBeenCalledWith(1);
    expect(products.findOneBy).not.toHaveBeenCalled();
  });

  it('caches a product it read from PostgreSQL', async () => {
    const { service, redis } = setup();

    const product = await service.findOne(1);

    expect(redis.set).toHaveBeenCalledWith(product);
  });

  it('takes a product out of the cache after saving or deleting it', async () => {
    const { service, products, redis } = setup();

    await service.update(1, { price: 15 });
    await service.replace(1, { ...fields, category: 'lamps' });
    await service.remove(1);

    expect(redis.del.mock.calls).toEqual([[1], [1], [1]]);
    expect(products.save.mock.invocationCallOrder[0]).toBeLessThan(redis.del.mock.invocationCallOrder[0]);
    expect(products.save.mock.invocationCallOrder[1]).toBeLessThan(redis.del.mock.invocationCallOrder[1]);
    expect(products.softRemove.mock.invocationCallOrder[0]).toBeLessThan(redis.del.mock.invocationCallOrder[2]);
  });

  it('connects to Redis when the app starts', () => {
    const { service, redis } = setup();

    service.onModuleInit();

    expect(redis.connect).toHaveBeenCalled();
  });

  it('does not delete an unknown id', async () => {
    const { service, products } = setup();
    products.findOneBy.mockResolvedValueOnce(null);

    await expect(service.remove(999)).rejects.toThrow(NotFoundException);
    expect(products.softRemove).not.toHaveBeenCalled();
  });

  it('creates a product in the named category', async () => {
    const { service, products, categories, insertCategory } = setup();

    await expect(service.create({ ...fields, category: 'desks' })).resolves.toEqual({ id: 2, ...fields, category: 'desks' });
    expect(insertCategory.values).toHaveBeenCalledWith({ name: 'desks' });
    expect(insertCategory.orIgnore).toHaveBeenCalledOnce();
    expect(categories.findOneByOrFail).toHaveBeenCalledWith({ name: 'desks' });
    expect(products.save).toHaveBeenCalledOnce();
  });

  it('updates only the fields it is given', async () => {
    const { service, products, categories } = setup();

    await expect(service.update(1, { price: 15 })).resolves.toEqual({ id: 1, ...fields, price: 15, category: 'lamps' });
    expect(products.merge).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), { price: 15 });
    expect(categories.findOneByOrFail).not.toHaveBeenCalled();
  });

  it('moves a product to another category', async () => {
    const { service, categories } = setup();

    await expect(service.update(1, { category: 'desks' })).resolves.toEqual({ id: 1, ...fields, category: 'desks' });
    expect(categories.findOneByOrFail).toHaveBeenCalledWith({ name: 'desks' });
  });

  it('soft-deletes a product after reading its category', async () => {
    const { service, products } = setup();
    const loadCategory = vi.fn(async () => lamps);
    products.findOneBy.mockResolvedValueOnce({
      id: 1,
      ...fields,
      get category() {
        return loadCategory();
      },
    } as Product);

    await expect(service.remove(1)).resolves.toEqual({ id: 1, ...fields, category: 'lamps' });
    expect(products.softRemove).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    expect(loadCategory.mock.invocationCallOrder[0]).toBeLessThan(products.softRemove.mock.invocationCallOrder[0]);
  });

  it('indexes a product after saving it and takes it out of the index after deleting it', async () => {
    const { service, products, elasticsearch } = setup();

    const created = await service.create({ ...fields, category: 'lamps' });
    const updated = await service.update(1, { price: 15 });
    await service.remove(1);

    expect(elasticsearch.save.mock.calls).toEqual([[created], [updated]]);
    expect(elasticsearch.remove).toHaveBeenCalledWith(1);
    expect(products.softRemove.mock.invocationCallOrder[0]).toBeLessThan(elasticsearch.remove.mock.invocationCallOrder[0]);
  });

  it('sends a search to Elasticsearch and returns its page', async () => {
    const { service, elasticsearch } = setup();
    const page = { content: [{ id: 1, ...fields, category: 'lamps' }], totalElements: 1, page: 0, size: 10 };
    const search = { page: 0, size: 10, sort: 'id,asc', query: 'lamp' };
    elasticsearch.search.mockResolvedValue(page);

    await expect(service.search(search)).resolves.toBe(page);
    expect(elasticsearch.search).toHaveBeenCalledWith(search);
  });
});

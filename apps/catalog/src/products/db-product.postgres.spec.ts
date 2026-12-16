import { NotFoundException } from '@nestjs/common';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { DataSource, type Logger } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CreateProductAndCategory1796500609245 } from '../migrations/1796500609245-CreateProductAndCategory.js';
import { AddBaseModelColumns1796638065788 } from '../migrations/1796638065788-AddBaseModelColumns.js';
import { InheritanceDemo1796638376395 } from '../migrations/1796638376395-InheritanceDemo.js';
import { CategoryProductRelation1796639533840 } from '../migrations/1796639533840-CategoryProductRelation.js';
import { Category } from './category.entity.js';
import { DbProductService } from './db-product.service.js';
import type { ElasticsearchClient } from './elasticsearch.client.js';
import type { ProductDto } from './product.dto.js';
import { Product } from './product.entity.js';

const lamp = { title: 'Desk lamp', description: 'LED lamp', price: 20, imageUrl: 'https://example.com/lamp.png', category: 'lamps' };
const firstPage = { page: 0, size: 10, sort: 'id,asc' };
const elasticsearch = { save: async (product: ProductDto) => product, remove: async () => {} } as unknown as ElasticsearchClient;
const queries: string[] = [];
const logger: Logger = {
  logQuery: (query) => queries.push(query),
  logQueryError: () => {},
  logQuerySlow: () => {},
  logSchemaBuild: () => {},
  logMigration: () => {},
  log: () => {},
};

describe('DbProductService on PostgreSQL', () => {
  let container: StartedPostgreSqlContainer;
  let dataSource: DataSource;
  let service: DbProductService;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18').start();
    dataSource = await new DataSource({
      type: 'postgres',
      url: container.getConnectionUri(),
      entities: [Product, Category],
      migrations: [
        CreateProductAndCategory1796500609245,
        AddBaseModelColumns1796638065788,
        InheritanceDemo1796638376395,
        CategoryProductRelation1796639533840,
      ],
      migrationsRun: true,
      logger,
    }).initialize();
    service = new DbProductService(dataSource.getRepository(Product), dataSource.getRepository(Category), elasticsearch);
  }, 120_000);

  afterAll(async () => {
    await dataSource?.destroy();
    await container?.stop();
  }, 30_000);

  beforeEach(async () => {
    await dataSource.query('TRUNCATE product, category RESTART IDENTITY CASCADE');
  });

  it('saves a product and reads it back', async () => {
    const { id } = await service.create(lamp);

    await expect(service.findOne(id)).resolves.toEqual({ id, ...lamp });
  });

  it('hides a soft-deleted product but keeps its row', async () => {
    const { id } = await service.create(lamp);

    await expect(service.remove(id)).resolves.toEqual({ id, ...lamp });
    await expect(service.findOne(id)).rejects.toThrow(NotFoundException);
    await expect(service.findAll(firstPage)).resolves.toEqual({ content: [], totalElements: 0, page: 0, size: 10 });
    const row = await dataSource.getRepository(Product).findOne({ where: { id }, withDeleted: true });
    expect(row?.deletedAt).toBeInstanceOf(Date);
  });

  it('filters by a price range that includes both ends', async () => {
    for (const price of [10, 20, 30, 40]) await service.create({ ...lamp, price });

    const { content } = await service.findAll({ ...firstPage, minPrice: 20, maxPrice: 30 });

    expect(content.map((product) => product.price)).toEqual([20, 30]);
  });

  it('groups products by category in one query, with no N+1', async () => {
    await service.create(lamp);
    await service.create({ ...lamp, title: 'Floor lamp' });
    await service.create({ ...lamp, title: 'Oak desk', category: 'desks' });
    await dataSource.getRepository(Category).save({ name: 'tables' });
    queries.length = 0;

    const groups = await service.findGroupedByCategory();

    expect(groups.map(({ category, products }) => [category, products.map((product) => product.title)])).toEqual([
      ['desks', ['Oak desk']],
      ['lamps', ['Desk lamp', 'Floor lamp']],
      ['tables', []],
    ]);
    expect(queries).toHaveLength(1);
  });

  it('leaves soft-deleted products out of the groups', async () => {
    const { id } = await service.create(lamp);
    await service.create({ ...lamp, title: 'Floor lamp' });
    await service.remove(id);

    const [{ products }] = await service.findGroupedByCategory();

    expect(products.map((product) => product.title)).toEqual(['Floor lamp']);
  });

  it('pages products by price, most expensive first, with equal prices in id order', async () => {
    for (const price of [20, 10, 30, 20, 40]) await service.create({ ...lamp, price });
    const page = (n: number) => service.findAll({ page: n, size: 2, sort: 'price,desc' });
    const ids = async (n: number) => (await page(n)).content.map(({ id }) => id);

    expect(await ids(0)).toEqual([5, 3]);
    expect(await ids(1)).toEqual([4, 1]);
    expect(await ids(2)).toEqual([2]);
    expect(await page(3)).toEqual({ content: [], totalElements: 5, page: 3, size: 2 });
  });

  it('counts only the products in the price range', async () => {
    for (const price of [10, 20, 30, 40]) await service.create({ ...lamp, price });

    const { content, totalElements } = await service.findAll({ page: 0, size: 1, sort: 'price,asc', minPrice: 20 });

    expect(content.map(({ price }) => price)).toEqual([20]);
    expect(totalElements).toBe(3);
  });

  it('searches titles for "shirt" in any case, cheapest first, within the category and price range', async () => {
    const products = [
      ['Linen shirt', 30, 'clothing'],
      ['Desk lamp', 5, 'lamps'],
      ['Cotton T-SHIRT', 10, 'clothing'],
      ['Shirt hanger', 2, 'home'],
      ['Flannel Shirt', 50, 'clothing'],
    ] as const;
    for (const [title, price, category] of products) await service.create({ ...lamp, title, price, category });
    const search = (filters: { page?: number; category?: string; maxPrice?: number }) =>
      service.findAll({ page: 0, size: 2, sort: 'price,asc', query: 'shirt', ...filters });
    const titles = async (filters = {}) => (await search(filters)).content.map(({ title }) => title);

    expect(await titles()).toEqual(['Shirt hanger', 'Cotton T-SHIRT']);
    expect(await search({ page: 1 })).toMatchObject({ content: [{ title: 'Linen shirt' }, { title: 'Flannel Shirt' }], totalElements: 4 });
    expect(await titles({ category: 'clothing' })).toEqual(['Cotton T-SHIRT', 'Linen shirt']);
    expect(await search({ category: 'clothing', maxPrice: 30 })).toMatchObject({ totalElements: 2 });
  });

  it('treats % and _ in the search text as plain characters', async () => {
    for (const title of ['Desk lamp', '50% off lamp', 'lamp_2']) await service.create({ ...lamp, title });
    const titles = async (query: string) => (await service.findAll({ ...firstPage, query })).content.map(({ title }) => title);

    expect(await titles('%')).toEqual(['50% off lamp']);
    expect(await titles('_')).toEqual(['lamp_2']);
  });
});

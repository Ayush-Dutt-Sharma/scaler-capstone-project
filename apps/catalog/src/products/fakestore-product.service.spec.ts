import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { FakeStoreClient } from './fakestore.client.js';
import { FakeStoreProductService } from './fakestore-product.service.js';

const lamp = { id: 1, title: 'Desk lamp', price: 20, description: 'LED lamp', category: 'lamps', image: 'https://example.com/lamp.png' };
const firstPage = { page: 0, size: 10, sort: 'id,asc' };

function setup(answer: unknown) {
  const fakeStore = { request: vi.fn(async () => answer) };
  return new FakeStoreProductService(fakeStore as unknown as FakeStoreClient);
}

describe('FakeStoreProductService', () => {
  it('throws NotFoundException for an unknown id', async () => {
    await expect(setup(null).findOne(999)).rejects.toThrow(NotFoundException);
  });

  it('returns an empty list when no product is in the price range', async () => {
    await expect(setup([lamp]).findAll({ ...firstPage, minPrice: 100 })).resolves.toEqual({ content: [], totalElements: 0, page: 0, size: 10 });
  });

  it('pages products by price in memory, with equal prices in id order', async () => {
    const service = setup([20, 10, 30, 20, 40].map((price, i) => ({ ...lamp, id: i + 1, price })));
    const page = (n: number) => service.findAll({ page: n, size: 2, sort: 'price,desc' });
    const ids = async (n: number) => (await page(n)).content.map(({ id }) => id);

    expect(await ids(0)).toEqual([5, 3]);
    expect(await ids(1)).toEqual([4, 1]);
    expect(await ids(2)).toEqual([2]);
    expect(await page(3)).toEqual({ content: [], totalElements: 5, page: 3, size: 2 });
  });
});

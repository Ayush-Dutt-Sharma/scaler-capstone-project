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
});

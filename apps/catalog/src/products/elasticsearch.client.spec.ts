import { BadGatewayException, BadRequestException, Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ElasticsearchClient } from './elasticsearch.client.js';

const lamp = { id: 1, title: 'Desk lamp', description: 'LED lamp', price: 20, imageUrl: 'https://example.com/lamp.png', category: 'lamps' };
const shirt = { ...lamp, id: 2, title: 'Shirt', category: 'clothes' };
const answer = (...products: (typeof lamp)[]) => async () =>
  Response.json({ hits: { total: { value: products.length, relation: 'eq' }, hits: products.map((product) => ({ _source: product })) } });

describe('ElasticsearchClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('puts a saved product into the products index under its id', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ result: 'created' }, { status: 201 }));

    await expect(new ElasticsearchClient().save(lamp)).resolves.toBe(lamp);
    expect(fetch).toHaveBeenCalledWith('http://localhost:9200/products/_doc/1', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lamp),
      signal: expect.any(AbortSignal),
    });
  });

  it('still returns the product, with a warning, when Elasticsearch is down or rejects it', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(Response.json({ error: { type: 'index_not_found_exception' } }, { status: 404 }));
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const client = new ElasticsearchClient();

    await expect(client.save(lamp)).resolves.toBe(lamp);
    await expect(client.save(lamp)).resolves.toBe(lamp);
    expect(warn.mock.calls).toEqual([
      ['Could not index product 1: TypeError: fetch failed'],
      ['Could not index product 1: Error: Elasticsearch answered 404 to PUT /products/_doc/1'],
    ]);
  });

  it('deletes a removed product from the index, and one that was never indexed is no error', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ result: 'not_found' }, { status: 404 }));
    const warn = vi.spyOn(Logger.prototype, 'warn');

    await new ElasticsearchClient().remove(1);

    expect(fetch).toHaveBeenCalledWith('http://localhost:9200/products/_doc/1', expect.objectContaining({ method: 'DELETE' }));
    expect(warn).not.toHaveBeenCalled();
  });

  it('creates the products index with its mapping only when it is missing', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ acknowledged: true }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const client = new ElasticsearchClient();

    await client.createIndex();
    await client.createIndex();

    expect(fetch.mock.calls.map(([url, init]) => `${init?.method} ${url}`)).toEqual([
      'HEAD http://localhost:9200/products',
      'PUT http://localhost:9200/products',
      'HEAD http://localhost:9200/products',
    ]);
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body)).mappings.properties).toMatchObject({
      title: { type: 'text', analyzer: 'english' },
      description: { type: 'text', analyzer: 'english' },
      price: { type: 'double' },
    });
  });

  it('lets the app start when Elasticsearch is down', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});

    await expect(new ElasticsearchClient().createIndex()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith('Could not create the products index: TypeError: fetch failed');
  });

  it('reindexes by recreating the index and loading every product in one bulk request', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ acknowledged: true }))
      .mockResolvedValueOnce(Response.json({ acknowledged: true }))
      .mockResolvedValueOnce(Response.json({ errors: false, items: [] }));

    await new ElasticsearchClient().reindex([lamp, shirt]);

    expect(fetch.mock.calls.map(([url, init]) => `${init?.method} ${url}`)).toEqual([
      'DELETE http://localhost:9200/products',
      'PUT http://localhost:9200/products',
      'POST http://localhost:9200/products/_bulk?refresh=true',
    ]);
    expect(fetch.mock.calls[2][1]?.body).toBe(`{"index":{"_id":1}}\n${JSON.stringify(lamp)}\n{"index":{"_id":2}}\n${JSON.stringify(shirt)}\n`);
  });

  it('fails the reindex when Elasticsearch rejects a product', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ error: { type: 'index_not_found_exception' } }, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ acknowledged: true }))
      .mockResolvedValueOnce(Response.json({ errors: true, items: [] }));

    await expect(new ElasticsearchClient().reindex([lamp])).rejects.toThrow('Elasticsearch rejected some products');
  });

  it('leaves an empty index when there are no products', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ acknowledged: true }));

    await new ElasticsearchClient().reindex([]);

    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('searches title and description for every word, within the category and price range, sorted and paged', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ hits: { total: { value: 3, relation: 'eq' }, hits: [{ _source: shirt }, { _source: lamp }] } }));

    const page = await new ElasticsearchClient().search({
      query: 'cotton shirt',
      category: 'clothes',
      minPrice: 10,
      maxPrice: 50,
      sort: 'price,desc',
      page: 1,
      size: 2,
    });

    expect(page).toEqual({ content: [shirt, lamp], totalElements: 3, page: 1, size: 2 });
    expect(fetch).toHaveBeenCalledWith('http://localhost:9200/products/_search', expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      from: 2,
      size: 2,
      track_total_hits: true,
      query: {
        bool: {
          must: [{ multi_match: { query: 'cotton shirt', fields: ['title', 'description'], operator: 'and' } }],
          filter: [{ range: { price: { gte: 10, lte: 50 } } }, { term: { category: 'clothes' } }],
        },
      },
      sort: [{ price: 'desc' }, { id: 'desc' }],
    });
  });

  it('searches every product when no words or category are given', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ hits: { total: { value: 1, relation: 'eq' }, hits: [{ _source: lamp }] } }));

    await expect(new ElasticsearchClient().search({ page: 0, size: 10, sort: 'id,asc' })).resolves.toEqual({
      content: [lamp],
      totalElements: 1,
      page: 0,
      size: 10,
    });
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      from: 0,
      size: 10,
      track_total_hits: true,
      query: { bool: { must: [], filter: [{ range: { price: {} } }] } },
      sort: [{ id: 'asc' }, { id: 'asc' }],
    });
  });

  it('fails the search when Elasticsearch answers with an error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ error: { type: 'index_not_found_exception' } }, { status: 404 }));

    await expect(new ElasticsearchClient().search({ page: 0, size: 10, sort: 'id,asc' })).rejects.toThrow(BadGatewayException);
  });

  it('tries again with fuzziness when the exact words find nothing, so "shrt" still finds shirts', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(answer()).mockImplementationOnce(answer(shirt));

    await expect(new ElasticsearchClient().search({ page: 0, size: 10, sort: 'id,asc', query: 'shrt' })).resolves.toEqual({
      content: [shirt],
      totalElements: 1,
      page: 0,
      size: 10,
    });
    expect(fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).query.bool.must)).toEqual([
      [{ multi_match: { query: 'shrt', fields: ['title', 'description'], operator: 'and' } }],
      [{ multi_match: { query: 'shrt', fields: ['title', 'description'], operator: 'and', fuzziness: 'AUTO' } }],
    ]);
  });

  it.each([
    ['the exact words find products', { query: 'lamp' }, [lamp]],
    ['there are no words to correct', { category: 'hats' }, []],
  ])('searches only once when %s', async (_, filters, products) => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(answer(...products));

    await new ElasticsearchClient().search({ page: 0, size: 10, sort: 'id,asc', ...filters });

    expect(fetch).toHaveBeenCalledOnce();
  });

  it('refuses a page past the first 10000 results without asking Elasticsearch', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(answer());
    const client = new ElasticsearchClient();

    await expect(client.search({ page: 99, size: 100, sort: 'id,asc' })).resolves.toMatchObject({ page: 99, size: 100 });
    await expect(client.search({ page: 100, size: 100, sort: 'id,asc' })).rejects.toThrow(BadRequestException);
    expect(fetch).toHaveBeenCalledOnce();
  });
});

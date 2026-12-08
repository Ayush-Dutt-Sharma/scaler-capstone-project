import { BadGatewayException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeStoreClient } from './fakestore.client.js';

describe('FakeStoreClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the request and returns the parsed JSON', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ id: 21, title: 'Desk lamp' }));

    await expect(new FakeStoreClient().request('', 'POST', { title: 'Desk lamp' })).resolves.toEqual({ id: 21, title: 'Desk lamp' });
    expect(fetch).toHaveBeenCalledWith('https://fakestoreapi.com/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"title":"Desk lamp"}',
      signal: expect.any(AbortSignal),
    });
  });

  it('returns null when FakeStore sends an empty body', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(''));

    await expect(new FakeStoreClient().request('/999')).resolves.toBeNull();
  });

  it('throws BadGatewayException when FakeStore answers 404', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));

    await expect(new FakeStoreClient().request('/1')).rejects.toThrow(BadGatewayException);
  });

  it('throws BadGatewayException when the request times out', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));

    await expect(new FakeStoreClient().request('/1')).rejects.toThrow(BadGatewayException);
    expect(timeout).toHaveBeenCalledWith(5000);
  });
});

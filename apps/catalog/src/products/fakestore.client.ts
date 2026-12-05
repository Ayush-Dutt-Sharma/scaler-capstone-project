import { Injectable } from '@nestjs/common';

const FAKESTORE_URL = 'https://fakestoreapi.com/products';

@Injectable()
export class FakeStoreClient {
  async request<T>(path: string, method = 'GET', body?: object): Promise<T> {
    const res = await fetch(FAKESTORE_URL + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5000),
    });
    return res.json() as Promise<T>;
  }
}

import { BadGatewayException, Injectable } from '@nestjs/common';

const FAKESTORE_URL = 'https://fakestoreapi.com/products';

@Injectable()
export class FakeStoreClient {
  async request<T>(path: string, method = 'GET', body?: object): Promise<T> {
    try {
      const res = await fetch(FAKESTORE_URL + path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`FakeStore answered ${res.status}`);
      const text = await res.text();
      return JSON.parse(text || 'null');
    } catch (error) {
      throw new BadGatewayException('FakeStore request failed', { cause: error });
    }
  }
}

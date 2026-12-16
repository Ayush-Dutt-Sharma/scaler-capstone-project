import { Injectable, Logger } from '@nestjs/common';
import type { ProductDto } from './product.dto.js';

const ELASTICSEARCH_URL = process.env.ELASTICSEARCH_URL ?? 'http://localhost:9200';

const mappings = {
  properties: {
    id: { type: 'integer' },
    title: { type: 'text' },
    description: { type: 'text' },
    price: { type: 'double' },
    imageUrl: { type: 'keyword', index: false },
    category: { type: 'keyword' },
  },
};

@Injectable()
export class ElasticsearchClient {
  private readonly logger = new Logger(ElasticsearchClient.name);

  createIndex() {
    return this.tryTo('create the products index', async () => {
      const { status } = await this.request('HEAD', '/products');
      if (status === 404) await this.request('PUT', '/products', JSON.stringify({ mappings }));
    });
  }

  async save(product: ProductDto) {
    await this.tryTo(`index product ${product.id}`, () => this.request('PUT', `/products/_doc/${product.id}`, JSON.stringify(product)));
    return product;
  }

  remove(id: number) {
    return this.tryTo(`remove product ${id} from the index`, () => this.request('DELETE', `/products/_doc/${id}`));
  }

  async reindex(products: ProductDto[]) {
    await this.request('DELETE', '/products');
    await this.request('PUT', '/products', JSON.stringify({ mappings }));
    if (!products.length) return;
    const lines = products.flatMap((product) => [{ index: { _id: product.id } }, product]);
    const res = await this.request('POST', '/products/_bulk?refresh=true', lines.map((line) => JSON.stringify(line)).join('\n') + '\n');
    if ((await res.json()).errors) throw new Error('Elasticsearch rejected some products');
  }

  private async request(method: string, path: string, body?: string) {
    const res = await fetch(ELASTICSEARCH_URL + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.timeout(5000),
    });
    const missing = res.status === 404 && (method === 'HEAD' || method === 'DELETE');
    if (!res.ok && !missing) throw new Error(`Elasticsearch answered ${res.status} to ${method} ${path}`);
    return res;
  }

  private async tryTo(action: string, run: () => Promise<unknown>) {
    try {
      await run();
    } catch (error) {
      this.logger.warn(`Could not ${action}: ${error}`);
    }
  }
}

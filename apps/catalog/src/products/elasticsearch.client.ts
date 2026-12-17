import { BadGatewayException, BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { ProductDto, ProductPageDto, ProductSearchDto } from './product.dto.js';

const ELASTICSEARCH_URL = process.env.ELASTICSEARCH_URL ?? 'http://localhost:9200';

const mappings = {
  properties: {
    id: { type: 'integer' },
    title: { type: 'text', analyzer: 'english' },
    description: { type: 'text', analyzer: 'english' },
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

  async search(search: ProductSearchDto): Promise<ProductPageDto> {
    if ((search.page + 1) * search.size > 10_000) throw new BadRequestException('Search can only reach the first 10000 results');
    try {
      const page = await this.find(search);
      return page.totalElements || !search.query ? page : await this.find(search, 'AUTO');
    } catch (error) {
      throw new BadGatewayException('Elasticsearch request failed', { cause: error });
    }
  }

  private async find({ page, size, sort, query, category, minPrice, maxPrice }: ProductSearchDto, fuzziness?: string): Promise<ProductPageDto> {
    const [field, order] = sort.split(',');
    const body = {
      from: page * size,
      size,
      track_total_hits: true,
      query: {
        bool: {
          must: query ? [{ multi_match: { query, fields: ['title', 'description'], operator: 'and', fuzziness } }] : [],
          filter: [{ range: { price: { gte: minPrice, lte: maxPrice } } }, ...(category ? [{ term: { category } }] : [])],
        },
      },
      sort: [{ [field]: order }, { id: order }],
    };
    const res = await this.request('POST', '/products/_search', JSON.stringify(body));
    const { hits }: { hits: { total: { value: number }; hits: { _source: ProductDto }[] } } = await res.json();
    return { content: hits.hits.map((hit) => hit._source), totalElements: hits.total.value, page, size };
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

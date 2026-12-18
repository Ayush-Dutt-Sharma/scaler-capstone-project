import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { createClient } from 'redis';
import type { ProductDto } from './product.dto.js';

@Injectable()
export class RedisClient implements OnModuleDestroy {
  private readonly logger = new Logger(RedisClient.name);
  private readonly redis = createClient({ url: process.env.REDIS_URL ?? 'redis://localhost:6379', disableOfflineQueue: true }).on(
    'error',
    (error) => this.logger.warn(`Redis connection failed: ${error.code ?? error}`),
  );

  connect() {
    return this.tryTo('connect to Redis', () => this.redis.connect());
  }

  async get(id: number): Promise<ProductDto | undefined> {
    const product = await this.tryTo(`read product ${id} from the cache`, () => this.redis.get(`product:${id}`));
    return product ? JSON.parse(product) : undefined;
  }

  async set(product: ProductDto) {
    await this.tryTo(`cache product ${product.id}`, () =>
      this.redis.set(`product:${product.id}`, JSON.stringify(product), { expiration: { type: 'EX', value: 10 * 60 } }),
    );
  }

  async del(id: number) {
    await this.tryTo(`remove product ${id} from the cache`, () => this.redis.del(`product:${id}`));
  }

  onModuleDestroy() {
    if (this.redis.isOpen) this.redis.destroy();
  }

  private async tryTo<T>(action: string, run: () => Promise<T>) {
    try {
      return await run();
    } catch (error) {
      this.logger.warn(`Could not ${action}: ${error}`);
    }
  }
}

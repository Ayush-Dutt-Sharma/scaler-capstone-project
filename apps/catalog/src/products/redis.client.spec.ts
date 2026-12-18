import { Logger } from '@nestjs/common';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { createClient } from 'redis';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ProductDto } from './product.dto.js';
import { RedisClient } from './redis.client.js';

const lamp: ProductDto = { id: 1, title: 'Desk lamp', description: 'LED lamp', price: 20, imageUrl: 'https://example.com/lamp.png', category: 'lamps' };

describe('RedisClient', () => {
  let container: StartedRedisContainer;
  let redis: RedisClient;

  beforeAll(async () => {
    container = await new RedisContainer('redis:8').start();
    vi.stubEnv('REDIS_URL', container.getConnectionUrl());
    redis = new RedisClient();
    await redis.connect();
  }, 120_000);

  afterAll(async () => {
    redis?.onModuleDestroy();
    await container?.stop();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  }, 30_000);

  it('caches a product for 10 minutes', async () => {
    await redis.set(lamp);

    await expect(redis.get(1)).resolves.toEqual(lamp);
    const raw = await createClient({ url: container.getConnectionUrl() }).connect();
    const ttl = await raw.ttl('product:1');
    raw.destroy();
    expect(ttl).toBeGreaterThan(590);
    expect(ttl).toBeLessThanOrEqual(600);
  });

  it('deletes only the product it is given', async () => {
    const chair = { ...lamp, id: 2, title: 'Chair' };
    await redis.set(lamp);
    await redis.set(chair);

    await redis.del(1);

    await expect(redis.get(1)).resolves.toBeUndefined();
    await expect(redis.get(2)).resolves.toEqual(chair);
  });

  it('answers at once, with a warning, while Redis is down', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:1');
    const down = new RedisClient();
    const connecting = down.connect();

    await expect(down.get(1)).resolves.toBeUndefined();
    await down.set(lamp);
    await down.del(1);
    down.onModuleDestroy();
    await connecting;

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Could not read product 1 from the cache'));
  });
});

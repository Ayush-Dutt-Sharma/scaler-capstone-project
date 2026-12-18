# Benchmarks

## GET /products/1, with and without the Redis cache

`npm run bench -w apps/catalog` runs autocannon for 30 seconds against `GET http://localhost:3002/products/1` with 10 connections.

| | Requests per second (average) | p99 latency |
|---|---|---|
| Cache off | 4,960 | 3 ms |
| Cache on | 14,501 | 1 ms |

With the cache, the catalog answered 2.9 times as many requests per second. During the cache-on run Redis counted 435,027 hits and 0 misses.

How it was run, on 18 December 2026:

- Cache off: the catalog at commit 6c4b21c, before the cache. Cache on: commit 7b732be.
- The catalog was built with `npm run build -w apps/catalog` and started with `node dist/main.js`, with `PRODUCT_SOURCE=db` and `DB_LOGGING=false`.
- PostgreSQL 18 and Redis 8 ran in Docker Desktop on the same MacBook Pro (Apple M1 Max, 64 GB), with Node.js 24.23.0.
- Each measured run came after a 5-second warm-up run that is not counted.

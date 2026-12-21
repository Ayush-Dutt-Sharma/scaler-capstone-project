import { type INestApplication, type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MonitoringModule } from './monitoring.js';

class TestAppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply((_req: IncomingMessage, res: ServerResponse) => res.writeHead(403).end()).forRoutes('private');
  }
}
Module({ imports: [MonitoringModule] })(TestAppModule);

describe('health and metrics routes', () => {
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    app = await NestFactory.create(TestAppModule, { logger: false });
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /health answers 200 with status ok', async () => {
    const res = await fetch(`${url}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  it("GET /metrics counts answered requests by method and status code, also those the app's own middleware turns away", async () => {
    await fetch(`${url}/nothing-here`, { method: 'POST' });
    await fetch(`${url}/private`);
    const res = await fetch(`${url}/metrics`);
    expect(res.headers.get('content-type')).toBe('text/plain; version=0.0.4; charset=utf-8');
    const text = await res.text();
    expect(text).toContain('http_request_duration_seconds_count{method="POST",status_code="404"} 1');
    expect(text).toContain('http_request_duration_seconds_count{method="GET",status_code="403"} 1');
    expect(text).toContain('http_request_duration_seconds_bucket{le="0.005",method="POST",status_code="404"}');
    expect(text).toContain('process_cpu_seconds_total');
  });
});

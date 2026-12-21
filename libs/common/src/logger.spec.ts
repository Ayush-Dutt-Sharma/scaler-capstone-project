import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { pinoHttp } from 'pino-http';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { httpLogOptions } from './logger.js';

const lines: any[] = [];
const log = pinoHttp(
  httpLogOptions,
  new Writable({
    write(chunk, _encoding, done) {
      lines.push(JSON.parse(String(chunk)));
      done();
    },
  }),
);
const server = createServer((req, res) => {
  log(req, res);
  req.log.info('handled');
  res.setHeader('set-cookie', 'token=secret-cookie');
  res.end();
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

describe('HTTP logs', () => {
  beforeEach(() => {
    lines.length = 0;
  });

  afterAll(() => {
    server.close();
  });

  it('keeps an incoming x-request-id, sends it back and puts it on every line, with secrets hidden', async () => {
    const res = await fetch(url, {
      headers: {
        'x-request-id': 'abc-123',
        authorization: 'Bearer secret-token',
        cookie: 'token=secret-cookie',
        'x-service-key': 'secret-key',
        'x-csrf-token': 'secret-csrf',
      },
    });
    expect(res.headers.get('x-request-id')).toBe('abc-123');
    await vi.waitFor(() => expect(lines).toHaveLength(2));
    expect(lines.map((line) => [line.msg, line.req.id])).toEqual([
      ['handled', 'abc-123'],
      ['request completed', 'abc-123'],
    ]);
    expect(lines[1].req.headers.authorization).toBe('[Redacted]');
    expect(lines[1].res.headers['set-cookie']).toBe('[Redacted]');
    expect(JSON.stringify(lines)).not.toContain('secret');
  });

  it('makes a new request id when the request has none', async () => {
    const res = await fetch(url);
    const id = res.headers.get('x-request-id');
    expect(id).toHaveLength(36);
    await vi.waitFor(() => expect(lines).toHaveLength(2));
    expect(lines[1].req.id).toBe(id);
  });
});

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { decodeJwt, SignJWT } from 'jose';
import { createHash, generateKeyPairSync } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CreateUserRoleSession1796833669717 } from '../migrations/1796833669717-CreateUserRoleSession.js';

const password = 'a long test password';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

describe('auth routes on PostgreSQL', () => {
  let container: StartedPostgreSqlContainer;
  let dataSource: DataSource;
  let app: INestApplication<App>;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18').start();
    dataSource = await new DataSource({
      type: 'postgres',
      url: container.getConnectionUri(),
      migrations: [CreateUserRoleSession1796833669717],
      migrationsRun: true,
    }).initialize();
    process.env.USER_AUTH_DATABASE_URL = container.getConnectionUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.CSRF_SECRET = 'test-csrf-secret';
    process.env.OIDC_JWKS = JSON.stringify({
      keys: [generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'jwk' })],
    });
    process.env.OIDC_COOKIE_KEY = 'test-cookie-key';
    const { AppModule } = await import('../app.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await dataSource?.destroy();
    await container?.stop();
  }, 30_000);

  afterEach(() => {
    vi.useRealTimers();
  });

  const post = (path: string, body: object = {}, token?: string) => {
    const req = request(app.getHttpServer()).post(path).send(body);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  const login = async (email: string) => {
    await post('/auth/signup', { email, password }).expect(201);
    const res = await post('/auth/login', { email, password }).expect(200);
    return res.body.token as string;
  };

  const sessionStatus = async (token: string) => {
    const [session] = await dataSource.query('SELECT status FROM sessions WHERE "tokenHash" = $1', [sha256(token)]);
    return session?.status;
  };

  const csrfFor = async (token: string) => {
    const res = await request(app.getHttpServer()).get('/auth/csrf-token').set('Cookie', `token=${token}`).expect(200);
    return { csrfToken: res.body.csrfToken as string, csrfCookie: res.get('Set-Cookie')![0].split(';')[0] };
  };

  it('POST /auth/signup answers 201 and stores a bcrypt hash, never the password', async () => {
    const res = await post('/auth/signup', { email: 'new@example.com', password }).expect(201);

    expect(res.body).toEqual({ id: expect.any(Number), email: 'new@example.com' });
    const [{ passwordHash }] = await dataSource.query('SELECT "passwordHash" FROM users WHERE email = $1', ['new@example.com']);
    expect(passwordHash).toMatch(/^\$2[aby]\$10\$/);
    expect(passwordHash).not.toContain(password);
  });

  it('POST /auth/signup answers 409 for an e-mail that is already registered', async () => {
    await post('/auth/signup', { email: 'twice@example.com', password }).expect(201);

    await post('/auth/signup', { email: 'twice@example.com', password }).expect(409);
  });

  it('POST /auth/signup ignores a roles field and gives only CUSTOMER', async () => {
    await post('/auth/signup', { email: 'sneaky@example.com', password, roles: ['ADMIN'] }).expect(201);

    const res = await post('/auth/login', { email: 'sneaky@example.com', password }).expect(200);

    expect(decodeJwt(res.body.token).roles).toEqual(['CUSTOMER']);
  });

  it('POST /auth/login answers 200 with a one-hour JWT and saves an ACTIVE session', async () => {
    const token = await login('login@example.com');

    const claims = decodeJwt(token);
    expect(claims).toMatchObject({ email: 'login@example.com', roles: ['CUSTOMER'] });
    expect(claims.exp).toBe(claims.iat! + 3600);
    expect(await sessionStatus(token)).toBe('ACTIVE');
  });

  it('POST /auth/login answers 401 for a wrong password', async () => {
    await post('/auth/signup', { email: 'wrong@example.com', password }).expect(201);

    await post('/auth/login', { email: 'wrong@example.com', password: 'not the password' }).expect(401);
  });

  it('POST /auth/validate answers 200 with the sub, email and roles', async () => {
    const token = await login('valid@example.com');

    const res = await post('/auth/validate', {}, token).expect(200);

    expect(res.body).toEqual({ sub: decodeJwt(token).sub, email: 'valid@example.com', roles: ['CUSTOMER'] });
  });

  it('POST /auth/validate answers 401 without a token', async () => {
    await post('/auth/validate').expect(401);
  });

  it('POST /auth/validate answers 401 for a token signed with another secret, even with an ACTIVE session', async () => {
    const { sub } = decodeJwt(await login('forger@example.com'));
    const forged = await new SignJWT({ email: 'forger@example.com', roles: ['CUSTOMER', 'ADMIN'] })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(sub!)
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('another-secret'));
    await dataSource.query(`INSERT INTO sessions ("userId", "tokenHash", "expiresAt") VALUES ($1, $2, now() + interval '1 hour')`, [
      sub,
      sha256(forged),
    ]);

    await post('/auth/validate', {}, forged).expect(401);
  });

  it('POST /auth/validate answers 401 once the hour is over', async () => {
    const token = await login('late@example.com');
    vi.setSystemTime(Date.now() + 61 * 60 * 1000);

    await post('/auth/validate', {}, token).expect(401);
  });

  it('POST /auth/logout answers 204, then the same token gets 401 from validate and logout', async () => {
    const token = await login('logout@example.com');

    await post('/auth/logout', {}, token).expect(204);

    expect(await sessionStatus(token)).toBe('ENDED');
    await post('/auth/validate', {}, token).expect(401);
    await post('/auth/logout', {}, token).expect(401);
  });

  it('POST /auth/login also sets the token in an httpOnly, Secure, SameSite=Lax cookie for one hour', async () => {
    await post('/auth/signup', { email: 'cookie@example.com', password }).expect(201);

    const res = await post('/auth/login', { email: 'cookie@example.com', password }).expect(200);

    expect(res.get('Set-Cookie')![0].split('; ')).toEqual(
      expect.arrayContaining([`token=${res.body.token}`, 'Max-Age=3600', 'Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax']),
    );
  });

  it('a POST with the login cookie but no CSRF token answers 403 and keeps the session', async () => {
    const token = await login('no-csrf@example.com');

    await post('/auth/logout').set('Cookie', `token=${token}`).expect(403);

    expect(await sessionStatus(token)).toBe('ACTIVE');
  });

  it('a POST with the login cookie and its CSRF token logs out and clears the cookie', async () => {
    const token = await login('csrf@example.com');
    const { csrfToken, csrfCookie } = await csrfFor(token);

    const res = await post('/auth/logout').set('Cookie', [`token=${token}`, csrfCookie]).set('x-csrf-token', csrfToken).expect(204);

    expect(res.get('Set-Cookie')![0]).toContain('token=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    expect(await sessionStatus(token)).toBe('ENDED');
  });

  it('a CSRF token made for another login cookie answers 403', async () => {
    const token = await login('victim@example.com');
    const { csrfToken, csrfCookie } = await csrfFor(await login('attacker@example.com'));

    await post('/auth/logout').set('Cookie', [`token=${token}`, csrfCookie]).set('x-csrf-token', csrfToken).expect(403);

    expect(await sessionStatus(token)).toBe('ACTIVE');
  });

  it('a POST with an Authorization header needs no CSRF token and ignores the login cookie', async () => {
    const token = await login('header@example.com');

    await post('/auth/validate', {}, token).set('Cookie', `token=${token}`).expect(200);
    await post('/auth/validate').set('Authorization', 'Basic abc').set('Cookie', `token=${token}`).expect(401);
  });
});

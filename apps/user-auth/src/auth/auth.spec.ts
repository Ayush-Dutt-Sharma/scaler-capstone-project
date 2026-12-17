import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { decodeJwt, decodeProtectedHeader, SignJWT } from 'jose';
import { createHash, generateKeyPairSync } from 'node:crypto';
import Provider from 'oidc-provider';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { KafkaProducer } from '../kafka.producer.js';
import { CreateUserRoleSession1796833669717 } from '../migrations/1796833669717-CreateUserRoleSession.js';
import { CreateOidcPayloads1796919630000 } from '../migrations/1796919630000-CreateOidcPayloads.js';
import { NullablePasswordHash1796927247219 } from '../migrations/1796927247219-NullablePasswordHash.js';
import { OidcAdapter } from '../oidc/oidc.adapter.js';

const password = 'a long test password';
const publish = vi.fn();
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const postman = 'https://oauth.pstmn.io/v1/callback';
const googleKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
const googleMetadata = {
  issuer: 'https://accounts.google.com',
  authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  token_endpoint: 'https://oauth2.googleapis.com/token',
  authorization_response_iss_parameter_supported: true,
};

describe('auth routes on PostgreSQL', () => {
  let container: StartedPostgreSqlContainer;
  let dataSource: DataSource;
  let app: INestApplication<App>;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18').start();
    dataSource = await new DataSource({
      type: 'postgres',
      url: container.getConnectionUri(),
      migrations: [CreateUserRoleSession1796833669717, CreateOidcPayloads1796919630000, NullablePasswordHash1796927247219],
      migrationsRun: true,
    }).initialize();
    process.env.USER_AUTH_DATABASE_URL = container.getConnectionUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.CSRF_SECRET = 'test-csrf-secret';
    process.env.OIDC_JWKS = Buffer.from(
      JSON.stringify({ keys: [generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'jwk' })] }),
    ).toString('base64');
    process.env.OIDC_COOKIE_KEY = 'test-cookie-key';
    process.env.GOOGLE_CLIENT_ID = 'google-client-id';
    process.env.GOOGLE_CLIENT_SECRET = 'google-client-secret';
    await new OidcAdapter('Client', dataSource).upsert('test-client', {
      client_id: 'test-client',
      client_secret: 'test-client-secret',
      redirect_uris: [postman],
    });
    const { AppModule } = await import('../app.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(KafkaProducer).useValue({ publish }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    app.use('/oidc', app.get(Provider).callback());
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await dataSource?.destroy();
    await container?.stop();
  }, 30_000);

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    publish.mockClear();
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

  const authorize = async (query: Record<string, string> = {}) => {
    const agent = request.agent(app.getHttpServer());
    const res = await agent
      .get('/oidc/auth')
      .query({ client_id: 'test-client', response_type: 'code', scope: 'openid', redirect_uri: postman, ...query })
      .expect(303);
    return { agent, location: res.headers.location as string };
  };

  const follow = async (agent: ReturnType<typeof request.agent>, location: string): Promise<URLSearchParams> => {
    if (location.startsWith(postman)) return new URL(location).searchParams;
    const { pathname, search } = new URL(location, 'http://localhost:3001');
    return follow(agent, (await agent.get(pathname + search).expect(303)).headers.location);
  };

  const accessToken = async (code: string) => {
    const res = await request(app.getHttpServer())
      .post('/oidc/token')
      .auth('test-client', 'test-client-secret')
      .type('form')
      .send({ grant_type: 'authorization_code', code, redirect_uri: postman })
      .expect(200);
    return res.body.access_token as string;
  };

  const fakeGoogle = (claims: object) => {
    const tokenRequests: URLSearchParams[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (String(url) === 'https://accounts.google.com/.well-known/openid-configuration') return Response.json(googleMetadata);
      tokenRequests.push(new URLSearchParams(init?.body as URLSearchParams));
      const idToken = await new SignJWT({ ...claims })
        .setProtectedHeader({ alg: 'RS256' })
        .setIssuer('https://accounts.google.com')
        .setAudience('google-client-id')
        .setSubject('google-user')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(googleKey);
      return Response.json({ access_token: 'google-access-token', token_type: 'Bearer', id_token: idToken });
    });
    return tokenRequests;
  };

  const signInWithGoogle = async (googleAnswer: Record<string, string> = { code: 'google-code' }) => {
    const { agent, location } = await authorize();
    const google = new URL((await agent.get(`${location}/google`).expect(303)).headers.location);
    const back = await agent
      .get('/interaction/google/callback')
      .query({ iss: googleMetadata.issuer, state: google.searchParams.get('state'), ...googleAnswer })
      .expect(303);
    return { google, params: await follow(agent, back.headers.location) };
  };

  it('POST /auth/signup answers 201 and stores a bcrypt hash, never the password', async () => {
    const res = await post('/auth/signup', { email: 'new@example.com', password }).expect(201);

    expect(res.body).toEqual({ id: expect.any(Number), email: 'new@example.com' });
    const [{ passwordHash }] = await dataSource.query('SELECT "passwordHash" FROM users WHERE email = $1', ['new@example.com']);
    expect(passwordHash).toMatch(/^\$2[aby]\$10\$/);
    expect(passwordHash).not.toContain(password);
    expect(publish).toHaveBeenCalledExactlyOnceWith('user.signed-up', String(res.body.id), { id: res.body.id, email: 'new@example.com' });
  });

  it('POST /auth/signup answers 409 for an e-mail that is already registered', async () => {
    await post('/auth/signup', { email: 'twice@example.com', password }).expect(201);

    await post('/auth/signup', { email: 'twice@example.com', password }).expect(409);
    expect(publish).toHaveBeenCalledOnce();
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

  it('a password sign-in on the OIDC server ends in a catalog access token with the user id and roles', async () => {
    const { body: user } = await post('/auth/signup', { email: 'oidc@example.com', password }).expect(201);
    const { agent, location } = await authorize();

    const signedIn = await agent.post(location).type('form').send({ email: 'oidc@example.com', password }).expect(303);
    const token = await accessToken((await follow(agent, signedIn.headers.location)).get('code')!);

    expect(decodeProtectedHeader(token).typ).toBe('at+jwt');
    expect(decodeJwt(token)).toMatchObject({
      iss: 'http://localhost:3001/oidc',
      aud: 'http://localhost:3002',
      sub: String(user.id),
      userId: user.id,
      roles: ['CUSTOMER'],
    });
  });

  it('the sign-in page answers 401 for a wrong password and still links to Google', async () => {
    await post('/auth/signup', { email: 'oidc-wrong@example.com', password }).expect(201);
    const { agent, location } = await authorize();

    const res = await agent.post(location).type('form').send({ email: 'oidc-wrong@example.com', password: 'not the password' }).expect(401);

    expect(res.text).toContain('Wrong e-mail or password');
    expect(res.text).toContain(`href="${location}/google"`);
  });

  it('the OIDC server sends invalid_target back for a resource other than the catalog', async () => {
    const { location } = await authorize({ resource: 'https://other-api.example.com' });

    expect(new URL(location).searchParams.get('error')).toBe('invalid_target');
  });

  it('a first Google sign-in uses PKCE, creates a CUSTOMER without a password and signs them in', async () => {
    const tokenRequests = fakeGoogle({ email: 'google@example.com', email_verified: true });

    const { google, params } = await signInWithGoogle();

    expect(google.origin + google.pathname).toBe(googleMetadata.authorization_endpoint);
    expect(Object.fromEntries(google.searchParams)).toMatchObject({
      client_id: 'google-client-id',
      redirect_uri: 'http://localhost:3001/interaction/google/callback',
      scope: 'openid email',
      code_challenge_method: 'S256',
    });
    expect(google.searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(tokenRequests[0].get('code_verifier')!).digest('base64url'),
    );
    const claims = decodeJwt(await accessToken(params.get('code')!));
    expect(claims.roles).toEqual(['CUSTOMER']);
    expect(await dataSource.query('SELECT email, "passwordHash" FROM users WHERE id = $1', [claims.userId])).toEqual([
      { email: 'google@example.com', passwordHash: null },
    ]);
    expect(publish).toHaveBeenCalledExactlyOnceWith('user.signed-up', String(claims.userId), { id: claims.userId, email: 'google@example.com' });
    await post('/auth/login', { email: 'google@example.com', password }).expect(401);
  });

  it('a Google sign-in with a registered e-mail signs in that user', async () => {
    const { body: user } = await post('/auth/signup', { email: 'both@example.com', password }).expect(201);
    fakeGoogle({ email: 'both@example.com', email_verified: true });

    const { params } = await signInWithGoogle();

    expect(decodeJwt(await accessToken(params.get('code')!)).userId).toBe(user.id);
    expect(publish).toHaveBeenCalledOnce();
  });

  it.each([
    ['an unverified e-mail', { code: 'google-code' }],
    ['a cancel on Google', { error: 'access_denied' }],
  ])('a Google sign-in with %s sends access_denied to the client and creates no user', async (_, googleAnswer) => {
    fakeGoogle({ email: 'unverified@example.com', email_verified: false });

    const { params } = await signInWithGoogle(googleAnswer);

    expect(params.get('error')).toBe('access_denied');
    expect(await dataSource.query('SELECT id FROM users WHERE email = $1', ['unverified@example.com'])).toEqual([]);
    expect(publish).not.toHaveBeenCalled();
  });
});

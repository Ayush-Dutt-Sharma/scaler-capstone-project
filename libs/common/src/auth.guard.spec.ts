import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('gets the keys from USER_AUTH_URL and compares the issuer with OIDC_ISSUER', async () => {
  vi.stubEnv('USER_AUTH_URL', 'http://user-auth:3001');
  vi.stubEnv('OIDC_ISSUER', 'http://localhost:3001/oidc');
  const { AuthGuard } = await import('./auth.guard.js');
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const keySet = { keys: [await exportJWK(publicKey)] };
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(keySet));
  const guard = new AuthGuard();
  const check = async (issuer: string) => {
    const token = await new SignJWT({ userId: 1, roles: ['CUSTOMER'] })
      .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' })
      .setIssuer(issuer)
      .setAudience('http://localhost:3002')
      .setExpirationTime('5m')
      .sign(privateKey);
    const request = { headers: { authorization: `Bearer ${token}` } };
    return guard.canActivate({ switchToHttp: () => ({ getRequest: () => request }) } as ExecutionContext);
  };

  await expect(check('http://localhost:3001/oidc')).resolves.toBe(true);
  await expect(check('http://user-auth:3001/oidc')).rejects.toThrow(UnauthorizedException);
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual(['http://user-auth:3001/oidc/jwks']);
});

import { BadGatewayException, CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { createRemoteJWKSet, errors, jwtVerify } from 'jose';

const USER_AUTH_URL = process.env.USER_AUTH_URL ?? 'http://localhost:3001';
const KEY_SET_ERRORS = ['ERR_JOSE_GENERIC', 'ERR_JWKS_TIMEOUT', 'ERR_JWKS_INVALID'];

@Injectable()
export class AdminGuard implements CanActivate {
  private readonly keys = createRemoteJWKSet(new URL(`${USER_AUTH_URL}/oidc/jwks`));

  async canActivate(context: ExecutionContext) {
    const authorization: string | undefined = context.switchToHttp().getRequest().headers.authorization;
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException();
    const { payload } = await jwtVerify<{ roles?: string[] }>(authorization.slice(7), this.keys, {
      issuer: `${USER_AUTH_URL}/oidc`,
      audience: process.env.CATALOG_URL ?? 'http://localhost:3002',
      typ: 'at+jwt',
    }).catch((error) => {
      throw error instanceof errors.JOSEError && !KEY_SET_ERRORS.includes(error.code)
        ? new UnauthorizedException()
        : new BadGatewayException('user-auth request failed', { cause: error });
    });
    if (!payload.roles?.includes('ADMIN')) throw new ForbiddenException('ADMIN role required');
    return true;
  }
}

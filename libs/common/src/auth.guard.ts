import { BadGatewayException, CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { createRemoteJWKSet, errors, jwtVerify } from 'jose';

const USER_AUTH_URL = process.env.USER_AUTH_URL ?? 'http://localhost:3001';
const OIDC_ISSUER = process.env.OIDC_ISSUER ?? `${USER_AUTH_URL}/oidc`;
const KEY_SET_ERRORS = ['ERR_JOSE_GENERIC', 'ERR_JWKS_TIMEOUT', 'ERR_JWKS_INVALID'];

export interface AuthUser {
  userId: number;
  roles: string[];
}

export const CurrentUser = createParamDecorator((_, context: ExecutionContext): AuthUser => context.switchToHttp().getRequest().user);

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly keys = createRemoteJWKSet(new URL(`${USER_AUTH_URL}/oidc/jwks`));

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    const authorization: string | undefined = request.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException();
    const { payload } = await jwtVerify<{ userId?: number; roles?: string[] }>(authorization.slice(7), this.keys, {
      issuer: OIDC_ISSUER,
      audience: process.env.CATALOG_URL ?? 'http://localhost:3002',
      typ: 'at+jwt',
    }).catch((error) => {
      throw error instanceof errors.JOSEError && !KEY_SET_ERRORS.includes(error.code)
        ? new UnauthorizedException()
        : new BadGatewayException('user-auth request failed', { cause: error });
    });
    if (!Number.isInteger(payload.userId)) throw new UnauthorizedException();
    request.user = { userId: payload.userId, roles: payload.roles ?? [] };
    return true;
  }
}

@Injectable()
export class AdminGuard extends AuthGuard {
  async canActivate(context: ExecutionContext) {
    await super.canActivate(context);
    if (!context.switchToHttp().getRequest().user.roles.includes('ADMIN')) throw new ForbiddenException('ADMIN role required');
    return true;
  }
}

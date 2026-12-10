import { BadGatewayException, CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { decodeJwt } from 'jose';

const USER_AUTH_URL = process.env.USER_AUTH_URL ?? 'http://localhost:3001';

@Injectable()
export class AdminGuard implements CanActivate {
  async canActivate(context: ExecutionContext) {
    const authorization = context.switchToHttp().getRequest().headers.authorization;
    if (!authorization) throw new UnauthorizedException();
    const res = await fetch(`${USER_AUTH_URL}/auth/validate`, {
      method: 'POST',
      headers: { Authorization: authorization },
      signal: AbortSignal.timeout(5000),
    }).catch((error) => {
      throw new BadGatewayException('user-auth request failed', { cause: error });
    });
    if (res.status === 401) throw new UnauthorizedException();
    if (!res.ok) throw new BadGatewayException('user-auth request failed');
    const { roles } = decodeJwt<{ roles: string[] }>(authorization.slice(7));
    if (!roles.includes('ADMIN')) throw new ForbiddenException('ADMIN role required');
    return true;
  }
}

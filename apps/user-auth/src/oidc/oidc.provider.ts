import Provider, { errors } from 'oidc-provider';
import { DataSource } from 'typeorm';
import { User } from '../auth/user.entity.js';
import { OidcAdapter } from './oidc.adapter.js';

const catalog = process.env.CATALOG_URL ?? 'http://localhost:3002';

export const oidcProvider = {
  provide: Provider,
  inject: [DataSource],
  useFactory: (db: DataSource) =>
    new Provider(`${process.env.USER_AUTH_URL ?? 'http://localhost:3001'}/oidc`, {
      adapter: (name) => new OidcAdapter(name, db),
      jwks: JSON.parse(Buffer.from(process.env.OIDC_JWKS!, 'base64').toString()),
      cookies: { keys: [process.env.OIDC_COOKIE_KEY!] },
      features: {
        devInteractions: { enabled: false },
        resourceIndicators: {
          enabled: true,
          defaultResource: () => catalog,
          useGrantedResource: () => true,
          getResourceServerInfo: (ctx, resource) => {
            if (resource !== catalog) throw new errors.InvalidTarget();
            return { scope: '', accessTokenFormat: 'jwt' };
          },
        },
      },
      findAccount: async (ctx, sub) =>
        (await db.getRepository(User).existsBy({ id: Number(sub) })) ? { accountId: sub, claims: () => ({ sub }) } : undefined,
      extraTokenClaims: async (ctx, token) => {
        if (!('accountId' in token)) return undefined;
        const user = await db.getRepository(User).findOneOrFail({
          where: { id: Number(token.accountId) },
          relations: { roles: true },
        });
        return { userId: user.id, roles: user.roles.map((role) => role.name) };
      },
    }),
};

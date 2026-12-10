import Provider from 'oidc-provider';
import { DataSource } from 'typeorm';
import { User } from '../auth/user.entity.js';
import { OidcAdapter } from './oidc.adapter.js';

export const oidcProvider = {
  provide: Provider,
  inject: [DataSource],
  useFactory: (db: DataSource) =>
    new Provider(`${process.env.USER_AUTH_URL ?? 'http://localhost:3001'}/oidc`, {
      adapter: (name) => new OidcAdapter(name, db),
      jwks: JSON.parse(process.env.OIDC_JWKS!),
      cookies: { keys: [process.env.OIDC_COOKIE_KEY!] },
      features: { devInteractions: { enabled: false } },
      findAccount: async (ctx, sub) =>
        (await db.getRepository(User).existsBy({ id: Number(sub) })) ? { accountId: sub, claims: () => ({ sub }) } : undefined,
    }),
};

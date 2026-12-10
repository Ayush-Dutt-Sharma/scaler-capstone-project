import type { Adapter, AdapterPayload } from 'oidc-provider';
import type { DataSource } from 'typeorm';

export class OidcAdapter implements Adapter {
  constructor(
    private readonly type: string,
    private readonly db: DataSource,
  ) {}

  async upsert(id: string, payload: AdapterPayload, expiresIn?: number) {
    await this.db.query(
      `INSERT INTO oidc_payloads (id, type, payload, "expiresAt") VALUES ($1, $2, $3, now() + make_interval(secs => $4))
       ON CONFLICT (id, type) DO UPDATE SET payload = EXCLUDED.payload, "expiresAt" = EXCLUDED."expiresAt"`,
      [id, this.type, payload, expiresIn],
    );
  }

  find(id: string) {
    return this.findWhere('id = $2', id);
  }

  findByUid(uid: string) {
    return this.findWhere(`payload->>'uid' = $2`, uid);
  }

  findByUserCode(userCode: string) {
    return this.findWhere(`payload->>'userCode' = $2`, userCode);
  }

  async consume(id: string) {
    await this.db.query(
      `UPDATE oidc_payloads SET payload = payload || jsonb_build_object('consumed', extract(epoch FROM now())::int)
       WHERE id = $1 AND type = $2`,
      [id, this.type],
    );
  }

  async destroy(id: string) {
    await this.db.query('DELETE FROM oidc_payloads WHERE id = $1 AND type = $2', [id, this.type]);
  }

  async revokeByGrantId(grantId: string) {
    await this.db.query(`DELETE FROM oidc_payloads WHERE type = $1 AND payload->>'grantId' = $2`, [this.type, grantId]);
  }

  private async findWhere(condition: string, value: string): Promise<AdapterPayload | undefined> {
    const [row] = await this.db.query(
      `SELECT payload FROM oidc_payloads WHERE type = $1 AND ${condition} AND ("expiresAt" IS NULL OR "expiresAt" > now())`,
      [this.type, value],
    );
    return row?.payload;
  }
}

import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateOidcPayloads1796919630000 implements MigrationInterface {
  name = 'CreateOidcPayloads1796919630000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "oidc_payloads" ("id" character varying NOT NULL, "type" character varying NOT NULL, "payload" jsonb NOT NULL, "expiresAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_oidc_payloads" PRIMARY KEY ("id", "type"))`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "oidc_payloads"`);
  }
}

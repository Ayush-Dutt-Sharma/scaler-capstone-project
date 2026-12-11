import type { MigrationInterface, QueryRunner } from 'typeorm';

export class NullablePasswordHash1796927247219 implements MigrationInterface {
  name = 'NullablePasswordHash1796927247219';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "passwordHash" DROP NOT NULL`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "passwordHash" SET NOT NULL`);
  }
}

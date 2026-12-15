import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddProcessedEvents1797346880018 implements MigrationInterface {
  name = 'AddProcessedEvents1797346880018';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "processed_events" ("id" character varying NOT NULL, CONSTRAINT "PK_a08d68aa0747daea9efd2ddea53" PRIMARY KEY ("id"))`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "processed_events"`);
  }
}

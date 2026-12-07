import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InheritanceDemo1796638376395 implements MigrationInterface {
  name = 'InheritanceDemo1796638376395';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "ct_mentor" ("id" SERIAL NOT NULL, "name" character varying NOT NULL, "email" character varying NOT NULL, "company" character varying NOT NULL, CONSTRAINT "PK_6b150de4a1545747ba02f217669" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE TABLE "ct_student" ("id" SERIAL NOT NULL, "name" character varying NOT NULL, "email" character varying NOT NULL, "batch" character varying NOT NULL, CONSTRAINT "PK_5fc3b0e6911dd68e9132e67dcd1" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE TABLE "ct_ta" ("id" SERIAL NOT NULL, "name" character varying NOT NULL, "email" character varying NOT NULL, "sessions" integer NOT NULL, CONSTRAINT "PK_56e1912655d99d3c87682302508" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE TABLE "st_user" ("id" SERIAL NOT NULL, "name" character varying NOT NULL, "email" character varying NOT NULL, "company" character varying, "batch" character varying, "sessions" integer, "type" character varying NOT NULL, CONSTRAINT "PK_3d60bd064e45acc3fe6d8c4e20d" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "IDX_644e59f00906992f57f40d6027" ON "st_user"  ("type") `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_644e59f00906992f57f40d6027"`);
    await queryRunner.query(`DROP TABLE "st_user"`);
    await queryRunner.query(`DROP TABLE "ct_ta"`);
    await queryRunner.query(`DROP TABLE "ct_student"`);
    await queryRunner.query(`DROP TABLE "ct_mentor"`);
  }
}

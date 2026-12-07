import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CategoryProductRelation1796639533840 implements MigrationInterface {
  name = 'CategoryProductRelation1796639533840';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`INSERT INTO "category" ("name") SELECT DISTINCT "category" FROM "product" ON CONFLICT ("name") DO NOTHING`);
    await queryRunner.query(`ALTER TABLE "product" ADD "categoryId" integer`);
    await queryRunner.query(`UPDATE "product" p SET "categoryId" = c."id" FROM "category" c WHERE c."name" = p."category"`);
    await queryRunner.query(`ALTER TABLE "product" ALTER COLUMN "categoryId" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "product" DROP COLUMN "category"`);
    await queryRunner.query(`ALTER TABLE "product" ADD CONSTRAINT "FK_ff0c0301a95e517153df97f6812" FOREIGN KEY ("categoryId") REFERENCES "category"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "product" DROP CONSTRAINT "FK_ff0c0301a95e517153df97f6812"`);
    await queryRunner.query(`ALTER TABLE "product" ADD "category" character varying`);
    await queryRunner.query(`UPDATE "product" p SET "category" = c."name" FROM "category" c WHERE c."id" = p."categoryId"`);
    await queryRunner.query(`ALTER TABLE "product" ALTER COLUMN "category" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "product" DROP COLUMN "categoryId"`);
  }
}

import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddStripeGateway1797346657565 implements MigrationInterface {
  name = 'AddStripeGateway1797346657565';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "public"."payments_gateway_enum" ADD VALUE 'STRIPE'`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."payments_gateway_enum_old" AS ENUM('RAZORPAY')`);
    await queryRunner.query(`ALTER TABLE "payments" ALTER COLUMN "gateway" TYPE "public"."payments_gateway_enum_old" USING "gateway"::"text"::"public"."payments_gateway_enum_old"`);
    await queryRunner.query(`DROP TYPE "public"."payments_gateway_enum"`);
    await queryRunner.query(`ALTER TYPE "public"."payments_gateway_enum_old" RENAME TO "payments_gateway_enum"`);
  }
}

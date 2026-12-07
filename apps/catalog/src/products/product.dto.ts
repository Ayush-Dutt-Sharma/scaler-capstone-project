import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, IsUrl, Min } from 'class-validator';

export interface ProductDto {
  id: number;
  title: string;
  description: string;
  price: number;
  imageUrl: string;
  category: string;
}

export interface ProductTitleDto {
  id: number;
  title: string;
}

export interface CategoryProductsDto {
  category: string;
  products: ProductDto[];
}

export class CreateProductDto {
  @IsString()
  @IsNotEmpty()
  title: string;

  @IsString()
  description: string;

  @IsNumber()
  @IsPositive()
  price: number;

  @IsUrl()
  imageUrl: string;

  @IsString()
  @IsNotEmpty()
  category: string;
}

export class UpdateProductDto extends PartialType(CreateProductDto) {}

export class PriceRangeDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxPrice?: number;
}

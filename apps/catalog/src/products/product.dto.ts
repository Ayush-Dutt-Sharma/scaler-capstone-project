import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, IsUrl, Matches, Max, Min } from 'class-validator';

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

export interface ProductPageDto {
  content: ProductDto[];
  totalElements: number;
  page: number;
  size: number;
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

export class ProductQueryDto extends PriceRangeDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  page = 0;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  size = 10;

  @Matches(/^(id|price),(asc|desc)$/, { message: 'sort must be id or price, then asc or desc, for example price,desc' })
  sort = 'id,asc';
}

export class ProductSearchDto extends ProductQueryDto {
  @IsOptional()
  @IsString()
  query?: string;

  @IsOptional()
  @IsString()
  category?: string;
}

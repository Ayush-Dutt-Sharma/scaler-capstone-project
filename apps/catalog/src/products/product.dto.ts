import { PartialType } from '@nestjs/mapped-types';
import { IsNotEmpty, IsNumber, IsPositive, IsString, IsUrl } from 'class-validator';

export interface ProductDto {
  id: number;
  title: string;
  description: string;
  price: number;
  imageUrl: string;
  category: string;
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

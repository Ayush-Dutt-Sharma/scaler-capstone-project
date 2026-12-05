import type { CreateProductDto, ProductDto } from './product.dto.js';

export abstract class ProductService {
  abstract findAll(): Promise<ProductDto[]>;
  abstract findOne(id: number): Promise<ProductDto>;
  abstract findCategories(): Promise<string[]>;
  abstract findByCategory(name: string): Promise<ProductDto[]>;
  abstract create(product: CreateProductDto): Promise<ProductDto>;
  abstract replace(id: number, product: CreateProductDto): Promise<ProductDto>;
  abstract update(id: number, changes: Partial<CreateProductDto>): Promise<ProductDto>;
  abstract remove(id: number): Promise<ProductDto>;
}

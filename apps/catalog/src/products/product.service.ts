import type {
  CategoryProductsDto,
  CreateProductDto,
  PriceRangeDto,
  ProductDto,
  ProductPageDto,
  ProductQueryDto,
  ProductSearchDto,
  ProductTitleDto,
} from './product.dto.js';

export abstract class ProductService {
  abstract findAll(query: ProductQueryDto): Promise<ProductPageDto>;
  abstract search(search: ProductSearchDto): Promise<ProductPageDto>;
  abstract findOne(id: number): Promise<ProductDto>;
  abstract findCategories(): Promise<string[]>;
  abstract findGroupedByCategory(): Promise<CategoryProductsDto[]>;
  abstract findByCategory(name: string, price: PriceRangeDto): Promise<ProductDto[]>;
  abstract findTitles(category: string): Promise<ProductTitleDto[]>;
  abstract create(product: CreateProductDto): Promise<ProductDto>;
  abstract replace(id: number, product: CreateProductDto): Promise<ProductDto>;
  abstract update(id: number, changes: Partial<CreateProductDto>): Promise<ProductDto>;
  abstract remove(id: number): Promise<ProductDto>;
}

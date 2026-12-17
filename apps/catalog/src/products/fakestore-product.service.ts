import { Injectable, NotFoundException } from '@nestjs/common';
import { FakeStoreClient } from './fakestore.client.js';
import type {
  CategoryProductsDto,
  CreateProductDto,
  PriceRangeDto,
  ProductDto,
  ProductPageDto,
  ProductSearchDto,
  ProductTitleDto,
} from './product.dto.js';
import type { ProductService } from './product.service.js';

interface FakeStoreProduct {
  id: number;
  title: string;
  price: number;
  description: string;
  category: string;
  image: string;
}

function toProductDto(p: FakeStoreProduct): ProductDto {
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    price: p.price,
    imageUrl: p.image,
    category: p.category,
  };
}

function inPriceRange(products: ProductDto[], { minPrice = -Infinity, maxPrice = Infinity }: PriceRangeDto) {
  return products.filter(({ price }) => price >= minPrice && price <= maxPrice);
}

function toFakeStore({ imageUrl, ...rest }: Partial<CreateProductDto>) {
  return { ...rest, image: imageUrl };
}

@Injectable()
export class FakeStoreProductService implements ProductService {
  constructor(private readonly fakeStore: FakeStoreClient) {}

  async findAll({ page, size, sort, query, category, ...price }: ProductSearchDto): Promise<ProductPageDto> {
    const [field, direction] = sort.split(',') as ['id' | 'price', 'asc' | 'desc'];
    const sign = direction === 'desc' ? -1 : 1;
    const products = inPriceRange(await this.all(), price)
      .filter((product) => (!query || product.title.toLowerCase().includes(query.toLowerCase())) && (!category || product.category === category))
      .sort((a, b) => sign * (a[field] - b[field] || a.id - b.id));
    return { content: products.slice(page * size, (page + 1) * size), totalElements: products.length, page, size };
  }

  search(search: ProductSearchDto): Promise<ProductPageDto> {
    return this.findAll(search);
  }

  findOne(id: number): Promise<ProductDto> {
    return this.byId(id);
  }

  findCategories(): Promise<string[]> {
    return this.fakeStore.request<string[]>('/categories');
  }

  async findGroupedByCategory(): Promise<CategoryProductsDto[]> {
    const products = await this.all();
    const categories = [...new Set(products.map((product) => product.category))].sort();
    return categories.map((category) => ({ category, products: products.filter((product) => product.category === category) }));
  }

  async findByCategory(name: string, price: PriceRangeDto): Promise<ProductDto[]> {
    const products = await this.fakeStore.request<FakeStoreProduct[]>(`/category/${encodeURIComponent(name)}`);
    return inPriceRange(products.map(toProductDto), price);
  }

  async findTitles(category: string): Promise<ProductTitleDto[]> {
    const products = await this.findByCategory(category, {});
    return products.map(({ id, title }) => ({ id, title }));
  }

  async create(product: CreateProductDto): Promise<ProductDto> {
    const created = await this.fakeStore.request<FakeStoreProduct>('', 'POST', toFakeStore(product));
    return toProductDto(created);
  }

  replace(id: number, product: CreateProductDto): Promise<ProductDto> {
    return this.byId(id, 'PUT', toFakeStore(product));
  }

  update(id: number, changes: Partial<CreateProductDto>): Promise<ProductDto> {
    return this.byId(id, 'PATCH', toFakeStore(changes));
  }

  remove(id: number): Promise<ProductDto> {
    return this.byId(id, 'DELETE');
  }

  private async all() {
    const products = await this.fakeStore.request<FakeStoreProduct[]>('');
    return products.map(toProductDto);
  }

  private async byId(id: number, method = 'GET', body?: object): Promise<ProductDto> {
    const product = await this.fakeStore.request<FakeStoreProduct | null>(`/${id}`, method, body);
    if (!product) throw new NotFoundException(`Product ${id} not found`);
    return toProductDto(product);
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';
import { FakeStoreClient } from './fakestore.client.js';
import type { CreateProductDto, ProductDto } from './product.dto.js';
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

function toFakeStore({ imageUrl, ...rest }: Partial<CreateProductDto>) {
  return { ...rest, image: imageUrl };
}

@Injectable()
export class FakeStoreProductService implements ProductService {
  constructor(private readonly fakeStore: FakeStoreClient) {}

  async findAll(): Promise<ProductDto[]> {
    const products = await this.fakeStore.request<FakeStoreProduct[]>('');
    return products.map(toProductDto);
  }

  findOne(id: number): Promise<ProductDto> {
    return this.byId(id);
  }

  findCategories(): Promise<string[]> {
    return this.fakeStore.request<string[]>('/categories');
  }

  async findByCategory(name: string): Promise<ProductDto[]> {
    const products = await this.fakeStore.request<FakeStoreProduct[]>(`/category/${encodeURIComponent(name)}`);
    return products.map(toProductDto);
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

  private async byId(id: number, method = 'GET', body?: object): Promise<ProductDto> {
    const product = await this.fakeStore.request<FakeStoreProduct | null>(`/${id}`, method, body);
    if (!product) throw new NotFoundException(`Product ${id} not found`);
    return toProductDto(product);
  }
}

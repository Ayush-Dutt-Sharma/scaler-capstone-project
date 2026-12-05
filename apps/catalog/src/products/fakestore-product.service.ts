import { Injectable } from '@nestjs/common';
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

  async findOne(id: number): Promise<ProductDto> {
    return toProductDto(await this.fakeStore.request<FakeStoreProduct>(`/${id}`));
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

  async replace(id: number, product: CreateProductDto): Promise<ProductDto> {
    const replaced = await this.fakeStore.request<FakeStoreProduct>(`/${id}`, 'PUT', toFakeStore(product));
    return toProductDto(replaced);
  }

  async update(id: number, changes: Partial<CreateProductDto>): Promise<ProductDto> {
    const updated = await this.fakeStore.request<FakeStoreProduct>(`/${id}`, 'PATCH', toFakeStore(changes));
    return toProductDto(updated);
  }

  async remove(id: number): Promise<ProductDto> {
    return toProductDto(await this.fakeStore.request<FakeStoreProduct>(`/${id}`, 'DELETE'));
  }
}

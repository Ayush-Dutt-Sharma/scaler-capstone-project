import { Injectable } from '@nestjs/common';
import type { CreateProductDto, ProductDto } from './product.dto.js';

const FAKESTORE_URL = 'https://fakestoreapi.com/products';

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
export class ProductsService {
  async findAll(): Promise<ProductDto[]> {
    const products = await this.request<FakeStoreProduct[]>('');
    return products.map(toProductDto);
  }

  async findOne(id: number): Promise<ProductDto> {
    return toProductDto(await this.request<FakeStoreProduct>(`/${id}`));
  }

  findCategories(): Promise<string[]> {
    return this.request<string[]>('/categories');
  }

  async findByCategory(name: string): Promise<ProductDto[]> {
    const products = await this.request<FakeStoreProduct[]>(`/category/${encodeURIComponent(name)}`);
    return products.map(toProductDto);
  }

  async create(product: CreateProductDto): Promise<ProductDto> {
    const created = await this.request<FakeStoreProduct>('', 'POST', toFakeStore(product));
    return toProductDto(created);
  }

  async replace(id: number, product: CreateProductDto): Promise<ProductDto> {
    const replaced = await this.request<FakeStoreProduct>(`/${id}`, 'PUT', toFakeStore(product));
    return toProductDto(replaced);
  }

  async update(id: number, changes: Partial<CreateProductDto>): Promise<ProductDto> {
    const updated = await this.request<FakeStoreProduct>(`/${id}`, 'PATCH', toFakeStore(changes));
    return toProductDto(updated);
  }

  async remove(id: number): Promise<ProductDto> {
    return toProductDto(await this.request<FakeStoreProduct>(`/${id}`, 'DELETE'));
  }

  private async request<T>(path: string, method = 'GET', body?: object): Promise<T> {
    const res = await fetch(FAKESTORE_URL + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return res.json() as Promise<T>;
  }
}

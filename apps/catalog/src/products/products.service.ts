import { Injectable } from '@nestjs/common';
import type { ProductDto } from './product.dto.js';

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

@Injectable()
export class ProductsService {
  async findAll(): Promise<ProductDto[]> {
    const products = await this.request<FakeStoreProduct[]>('');
    return products.map(toProductDto);
  }

  async findOne(id: number): Promise<ProductDto> {
    return toProductDto(await this.request<FakeStoreProduct>(`/${id}`));
  }

  private async request<T>(path: string): Promise<T> {
    const res = await fetch(FAKESTORE_URL + path);
    return res.json() as Promise<T>;
  }
}

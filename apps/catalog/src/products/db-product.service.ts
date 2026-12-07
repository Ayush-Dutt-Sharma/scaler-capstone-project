import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Category } from './category.entity.js';
import type { CreateProductDto, ProductDto } from './product.dto.js';
import { Product } from './product.entity.js';
import type { ProductService } from './product.service.js';

@Injectable()
export class DbProductService implements ProductService {
  constructor(
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(Category) private readonly categories: Repository<Category>,
  ) {}

  findAll(): Promise<ProductDto[]> {
    return this.products.find({ order: { id: 'ASC' } });
  }

  async findOne(id: number): Promise<Product> {
    const product = await this.products.findOneBy({ id });
    if (!product) throw new NotFoundException(`Product ${id} not found`);
    return product;
  }

  async findCategories(): Promise<string[]> {
    const categories = await this.categories.find({ order: { name: 'ASC' } });
    return categories.map((category) => category.name);
  }

  findByCategory(name: string): Promise<ProductDto[]> {
    return this.products.find({ where: { category: name }, order: { id: 'ASC' } });
  }

  async create(product: CreateProductDto): Promise<ProductDto> {
    await this.addCategory(product.category);
    return this.products.save(this.products.create(product));
  }

  replace(id: number, product: CreateProductDto): Promise<ProductDto> {
    return this.update(id, product);
  }

  async update(id: number, changes: Partial<CreateProductDto>): Promise<ProductDto> {
    const product = await this.findOne(id);
    if (changes.category) await this.addCategory(changes.category);
    return this.products.save(this.products.merge(product, changes));
  }

  async remove(id: number): Promise<ProductDto> {
    return this.products.softRemove(await this.findOne(id));
  }

  private async addCategory(name: string) {
    await this.categories.createQueryBuilder().insert().values({ name }).orIgnore().execute();
  }
}

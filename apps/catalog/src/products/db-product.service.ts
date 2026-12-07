import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type SelectQueryBuilder } from 'typeorm';
import { Category } from './category.entity.js';
import type { CreateProductDto, PriceRangeDto, ProductDto, ProductTitleDto } from './product.dto.js';
import { Product } from './product.entity.js';
import type { ProductService } from './product.service.js';

@Injectable()
export class DbProductService implements ProductService {
  constructor(
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(Category) private readonly categories: Repository<Category>,
  ) {}

  findAll(price: PriceRangeDto): Promise<ProductDto[]> {
    return this.byPrice(this.products.createQueryBuilder('product'), price).getMany();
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

  findByCategory(name: string, price: PriceRangeDto): Promise<ProductDto[]> {
    const query = this.products.createQueryBuilder('product').where('product.category = :name', { name });
    return this.byPrice(query, price).getMany();
  }

  findTitles(category: string): Promise<ProductTitleDto[]> {
    return this.products.query('SELECT id, title FROM product WHERE category = $1 AND "deletedAt" IS NULL ORDER BY id', [category]);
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

  private byPrice(query: SelectQueryBuilder<Product>, { minPrice, maxPrice }: PriceRangeDto) {
    if (minPrice !== undefined) query.andWhere('product.price >= :minPrice', { minPrice });
    if (maxPrice !== undefined) query.andWhere('product.price <= :maxPrice', { maxPrice });
    return query.orderBy('product.id');
  }

  private async addCategory(name: string) {
    await this.categories.createQueryBuilder().insert().values({ name }).orIgnore().execute();
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type SelectQueryBuilder } from 'typeorm';
import { Category } from './category.entity.js';
import type { CategoryProductsDto, CreateProductDto, PriceRangeDto, ProductDto, ProductTitleDto } from './product.dto.js';
import { Product } from './product.entity.js';
import type { ProductService } from './product.service.js';

async function toProductDto({ id, title, description, price, imageUrl, category }: Product): Promise<ProductDto> {
  return { id, title, description, price, imageUrl, category: (await category).name };
}

@Injectable()
export class DbProductService implements ProductService {
  constructor(
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(Category) private readonly categories: Repository<Category>,
  ) {}

  async findAll(price: PriceRangeDto): Promise<ProductDto[]> {
    const products = await this.byPrice(this.withCategory(), price).getMany();
    return Promise.all(products.map(toProductDto));
  }

  async findOne(id: number): Promise<ProductDto> {
    return toProductDto(await this.byId(id));
  }

  async findCategories(): Promise<string[]> {
    const categories = await this.categories.find({ order: { name: 'ASC' } });
    return categories.map((category) => category.name);
  }

  async findGroupedByCategory(): Promise<CategoryProductsDto[]> {
    const categories = await this.findCategories();
    return Promise.all(categories.map(async (category) => ({ category, products: await this.findByCategory(category, {}) })));
  }

  async findByCategory(name: string, price: PriceRangeDto): Promise<ProductDto[]> {
    const query = this.withCategory().where('category.name = :name', { name });
    const products = await this.byPrice(query, price).getMany();
    return Promise.all(products.map(toProductDto));
  }

  findTitles(category: string): Promise<ProductTitleDto[]> {
    return this.products.query(
      'SELECT product.id, product.title FROM product JOIN category ON category.id = product."categoryId" WHERE category.name = $1 AND product."deletedAt" IS NULL ORDER BY product.id',
      [category],
    );
  }

  async create({ category, ...fields }: CreateProductDto): Promise<ProductDto> {
    const product = this.products.create(fields);
    product.category = Promise.resolve(await this.categoryNamed(category));
    return toProductDto(await this.products.save(product));
  }

  replace(id: number, product: CreateProductDto): Promise<ProductDto> {
    return this.update(id, product);
  }

  async update(id: number, { category, ...changes }: Partial<CreateProductDto>): Promise<ProductDto> {
    const product = await this.byId(id);
    if (category) product.category = Promise.resolve(await this.categoryNamed(category));
    return toProductDto(await this.products.save(this.products.merge(product, changes)));
  }

  async remove(id: number): Promise<ProductDto> {
    const product = await this.byId(id);
    const removed = await toProductDto(product);
    await this.products.softRemove(product);
    return removed;
  }

  private async byId(id: number) {
    const product = await this.products.findOneBy({ id });
    if (!product) throw new NotFoundException(`Product ${id} not found`);
    return product;
  }

  private withCategory() {
    return this.products.createQueryBuilder('product').innerJoinAndSelect('product.category', 'category');
  }

  private byPrice(query: SelectQueryBuilder<Product>, { minPrice, maxPrice }: PriceRangeDto) {
    if (minPrice !== undefined) query.andWhere('product.price >= :minPrice', { minPrice });
    if (maxPrice !== undefined) query.andWhere('product.price <= :maxPrice', { maxPrice });
    return query.orderBy('product.id');
  }

  private async categoryNamed(name: string) {
    await this.categories.createQueryBuilder().insert().values({ name }).orIgnore().execute();
    return this.categories.findOneByOrFail({ name });
  }
}

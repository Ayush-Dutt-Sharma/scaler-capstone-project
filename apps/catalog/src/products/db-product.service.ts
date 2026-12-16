import { Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type SelectQueryBuilder } from 'typeorm';
import { Category } from './category.entity.js';
import { ElasticsearchClient } from './elasticsearch.client.js';
import type {
  CategoryProductsDto,
  CreateProductDto,
  PriceRangeDto,
  ProductDto,
  ProductPageDto,
  ProductSearchDto,
  ProductTitleDto,
} from './product.dto.js';
import { Product } from './product.entity.js';
import type { ProductService } from './product.service.js';

function productDto({ id, title, description, price, imageUrl }: Product, { name }: Category): ProductDto {
  return { id, title, description, price, imageUrl, category: name };
}

async function toProductDto(product: Product): Promise<ProductDto> {
  return productDto(product, await product.category);
}

@Injectable()
export class DbProductService implements ProductService, OnModuleInit {
  constructor(
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(Category) private readonly categories: Repository<Category>,
    private readonly elasticsearch: ElasticsearchClient,
  ) {}

  onModuleInit() {
    return this.elasticsearch.createIndex();
  }

  async findAll({ page, size, sort, query, category, ...price }: ProductSearchDto): Promise<ProductPageDto> {
    const [field, direction] = sort.split(',');
    const order = direction === 'desc' ? 'DESC' : 'ASC';
    const search = this.byPrice(this.withCategory(), price);
    if (query) search.andWhere('product.title ILIKE :query', { query: `%${query.replace(/[\\%_]/g, '\\$&')}%` });
    if (category) search.andWhere('category.name = :category', { category });
    const [products, totalElements] = await search
      .orderBy(`product.${field}`, order)
      .addOrderBy('product.id', order)
      .skip(page * size)
      .take(size)
      .getManyAndCount();
    return { content: await Promise.all(products.map(toProductDto)), totalElements, page, size };
  }

  async findOne(id: number): Promise<ProductDto> {
    return toProductDto(await this.byId(id));
  }

  async findCategories(): Promise<string[]> {
    const categories = await this.categories.find({ order: { name: 'ASC' } });
    return categories.map((category) => category.name);
  }

  async findGroupedByCategory(): Promise<CategoryProductsDto[]> {
    const categories = await this.categories
      .createQueryBuilder('category')
      .leftJoinAndSelect('category.products', 'product')
      .orderBy('category.name')
      .addOrderBy('product.id')
      .getMany();
    return categories.map((category) => ({
      category: category.name,
      products: category.products.map((product) => productDto(product, category)),
    }));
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
    return this.elasticsearch.save(await toProductDto(await this.products.save(product)));
  }

  replace(id: number, product: CreateProductDto): Promise<ProductDto> {
    return this.update(id, product);
  }

  async update(id: number, { category, ...changes }: Partial<CreateProductDto>): Promise<ProductDto> {
    const product = await this.byId(id);
    if (category) product.category = Promise.resolve(await this.categoryNamed(category));
    return this.elasticsearch.save(await toProductDto(await this.products.save(this.products.merge(product, changes))));
  }

  async remove(id: number): Promise<ProductDto> {
    const product = await this.byId(id);
    const removed = await toProductDto(product);
    await this.products.softRemove(product);
    await this.elasticsearch.remove(id);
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

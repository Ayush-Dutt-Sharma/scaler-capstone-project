import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { AdminGuard } from '@capstone/common';
import { CreateProductDto, PriceRangeDto, ProductQueryDto, ProductSearchDto, UpdateProductDto } from './product.dto.js';
import { ProductService } from './product.service.js';

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductService) {}

  @Get()
  findAll(@Query() query: ProductQueryDto) {
    return this.productsService.findAll(query);
  }

  @Post('search')
  @HttpCode(200)
  search(@Body() search: ProductSearchDto) {
    return this.productsService.findAll(search);
  }

  @Get('categories')
  findCategories() {
    return this.productsService.findCategories();
  }

  @Get('by-category')
  findGroupedByCategory() {
    return this.productsService.findGroupedByCategory();
  }

  @Get('category/:name')
  findByCategory(@Param('name') name: string, @Query() price: PriceRangeDto) {
    return this.productsService.findByCategory(name, price);
  }

  @Get('category/:name/titles')
  findTitles(@Param('name') name: string) {
    return this.productsService.findTitles(name);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.productsService.findOne(id);
  }

  @Post()
  @UseGuards(AdminGuard)
  create(@Body() product: CreateProductDto) {
    return this.productsService.create(product);
  }

  @Put(':id')
  @UseGuards(AdminGuard)
  replace(@Param('id', ParseIntPipe) id: number, @Body() product: CreateProductDto) {
    return this.productsService.replace(id, product);
  }

  @Patch(':id')
  @UseGuards(AdminGuard)
  update(@Param('id', ParseIntPipe) id: number, @Body() changes: UpdateProductDto) {
    return this.productsService.update(id, changes);
  }

  @Delete(':id')
  @UseGuards(AdminGuard)
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.productsService.remove(id);
  }
}

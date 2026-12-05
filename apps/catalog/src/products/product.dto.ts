export interface ProductDto {
  id: number;
  title: string;
  description: string;
  price: number;
  imageUrl: string;
  category: string;
}

export class CreateProductDto {
  title: string;
  description: string;
  price: number;
  imageUrl: string;
  category: string;
}

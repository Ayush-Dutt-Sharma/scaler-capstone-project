import { IsInt, Max, Min } from 'class-validator';

export class CartItemDto {
  @IsInt()
  @Min(1)
  @Max(100)
  quantity: number;
}

import { Injectable } from '@nestjs/common';

const FAKESTORE_URL = 'https://fakestoreapi.com/products';

@Injectable()
export class ProductsService {
  findAll() {
    return this.request('');
  }

  findOne(id: number) {
    return this.request(`/${id}`);
  }

  private async request(path: string) {
    const res = await fetch(FAKESTORE_URL + path);
    return res.json();
  }
}

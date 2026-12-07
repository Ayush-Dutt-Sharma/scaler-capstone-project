import { Column, Entity } from 'typeorm';
import { BaseModel } from '../base.model.js';

@Entity()
export class Category extends BaseModel {
  @Column({ unique: true })
  name: string;
}

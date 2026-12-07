import { ChildEntity, Column, Entity, PrimaryGeneratedColumn, TableInheritance } from 'typeorm';

@Entity('st_user')
@TableInheritance({ column: { type: 'varchar', name: 'type' } })
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @Column()
  email: string;
}

@ChildEntity()
export class Mentor extends User {
  @Column()
  company: string;
}

@ChildEntity()
export class Student extends User {
  @Column()
  batch: string;
}

@ChildEntity()
export class TA extends User {
  @Column()
  sessions: number;
}

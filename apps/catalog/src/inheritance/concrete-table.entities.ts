import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

abstract class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @Column()
  email: string;
}

@Entity('ct_mentor')
export class Mentor extends User {
  @Column()
  company: string;
}

@Entity('ct_student')
export class Student extends User {
  @Column()
  batch: string;
}

@Entity('ct_ta')
export class TA extends User {
  @Column()
  sessions: number;
}

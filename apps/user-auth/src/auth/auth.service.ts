import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { CredentialsDto } from './auth.dto.js';
import { Role } from './role.entity.js';
import { User } from './user.entity.js';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Role) private readonly roles: Repository<Role>,
  ) {}

  async signup({ email, password }: CredentialsDto) {
    if (await this.users.existsBy({ email })) throw new ConflictException(`${email} is already registered`);
    const user = await this.users.save({
      email,
      passwordHash: await bcrypt.hash(password, 10),
      roles: [await this.roles.findOneByOrFail({ name: 'CUSTOMER' })],
    });
    return { id: user.id, email: user.email };
  }
}

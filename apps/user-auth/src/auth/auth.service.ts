import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { createHash, randomUUID } from 'node:crypto';
import { Repository } from 'typeorm';
import { CredentialsDto } from './auth.dto.js';
import { Role } from './role.entity.js';
import { Session } from './session.entity.js';
import { User } from './user.entity.js';

@Injectable()
export class AuthService {
  private readonly jwtSecret = new TextEncoder().encode(process.env.JWT_SECRET);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Role) private readonly roles: Repository<Role>,
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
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

  async login({ email, password }: CredentialsDto) {
    const user = await this.users.findOne({ where: { email }, relations: { roles: true } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException('Wrong e-mail or password');
    }
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + 60 * 60;
    const token = await new SignJWT({ email: user.email, roles: user.roles.map((role) => role.name) })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(String(user.id))
      .setIssuedAt(iat)
      .setExpirationTime(exp)
      .setJti(randomUUID())
      .sign(this.jwtSecret);
    await this.sessions.save({
      user,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(exp * 1000),
    });
    return { token };
  }
}

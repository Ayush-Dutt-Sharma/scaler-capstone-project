import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { errors, jwtVerify, SignJWT } from 'jose';
import { createHash, randomUUID } from 'node:crypto';
import { Repository } from 'typeorm';
import { CredentialsDto } from './auth.dto.js';
import { Role } from './role.entity.js';
import { Session, SessionStatus } from './session.entity.js';
import { User } from './user.entity.js';

const BAD_TOKEN = 'Missing, wrong, expired or logged-out token';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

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
      tokenHash: sha256(token),
      expiresAt: new Date(exp * 1000),
    });
    return { token };
  }

  async logout(authorization?: string) {
    const { session } = await this.checkToken(authorization);
    await this.sessions.update(session.id, { status: SessionStatus.ENDED });
  }

  async validate(authorization?: string) {
    const { payload } = await this.checkToken(authorization);
    return { sub: payload.sub, email: payload.email, roles: payload.roles };
  }

  private async checkToken(authorization = '') {
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const { payload } = await jwtVerify(token, this.jwtSecret, { algorithms: ['HS256'] }).catch((error) => {
      throw error instanceof errors.JOSEError ? new UnauthorizedException(BAD_TOKEN) : error;
    });
    const session = await this.sessions.findOneBy({ tokenHash: sha256(token), status: SessionStatus.ACTIVE });
    if (!session) throw new UnauthorizedException(BAD_TOKEN);
    return { payload, session };
  }
}

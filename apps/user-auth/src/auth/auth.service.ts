import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { errors, jwtVerify, SignJWT } from 'jose';
import { createHash, randomUUID } from 'node:crypto';
import { Repository } from 'typeorm';
import { KafkaProducer } from '../kafka.producer.js';
import { CredentialsDto } from './auth.dto.js';
import { Role } from './role.entity.js';
import { Session, SessionStatus } from './session.entity.js';
import { User } from './user.entity.js';

const BAD_TOKEN = 'Missing, wrong, expired or logged-out token';
export const TOKEN_SECONDS = 60 * 60;
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

@Injectable()
export class AuthService {
  private readonly jwtSecret = new TextEncoder().encode(process.env.JWT_SECRET);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Role) private readonly roles: Repository<Role>,
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    private readonly kafka: KafkaProducer,
  ) {}

  async signup({ email, password }: CredentialsDto) {
    if (await this.users.existsBy({ email })) throw new ConflictException(`${email} is already registered`);
    const user = await this.create(email, await bcrypt.hash(password, 10));
    return { id: user.id, email: user.email };
  }

  async findByPassword({ email, password }: CredentialsDto) {
    const user = await this.users.findOne({ where: { email }, relations: { roles: true } });
    return user?.passwordHash && (await bcrypt.compare(password, user.passwordHash)) ? user : null;
  }

  async findOrCreate(email: string) {
    return (await this.users.findOneBy({ email })) ?? this.create(email);
  }

  private async create(email: string, passwordHash?: string) {
    const user = await this.users.save({ email, passwordHash, roles: [await this.roles.findOneByOrFail({ name: 'CUSTOMER' })] });
    this.kafka.publish('user.signed-up', String(user.id), { id: user.id, email });
    return user;
  }

  async login(credentials: CredentialsDto) {
    const user = await this.findByPassword(credentials);
    if (!user) throw new UnauthorizedException('Wrong e-mail or password');
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + TOKEN_SECONDS;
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

  async logout(token?: string) {
    const { session } = await this.checkToken(token);
    await this.sessions.update(session.id, { status: SessionStatus.ENDED });
  }

  async validate(token?: string) {
    const { payload } = await this.checkToken(token);
    return { sub: payload.sub, email: payload.email, roles: payload.roles };
  }

  private async checkToken(token = '') {
    const { payload } = await jwtVerify(token, this.jwtSecret, { algorithms: ['HS256'] }).catch((error) => {
      throw error instanceof errors.JOSEError ? new UnauthorizedException(BAD_TOKEN) : error;
    });
    const session = await this.sessions.findOneBy({ tokenHash: sha256(token), status: SessionStatus.ACTIVE });
    if (!session) throw new UnauthorizedException(BAD_TOKEN);
    return { payload, session };
  }
}

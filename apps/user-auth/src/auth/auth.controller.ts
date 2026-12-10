import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { CredentialsDto } from './auth.dto.js';
import { AuthService, TOKEN_SECONDS } from './auth.service.js';

const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax' } as const;

const tokenOf = ({ headers: { authorization }, cookies }: Request): string | undefined =>
  authorization === undefined ? cookies.token : authorization.startsWith('Bearer ') ? authorization.slice(7) : undefined;

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('signup')
  signup(@Body() credentials: CredentialsDto) {
    return this.authService.signup(credentials);
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() credentials: CredentialsDto, @Res({ passthrough: true }) res: Response) {
    const { token } = await this.authService.login(credentials);
    res.cookie('token', token, { ...cookieOptions, maxAge: TOKEN_SECONDS * 1000 });
    return { token };
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.authService.logout(tokenOf(req));
    res.clearCookie('token', cookieOptions);
  }

  @Post('validate')
  @HttpCode(200)
  validate(@Req() req: Request) {
    return this.authService.validate(tokenOf(req));
  }

  @Get('csrf-token')
  csrfToken(@Req() req: Request) {
    return { csrfToken: req.csrfToken!() };
  }
}

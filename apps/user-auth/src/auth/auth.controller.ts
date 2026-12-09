import { Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { CredentialsDto } from './auth.dto.js';
import { AuthService } from './auth.service.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('signup')
  signup(@Body() credentials: CredentialsDto) {
    return this.authService.signup(credentials);
  }

  @Post('login')
  @HttpCode(200)
  login(@Body() credentials: CredentialsDto) {
    return this.authService.login(credentials);
  }

  @Post('logout')
  @HttpCode(204)
  logout(@Headers('authorization') authorization?: string) {
    return this.authService.logout(authorization);
  }

  @Post('validate')
  @HttpCode(200)
  validate(@Headers('authorization') authorization?: string) {
    return this.authService.validate(authorization);
  }
}

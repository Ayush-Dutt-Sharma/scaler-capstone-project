import { Body, Controller, Post } from '@nestjs/common';
import { CredentialsDto } from './auth.dto.js';
import { AuthService } from './auth.service.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('signup')
  signup(@Body() credentials: CredentialsDto) {
    return this.authService.signup(credentials);
  }
}

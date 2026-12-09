import { IsByteLength, IsEmail } from 'class-validator';

export class CredentialsDto {
  @IsEmail()
  email: string;

  @IsByteLength(8, 72)
  password: string;
}

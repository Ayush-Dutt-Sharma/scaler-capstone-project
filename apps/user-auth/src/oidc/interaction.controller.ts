import { Body, Controller, Get, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import Provider from 'oidc-provider';
import { CredentialsDto } from '../auth/auth.dto.js';
import { AuthService } from '../auth/auth.service.js';

const signInPage = (wrong = false) => `<!doctype html>
<html lang="en">
<title>Sign in</title>
<h1>Sign in</h1>
${wrong ? '<p role="alert">Wrong e-mail or password</p>' : ''}
<form method="post">
  <label>E-mail <input type="email" name="email" autocomplete="email" required autofocus></label>
  <label>Password <input type="password" name="password" autocomplete="current-password" minlength="8" required></label>
  <button>Sign in</button>
</form>
`;

type ConsentDetails = {
  missingOIDCScope?: string[];
  missingOIDCClaims?: string[];
  missingResourceScopes?: Record<string, string[]>;
};

@Controller('interaction')
export class InteractionController {
  constructor(
    private readonly oidc: Provider,
    private readonly authService: AuthService,
  ) {}

  @Get(':uid')
  async show(@Req() req: Request, @Res() res: Response) {
    const { prompt, params, session, grantId } = await this.oidc.interactionDetails(req, res);
    if (prompt.name === 'login') return res.type('html').send(signInPage());
    const grant = grantId
      ? (await this.oidc.Grant.find(grantId))!
      : new this.oidc.Grant({ accountId: session!.accountId, clientId: params.client_id as string });
    const details = prompt.details as ConsentDetails;
    if (details.missingOIDCScope) grant.addOIDCScope(details.missingOIDCScope);
    if (details.missingOIDCClaims) grant.addOIDCClaims(details.missingOIDCClaims);
    for (const [resource, scopes] of Object.entries(details.missingResourceScopes ?? {})) {
      grant.addResourceScope(resource, scopes);
    }
    await this.oidc.interactionFinished(req, res, { consent: { grantId: await grant.save() } }, { mergeWithLastSubmission: true });
  }

  @Post(':uid')
  async signIn(@Body() credentials: CredentialsDto, @Req() req: Request, @Res() res: Response) {
    const user = await this.authService.findByPassword(credentials);
    if (!user) return res.status(401).type('html').send(signInPage(true));
    await this.oidc.interactionFinished(req, res, { login: { accountId: String(user.id) } }, { mergeWithLastSubmission: false });
  }
}

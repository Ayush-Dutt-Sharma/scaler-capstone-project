import { Body, Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import Provider from 'oidc-provider';
import * as client from 'openid-client';
import { CredentialsDto } from '../auth/auth.dto.js';
import { AuthService } from '../auth/auth.service.js';

const googleRedirectUri = `${process.env.USER_AUTH_URL ?? 'http://localhost:3001'}/interaction/google/callback`;
const google = () =>
  client.discovery(new URL('https://accounts.google.com'), process.env.GOOGLE_CLIENT_ID!, process.env.GOOGLE_CLIENT_SECRET);

const signInPage = (uid: string, wrong = false) => `<!doctype html>
<html lang="en">
<title>Sign in</title>
<h1>Sign in</h1>
${wrong ? '<p role="alert">Wrong e-mail or password</p>' : ''}
<form method="post">
  <label>E-mail <input type="email" name="email" autocomplete="email" required autofocus></label>
  <label>Password <input type="password" name="password" autocomplete="current-password" minlength="8" required></label>
  <button>Sign in</button>
</form>
<p><a href="/interaction/${encodeURIComponent(uid)}/google">Sign in with Google</a></p>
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
    const { uid, prompt, params, session, grantId } = await this.oidc.interactionDetails(req, res);
    if (prompt.name === 'login') return res.type('html').send(signInPage(uid));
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
  async signIn(@Param('uid') uid: string, @Body() credentials: CredentialsDto, @Req() req: Request, @Res() res: Response) {
    const user = await this.authService.findByPassword(credentials);
    if (!user) return res.status(401).type('html').send(signInPage(uid, true));
    await this.oidc.interactionFinished(req, res, { login: { accountId: String(user.id) } }, { mergeWithLastSubmission: false });
  }

  @Get(':uid/google')
  async startGoogle(@Param('uid') uid: string, @Res() res: Response) {
    const verifier = client.randomPKCECodeVerifier();
    res.cookie('google_verifier', verifier, { httpOnly: true, sameSite: 'lax', path: `/interaction/${uid}/google` });
    const url = client.buildAuthorizationUrl(await google(), {
      redirect_uri: googleRedirectUri,
      scope: 'openid email',
      state: uid,
      code_challenge: await client.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
    });
    res.redirect(303, url.href);
  }

  @Get('google/callback')
  returnFromGoogle(@Query('state') uid: string, @Req() req: Request, @Res() res: Response) {
    res.redirect(303, `/interaction/${encodeURIComponent(uid)}/google/callback?${req.originalUrl.split('?')[1]}`);
  }

  @Get(':uid/google/callback')
  async finishGoogle(@Param('uid') uid: string, @Req() req: Request, @Res() res: Response) {
    const tokens = await client
      .authorizationCodeGrant(await google(), new URL(`${googleRedirectUri}?${req.originalUrl.split('?')[1]}`), {
        pkceCodeVerifier: req.cookies.google_verifier,
        expectedState: uid,
      })
      .catch((error) => {
        if (error instanceof client.AuthorizationResponseError) return undefined;
        throw error;
      });
    const claims = tokens?.claims();
    if (claims?.email_verified !== true) {
      return this.oidc.interactionFinished(req, res, { error: 'access_denied', error_description: 'Google sign-in failed' });
    }
    const user = await this.authService.findOrCreate(claims.email as string);
    await this.oidc.interactionFinished(req, res, { login: { accountId: String(user.id) } }, { mergeWithLastSubmission: false });
  }
}

// Ported from myqcloud/oauth.py (bvdcode/myqcloud, MIT).
import { createHash, randomBytes } from 'node:crypto';
import { CookieSession, RequestCooldown } from './http.js';
import { loadAppCheckProfile } from './appCheck.js';
import {
  APP_VERSION, BRAND_ID, IDENTITY_BASE_URL, OAUTH_CLIENT_ID, OAUTH_REDIRECT_URI,
  OAUTH_SCOPE, TOKEN_EXPIRY_MARGIN_MS, USER_AGENT,
} from './constants.js';
import { MyQApiError, MyQAuthenticationError } from './errors.js';

export interface OAuthTokens {
  accessToken: string;
  refreshToken: string;
  /** Absolute expiry, epoch milliseconds. */
  expiresAt: number;
}

export type TokenListener = (tokens: OAuthTokens) => void;

export class MyQAuth {
  private refreshInFlight: Promise<OAuthTokens> | null = null;
  private cooldown = new RequestCooldown();

  constructor(
    private session: CookieSession,
    private tokens: OAuthTokens,
    private tokenListener: TokenListener,
  ) {}

  async accessToken(): Promise<string> {
    if (this.tokens.expiresAt - TOKEN_EXPIRY_MARGIN_MS > Date.now()) {
      return this.tokens.accessToken;
    }
    return (await this.refresh()).accessToken;
  }

  async refresh(): Promise<OAuthTokens> {
    if (!this.refreshInFlight) {
      this.refreshInFlight = this.doRefresh().finally(() => {
        this.refreshInFlight = null;
      });
    }
    return this.refreshInFlight;
  }

  private async doRefresh(): Promise<OAuthTokens> {
    const payload = await postToken(this.session, this.cooldown, {
      client_id: OAUTH_CLIENT_ID,
      scope: OAUTH_SCOPE,
      redirect_uri: OAUTH_REDIRECT_URI,
      grant_type: 'refresh_token',
      refresh_token: this.tokens.refreshToken,
    }, tokenHeaders());
    const tokens = oauthTokensFromPayload(payload, this.tokens.refreshToken);
    this.tokens = tokens;
    this.tokenListener(tokens);
    return tokens;
  }
}

export async function exchangeCode(
  session: CookieSession, code: string, verifier: string,
): Promise<OAuthTokens> {
  const appCheckToken = await mintAppCheckToken(session);
  const payload = await postToken(session, new RequestCooldown(), {
    client_id: OAUTH_CLIENT_ID,
    scope: OAUTH_SCOPE,
    grant_type: 'authorization_code',
    code,
    redirect_uri: OAUTH_REDIRECT_URI,
    code_verifier: verifier,
  }, { ...tokenHeaders(), 'Firebase-AppCheck-Token': appCheckToken });
  return oauthTokensFromPayload(payload);
}

async function mintAppCheckToken(session: CookieSession): Promise<string> {
  const profile = loadAppCheckProfile();
  const url = new URL(`https://firebaseappcheck.googleapis.com/v1/${profile.resource}`);
  for (const [k, v] of Object.entries(profile.parameters)) {
    url.searchParams.set(k, v);
  }
  const payload = await postJson(session, new RequestCooldown(), url.toString(), {
    headers: profile.headers,
    jsonBody: profile.payload,
  });
  const token = payload['token'];
  if (typeof token !== 'string' || !token) {
    throw new MyQApiError('Firebase App Check did not return a token');
  }
  return token;
}

async function postToken(
  session: CookieSession,
  cooldown: RequestCooldown,
  data: Record<string, string>,
  headers: Record<string, string>,
): Promise<Record<string, unknown>> {
  return postJson(session, cooldown, `${IDENTITY_BASE_URL}/connect/token`, { headers, formData: data });
}

async function postJson(
  session: CookieSession,
  cooldown: RequestCooldown,
  url: string,
  opts: { headers?: Record<string, string>; formData?: Record<string, string>; jsonBody?: Record<string, string> },
): Promise<Record<string, unknown>> {
  cooldown.check(url);
  const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
  let body: string | undefined;
  if (opts.formData) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(opts.formData).toString();
  } else if (opts.jsonBody) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.jsonBody);
  }
  const response = await session.fetch(url, { method: 'POST', headers, body, redirect: 'follow' });
  const text = await response.text();
  cooldown.checkResponse(url, response.status, response.headers);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new MyQApiError(`MyQ returned HTTP ${response.status} with an invalid JSON body`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new MyQApiError('MyQ returned an unexpected JSON response');
  }
  const payload = parsed as Record<string, unknown>;
  if (response.status < 400) {
    return payload;
  }
  const errorCode = payload['code'] ?? payload['error'];
  if ([400, 401, 403].includes(response.status)) {
    throw new MyQAuthenticationError(String(errorCode ?? response.status));
  }
  throw new MyQApiError(`MyQ request failed with HTTP ${response.status}`);
}

function oauthTokensFromPayload(
  payload: Record<string, unknown>, existingRefreshToken?: string,
): OAuthTokens {
  const accessToken = payload['access_token'];
  const refreshToken = payload['refresh_token'] ?? existingRefreshToken;
  const expiresIn = payload['expires_in'];
  if (typeof accessToken !== 'string' || typeof refreshToken !== 'string' ||
      typeof expiresIn !== 'number') {
    throw new MyQApiError('MyQ returned an incomplete OAuth token response');
  }
  return { accessToken, refreshToken, expiresAt: Date.now() + expiresIn * 1000 };
}

export function createAuthorizationUrl(): { url: string; verifier: string } {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url');
  const query = new URLSearchParams({
    acr_values: 'unified_flow:v1 brand:myq',
    client_id: OAUTH_CLIENT_ID,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ui_locales: 'en-US',
    redirect_uri: OAUTH_REDIRECT_URI,
    response_type: 'code',
    scope: OAUTH_SCOPE,
    prompt: 'login',
  });
  return { url: `${IDENTITY_BASE_URL}/connect/authorize?${query}`, verifier };
}

export function tokenHeaders(): Record<string, string> {
  return {
    Accept: 'application/json',
    'App-Version': APP_VERSION,
    BrandId: BRAND_ID,
    'Content-Type': 'application/x-www-form-urlencoded',
    'User-Agent': USER_AGENT,
  };
}

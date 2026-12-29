// Ported from myqcloud/browser_auth.py (bvdcode/myqcloud, MIT).
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { BROWSER_AUTH_TIMEOUT_MS, IDENTITY_BASE_URL, OAUTH_REDIRECT_URI } from './constants.js';
import { MyQBrowserSessionExpiredError, MyQInvalidCallbackError } from './errors.js';

export class BrowserAuthorization {
  readonly url: string;
  private state: string;
  private expiresAt: number;
  private consumed = false;

  private constructor(url: string, state: string) {
    this.url = url;
    this.state = state;
    this.expiresAt = Date.now() + BROWSER_AUTH_TIMEOUT_MS;
  }

  static create(authorizationUrl: string): BrowserAuthorization {
    const state = randomBytes(32).toString('base64url');
    const url = new URL(authorizationUrl);
    url.searchParams.append('state', state);
    return new BrowserAuthorization(url.toString(), state);
  }

  consume(callbackUrl: string): string {
    if (this.consumed || Date.now() >= this.expiresAt) {
      throw new MyQBrowserSessionExpiredError('Browser authorization expired');
    }
    const params = callbackParameters(callbackUrl);
    const code = single(params, 'code');
    const state = single(params, 'state');
    const issuer = single(params, 'iss');
    if (!code || !safeEqual(state, this.state) || issuer !== IDENTITY_BASE_URL) {
      throw new MyQInvalidCallbackError('Callback does not match this browser authorization');
    }
    this.consumed = true;
    return code;
  }
}

function callbackParameters(callbackUrl: string): URLSearchParams {
  let callback: URL;
  let expected: URL;
  try {
    callback = new URL(callbackUrl);
    expected = new URL(OAUTH_REDIRECT_URI);
  } catch {
    throw new MyQInvalidCallbackError('Invalid callback URL');
  }
  if (callback.protocol !== expected.protocol || callback.host !== expected.host ||
      callback.pathname !== expected.pathname || callback.hash) {
    throw new MyQInvalidCallbackError('Invalid callback URL');
  }
  if (callback.searchParams.has('error')) {
    throw new MyQInvalidCallbackError('Callback contains an error');
  }
  return callback.searchParams;
}

function single(params: URLSearchParams, name: string): string {
  const values = params.getAll(name);
  if (values.length !== 1) {
    throw new MyQInvalidCallbackError(`Callback parameter ${name} missing or repeated`);
  }
  return values[0];
}

function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

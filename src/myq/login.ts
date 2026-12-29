// Ported from myqcloud/auth.py (bvdcode/myqcloud, MIT).
import { CookieSession, type HttpPage } from './http.js';
import { consentForm, loginForm, otpForm, raiseForAuthBlock, validationError, type MfaForm } from './authPages.js';
import { BrowserAuthorization } from './browserAuth.js';
import {
  BROWSER_USER_AGENT, IDENTITY_BASE_URL, MFA_METHOD_EMAIL, MFA_METHOD_SMS, OAUTH_REDIRECT_URI,
} from './constants.js';
import { MyQApiError, MyQInvalidCredentialsError, MyQInvalidMfaError } from './errors.js';
import { createAuthorizationUrl, exchangeCode, type OAuthTokens } from './oauth.js';

function debug(page: HttpPage): void {
  if (process.env['MYQ_DEBUG']) {
    console.error(`[myq] ${page.status} ${page.url}${page.location ? ` -> ${page.location}` : ''}`);
  }
}

export class MyQLoginSession {
  private verifier: string | null = null;
  private mfaForm: MfaForm | null = null;
  private browserAuthorization: BrowserAuthorization | null = null;

  constructor(private session: CookieSession) {}

  /** Returns tokens, or null when an MFA challenge is now pending. */
  async start(emailAddress: string, password: string, mfaMethod: string): Promise<OAuthTokens | null> {
    const { url, verifier } = createAuthorizationUrl();
    this.verifier = verifier;
    let page = await this.session.requestPage('GET', url, { headers: loginHeaders() });
    let followed = await this.followRedirects(page);
    if (followed.code !== null) {
      return this.exchange(followed.code);
    }
    page = followed.page;
    raiseForAuthBlock(page);

    const form = loginForm(page);
    const fields = { ...form.fields };
    fields[form.emailField!] = emailAddress;
    fields[form.passwordField!] = password;
    const submitted = await this.session.requestPage(
      'POST', new URL(form.action, page.url).toString(),
      { data: fields, headers: loginHeaders(page.url, true) },
    );
    debug(submitted);
    followed = await this.followRedirects(submitted);
    if (followed.code !== null) {
      return this.exchange(followed.code);
    }
    let result = followed.page;
    raiseForAuthBlock(result);

    const message = validationError(result.body);
    if (message !== null) {
      throw new MyQInvalidCredentialsError(message);
    }
    followed = await this.selectMfaMethod(result, mfaMethod);
    if (followed.code !== null) {
      return this.exchange(followed.code);
    }
    result = followed.page;
    raiseForAuthBlock(result);
    this.setMfaForm(result);
    return null;
  }

  async submitMfa(code: string): Promise<OAuthTokens> {
    if (!this.mfaForm) {
      throw new MyQApiError('No active MyQ MFA challenge');
    }
    const fields = { ...this.mfaForm.fields };
    fields[this.mfaForm.otpField] = code;
    const submitted = await this.session.requestPage('POST', this.mfaForm.action, {
      data: fields,
      headers: loginHeaders(this.mfaForm.pageUrl, true),
    });
    debug(submitted);
    let followed = await this.followRedirects(submitted);
    raiseForAuthBlock(followed.page);
    followed = await this.followConsent(followed.code, followed.page);
    if (followed.code === null) {
      const result = followed.page;
      raiseForAuthBlock(result);
      const message = validationError(result.body);
      if (message === null) {
        this.setMfaForm(result);
      } else {
        try {
          this.setMfaForm(result);
        } catch { /* keep the validation error as the outcome */ }
      }
      throw new MyQInvalidMfaError(message ?? 'MyQ rejected the MFA code');
    }
    return this.exchange(followed.code);
  }

  startBrowser(): string {
    const { url, verifier } = createAuthorizationUrl();
    this.verifier = verifier;
    this.mfaForm = null;
    this.browserAuthorization = BrowserAuthorization.create(url);
    return this.browserAuthorization.url;
  }

  async completeBrowser(callbackUrl: string): Promise<OAuthTokens> {
    if (!this.browserAuthorization) {
      throw new MyQApiError('No active browser authorization');
    }
    const code = this.browserAuthorization.consume(callbackUrl);
    return this.exchange(code);
  }

  get hasPendingMfa(): boolean {
    return this.mfaForm !== null;
  }

  private async exchange(code: string): Promise<OAuthTokens> {
    if (this.verifier === null) {
      throw new MyQApiError('The PKCE verifier is missing');
    }
    return exchangeCode(this.session, code, this.verifier);
  }

  private async followRedirects(page: HttpPage): Promise<{ code: string | null; page: HttpPage }> {
    let current = page;
    debug(current);
    for (let i = 0; i < 12; i++) {
      const target = redirectTarget(current);
      if (target === null) {
        return { code: null, page: current };
      }
      if (target.startsWith(OAUTH_REDIRECT_URI)) {
        return { code: redirectCode(target), page: current };
      }
      current = await this.session.requestPage('GET', target, { headers: loginHeaders() });
      debug(current);
    }
    throw new MyQApiError('Too many redirects while completing MyQ sign-in');
  }

  private async selectMfaMethod(
    page: HttpPage, mfaMethod: string,
  ): Promise<{ code: string | null; page: HttpPage }> {
    const serverMethod = ({ [MFA_METHOD_EMAIL]: 'Email', [MFA_METHOD_SMS]: 'Sms' } as Record<string, string>)[mfaMethod];
    if (!serverMethod) {
      throw new MyQApiError('Unsupported MyQ MFA method');
    }
    const form = otpForm(page);
    let selected: string | undefined;
    for (const [name, value] of Object.entries(form.fields)) {
      if (name.toLowerCase() === 'selectedmfamethod') {
        selected = value;
      }
    }
    if (selected !== undefined && selected.toLowerCase() === serverMethod.toLowerCase()) {
      return { code: null, page };
    }
    const url = new URL(page.url);
    const query = new URLSearchParams();
    for (const [name, value] of url.searchParams.entries()) {
      if (name.toLowerCase() !== 'selectedmfamethod') {
        query.append(name, value);
      }
    }
    query.append('selectedMfaMethod', serverMethod);
    url.search = query.toString();
    const switched = await this.session.requestPage('GET', url.toString(), {
      headers: loginHeaders(page.url),
    });
    return this.followRedirects(switched);
  }

  private async followConsent(
    code: string | null, page: HttpPage,
  ): Promise<{ code: string | null; page: HttpPage }> {
    if (code !== null) {
      return { code, page };
    }
    if (new URL(page.url).pathname.toLowerCase() !== '/consent') {
      return { code: null, page };
    }
    const form = consentForm(page.body);
    const postUrl = new URL(form.action, page.url).toString();
    let consented = await this.session.requestPage('POST', postUrl, {
      data: form.fields,
      headers: loginHeaders(page.url, true),
    });
    if (consented.status === 200) {
      const resumed = authorizationReturnUrl(postUrl);
      if (resumed) {
        consented = await this.session.requestPage('GET', resumed, {
          headers: loginHeaders(page.url),
        });
      }
    }
    return this.followRedirects(consented);
  }

  private setMfaForm(page: HttpPage): void {
    const form = otpForm(page);
    this.mfaForm = {
      pageUrl: page.url,
      action: new URL(form.action, page.url).toString(),
      fields: form.fields,
      otpField: form.otpField!,
    };
  }
}

export function loginHeaders(referer?: string, formPost = false): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Sec-CH-UA': '"Chromium";v="153", "Google Chrome";v="153", "Not A Brand";v="99"',
    'Sec-CH-UA-Mobile': '?1',
    'Sec-CH-UA-Platform': '"Android"',
    'User-Agent': BROWSER_USER_AGENT,
    'Upgrade-Insecure-Requests': '1',
  };
  if (referer !== undefined) {
    headers['Referer'] = referer;
  }
  if (formPost) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    headers['Origin'] = IDENTITY_BASE_URL;
  }
  return headers;
}

function redirectTarget(page: HttpPage): string | null {
  if (page.location !== null) {
    return new URL(page.location, page.url).toString();
  }
  if (page.status !== 200 || page.url.split('?')[0] !== `${IDENTITY_BASE_URL}/Account/SignInComplete`) {
    return null;
  }
  raiseForAuthBlock(page);
  return authorizationReturnUrl(page.url);
}

function authorizationReturnUrl(url: string): string | null {
  const values = new URL(url).searchParams.getAll('returnUrl');
  if (values.length !== 1) {
    return null;
  }
  let target: URL;
  try {
    target = new URL(values[0], IDENTITY_BASE_URL);
  } catch {
    return null;
  }
  const callback = `${IDENTITY_BASE_URL}/connect/authorize/callback`;
  if (target.toString().split('?')[0] !== callback || target.hash) {
    return null;
  }
  return target.toString();
}

function redirectCode(redirectUrl: string): string {
  const code = new URL(redirectUrl).searchParams.get('code') ?? '';
  if (!code) {
    throw new MyQApiError('The MyQ callback did not contain an authorization code');
  }
  return code;
}

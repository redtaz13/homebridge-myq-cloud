// Minimal cookie-aware HTTP session on top of global fetch.
// Node's fetch has no cookie jar, and the MyQ identity flow depends on
// cookies surviving a chain of manual redirects, so we keep one here.
import { MyQRateLimitError } from './errors.js';
import { RATE_LIMIT_MIN_RETRY_SECONDS } from './constants.js';

export interface HttpPage {
  url: string;
  status: number;
  location: string | null;
  body: string;
}

export class RequestCooldown {
  private retryAtByHost = new Map<string, number>();

  check(url: string): void {
    const remaining = (this.retryAtByHost.get(new URL(url).host) ?? 0) - Date.now();
    if (remaining > 0) {
      throw new MyQRateLimitError(remaining / 1000);
    }
  }

  checkResponse(url: string, status: number, headers: Headers): void {
    if (status !== 429 && !(status === 503 && headers.get('retry-after'))) {
      return;
    }
    const host = new URL(url).host;
    const until = Date.now() + retryDelaySeconds(headers.get('retry-after')) * 1000;
    this.retryAtByHost.set(host, Math.max(this.retryAtByHost.get(host) ?? 0, until));
    throw new MyQRateLimitError(Math.max(0, (until - Date.now()) / 1000));
  }
}

function retryDelaySeconds(value: string | null): number {
  if (value === null) {
    return RATE_LIMIT_MIN_RETRY_SECONDS;
  }
  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    return Math.max(RATE_LIMIT_MIN_RETRY_SECONDS, seconds);
  }
  const at = Date.parse(value);
  if (!Number.isNaN(at)) {
    return Math.max(RATE_LIMIT_MIN_RETRY_SECONDS, (at - Date.now()) / 1000);
  }
  return RATE_LIMIT_MIN_RETRY_SECONDS;
}

export class CookieSession {
  private cookies = new Map<string, Map<string, string>>();

  private cookieHeader(url: string): string | undefined {
    const jar = this.cookies.get(new URL(url).host);
    if (!jar || jar.size === 0) {
      return undefined;
    }
    return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  private storeCookies(url: string, headers: Headers): void {
    const setCookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
    if (setCookies.length === 0) {
      return;
    }
    const host = new URL(url).host;
    const jar = this.cookies.get(host) ?? new Map<string, string>();
    for (const header of setCookies) {
      const pair = header.split(';', 1)[0];
      const eq = pair.indexOf('=');
      if (eq > 0) {
        jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    }
    this.cookies.set(host, jar);
  }

  async fetch(url: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    const cookie = this.cookieHeader(url);
    if (cookie && !headers.has('cookie')) {
      headers.set('cookie', cookie);
    }
    const response = await fetch(url, { ...init, headers, redirect: init.redirect ?? 'manual' });
    this.storeCookies(url, response.headers);
    return response;
  }

  /** Fetch a page without following redirects (identity-flow steps). */
  async requestPage(
    method: string,
    url: string,
    opts: { data?: Record<string, string>; headers?: Record<string, string> } = {},
  ): Promise<HttpPage> {
    const body = opts.data ? new URLSearchParams(opts.data).toString() : undefined;
    const response = await this.fetch(url, { method, headers: opts.headers, body });
    return {
      url: response.url || url,
      status: response.status,
      location: response.headers.get('location'),
      body: await response.text(),
    };
  }
}

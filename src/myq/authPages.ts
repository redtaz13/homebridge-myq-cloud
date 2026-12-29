// Ported from myqcloud/auth_pages.py (bvdcode/myqcloud, MIT).
import { parseForms, type ParsedForm } from './forms.js';
import type { HttpPage } from './http.js';
import {
  MyQApiError, MyQAuthorizationDeniedError, MyQCloudflareChallengeError, MyQUnsupportedAuthPageError,
} from './errors.js';

export interface MfaForm {
  pageUrl: string;
  action: string;
  fields: Record<string, string>;
  otpField: string;
}

function pageSummary(page: HttpPage): string {
  let path = '/';
  try {
    path = new URL(page.url).pathname || '/';
  } catch { /* keep default */ }
  return `HTTP ${page.status} at ${path}`;
}

export function loginForm(page: HttpPage): ParsedForm {
  const form = parseForms(page.body, page.url).find((f) => f.passwordField && f.emailField);
  if (!form) {
    throw new MyQApiError(`The MyQ sign-in form was not found (${pageSummary(page)})`);
  }
  return form;
}

export function otpForm(page: HttpPage): ParsedForm {
  const forms = parseForms(page.body, page.url);
  const form = forms.find((f) => f.otpField);
  if (!form || page.status < 200 || page.status >= 300) {
    const message = `The MyQ MFA form was not recognized (${pageSummary(page)}, forms=${forms.length})`;
    if (page.status >= 200 && page.status < 300) {
      throw new MyQUnsupportedAuthPageError(message);
    }
    throw new MyQApiError(message);
  }
  return form;
}

export function consentForm(pageHtml: string): ParsedForm {
  const form = parseForms(pageHtml).find((f) => f.action.toLowerCase().includes('consent'));
  if (!form || !form.action) {
    throw new MyQApiError('The MyQ consent form was not recognized');
  }
  return { ...form, fields: { ...form.fields, button: 'yes' } };
}

export function validationError(pageHtml: string): string | null {
  const flattened = pageHtml.replace(/\s+/g, ' ');
  const match = /validation-summary-errors.*?<ul>(.*?)<\/ul>|field-validation-error[^>]*>(.*?)</i.exec(flattened);
  if (!match) {
    return null;
  }
  const raw = match[1] ?? match[2] ?? '';
  const message = raw.replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ').trim();
  return message || null;
}

export function raiseForAuthBlock(page: HttpPage): void {
  if (page.body.includes('Just a moment') || page.body.includes('Verify you are human')) {
    throw new MyQCloudflareChallengeError(
      `Interactive browser verification required (${pageSummary(page)})`);
  }
  let path = '';
  try {
    path = new URL(page.url).pathname.toLowerCase();
  } catch { /* ignore */ }
  if (page.status === 403 && path === '/connect/authorize' && page.body.includes('Resource not authorized')) {
    throw new MyQAuthorizationDeniedError(
      `Authorization request denied (${pageSummary(page)}, reason=Resource not authorized)`);
  }
}

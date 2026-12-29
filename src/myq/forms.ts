// Ported from myqcloud/auth_forms.py (bvdcode/myqcloud, MIT).
// The Python original uses html.parser; this is a small tag scanner that
// extracts the same information from the identity provider's forms.
export interface ParsedForm {
  action: string;
  fields: Record<string, string>;
  emailField: string | null;
  passwordField: string | null;
  otpField: string | null;
}

interface RawInput {
  name?: string;
  type?: string;
  value?: string;
  id?: string;
  autocomplete?: string;
  disabled: boolean;
  checked: boolean;
}

function parseAttributes(tag: string): Map<string, string | null> {
  const attrs = new Map<string, string | null>();
  const re = /([a-zA-Z-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag)) !== null) {
    attrs.set(m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? null);
  }
  return attrs;
}

export function parseForms(pageHtml: string, pageUrl = ''): ParsedForm[] {
  const forms: ParsedForm[] = [];
  const formRe = /<form\b([^>]*)>([\s\S]*?)(?:<\/form>|$)/gi;
  let fm: RegExpExecArray | null;
  while ((fm = formRe.exec(pageHtml)) !== null) {
    const formAttrs = parseAttributes(fm[1]);
    const action = formAttrs.get('action') ?? '';
    const inputs: RawInput[] = [];
    const inputRe = /<input\b([^>]*)>/gi;
    let im: RegExpExecArray | null;
    while ((im = inputRe.exec(fm[2])) !== null) {
      const a = parseAttributes(im[1]);
      inputs.push({
        name: a.get('name') ?? undefined,
        type: a.get('type') ?? undefined,
        value: a.get('value') ?? undefined,
        id: a.get('id') ?? undefined,
        autocomplete: a.get('autocomplete') ?? undefined,
        disabled: a.has('disabled'),
        checked: a.has('checked'),
      });
    }
    forms.push(parseForm(action, inputs, pageUrl));
  }
  return forms;
}

function parseForm(action: string, inputs: RawInput[], pageUrl: string): ParsedForm {
  const fields: Record<string, string> = {};
  const emailFields: string[] = [];
  const passwordFields: string[] = [];
  const otpFields: string[] = [];
  const visibleFields: string[] = [];

  for (const input of inputs) {
    const name = input.name;
    if (!name || input.disabled) {
      continue;
    }
    const type = (input.type ?? 'text').toLowerCase();
    if (['button', 'image', 'reset', 'submit', 'file'].includes(type)) {
      continue;
    }
    if (type === 'checkbox' || type === 'radio') {
      if (input.checked) {
        fields[name] = input.value ?? 'on';
      }
      continue;
    }
    fields[name] = input.value ?? '';
    if (type === 'hidden') {
      continue;
    }
    const identity = `${name} ${input.id ?? ''} ${input.autocomplete ?? ''}`.toLowerCase();
    if (type === 'email' || identity.includes('email')) {
      emailFields.push(name);
    }
    if (type === 'password') {
      passwordFields.push(name);
    }
    if (['number', 'tel', 'text'].includes(type) && !emailFields.includes(name)) {
      visibleFields.push(name);
      if (isOtpField(identity)) {
        otpFields.push(name);
      }
    }
  }

  return {
    action,
    fields,
    emailField: single(emailFields),
    passwordField: single(passwordFields),
    otpField: otpField(action, pageUrl, otpFields, visibleFields),
  };
}

function otpField(action: string, pageUrl: string, otpFields: string[], visibleFields: string[]): string | null {
  if (otpFields.length > 0) {
    return single(otpFields);
  }
  let path = '';
  try {
    path = new URL(action, pageUrl || 'https://placeholder.invalid').pathname.toLowerCase();
  } catch {
    return null;
  }
  if (!path.includes('verifyotp')) {
    return null;
  }
  const codeFields = visibleFields.filter((n) => n.toLowerCase().endsWith('code'));
  if (codeFields.length > 0) {
    return single(codeFields);
  }
  return single(visibleFields);
}

function isOtpField(identity: string): boolean {
  return identity.includes('otp') || identity.includes('one-time-code') ||
    /(^|\W)(verification|security)[_-]?code($|\W)/.test(identity);
}

function single(fields: string[]): string | null {
  return fields.length === 1 ? fields[0] : null;
}

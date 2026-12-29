#!/usr/bin/env node
// One-time interactive MyQ sign-in for homebridge-myq-cloud.
//
// Homebridge has no interactive UI for MyQ's email/SMS verification or its
// Cloudflare/browser fallback, so sign-in happens here once. The resulting
// OAuth tokens are saved to the token file the plugin reads; the plugin
// refreshes them automatically from then on. Your password is never saved.
//
// Usage:
//   npx homebridge-myq-auth [--tokens-file /path/to/myq-tokens.json]
// Default token file: ~/.homebridge/myq-tokens.json (the plugin's default
// when Homebridge uses the default storage path).
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { CookieSession } from '../myq/http.js';
import { MyQLoginSession } from '../myq/login.js';
import { saveTokens } from '../myq/tokenStore.js';
import { MFA_METHOD_EMAIL, MFA_METHOD_SMS } from '../myq/constants.js';
import {
  MyQAuthorizationDeniedError, MyQCloudflareChallengeError, MyQUnsupportedAuthPageError,
} from '../myq/errors.js';
import type { OAuthTokens } from '../myq/oauth.js';

function tokensPathFromArgs(): string {
  const idx = process.argv.indexOf('--tokens-file');
  if (idx >= 0 && process.argv[idx + 1]) {
    return process.argv[idx + 1];
  }
  return join(homedir(), '.homebridge', 'myq-tokens.json');
}

async function main(): Promise<void> {
  const tokensPath = tokensPathFromArgs();
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    console.log('MyQ sign-in for Homebridge');
    console.log('1) Automatic sign-in (email + password, then email/SMS code)');
    console.log('2) Browser sign-in (sign in on the MyQ website, paste the callback address)');
    const choice = (await rl.question('Choose 1 or 2 [1]: ')).trim() || '1';

    const session = new CookieSession();
    const login = new MyQLoginSession(session);
    let tokens: OAuthTokens | null = null;

    if (choice === '2') {
      tokens = await browserSignIn(rl, login);
    } else {
      const email = (await rl.question('MyQ email: ')).trim();
      const password = await rl.question('MyQ password (not saved): ');
      const methodAnswer = (await rl.question('Verification code by email or sms? [email]: ')).trim().toLowerCase();
      const method = methodAnswer === 'sms' ? MFA_METHOD_SMS : MFA_METHOD_EMAIL;
      try {
        tokens = await login.start(email, password, method);
        while (!tokens && login.hasPendingMfa) {
          const code = (await rl.question('Enter the 6-digit verification code: ')).trim();
          tokens = await login.submitMfa(code);
        }
      } catch (e) {
        if (e instanceof MyQCloudflareChallengeError || e instanceof MyQAuthorizationDeniedError ||
            e instanceof MyQUnsupportedAuthPageError) {
          console.log(`\nAutomatic sign-in could not continue (${(e as Error).message}).`);
          console.log('Falling back to browser sign-in…\n');
          tokens = await browserSignIn(rl, login);
        } else {
          throw e;
        }
      }
    }

    if (!tokens) {
      console.error('Sign-in did not complete.');
      process.exitCode = 1;
      return;
    }
    saveTokens(tokensPath, tokens);
    console.log(`\nSigned in. Tokens saved to ${tokensPath}`);
    console.log('Restart Homebridge — the plugin will use and refresh these tokens.');
  } finally {
    rl.close();
  }
}

async function browserSignIn(
  rl: ReturnType<typeof createInterface>, login: MyQLoginSession,
): Promise<OAuthTokens> {
  const url = login.startBrowser();
  console.log('\nOpen this address in Chrome and sign in to MyQ:');
  console.log(url);
  console.log('\nBefore signing in, press F12, open Network, and enable "Preserve log".');
  console.log('After sign-in, find the failed redirect to com.myqops://android?...');
  console.log('(Network tab, filter "callback", last redirect, Location response header),');
  console.log('copy the whole address, and paste it here within 10 minutes.');
  console.log('Keep it private — it contains a sign-in code.\n');
  const callback = (await rl.question('Callback address: ')).trim();
  return login.completeBrowser(callback);
}

main().catch((e) => {
  console.error(`Sign-in failed: ${(e as Error).message}`);
  process.exitCode = 1;
});

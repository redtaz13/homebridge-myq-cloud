import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import type { OAuthTokens } from './oauth.js';

export function loadTokens(path: string): OAuthTokens | null {
  if (!existsSync(path)) {
    return null;
  }
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  if (typeof parsed['accessToken'] !== 'string' || typeof parsed['refreshToken'] !== 'string' ||
      typeof parsed['expiresAt'] !== 'number') {
    throw new Error(`Token file ${path} is not in the expected format`);
  }
  return {
    accessToken: parsed['accessToken'],
    refreshToken: parsed['refreshToken'],
    expiresAt: parsed['expiresAt'],
  };
}

export function saveTokens(path: string, tokens: OAuthTokens): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(tokens, null, 2), { mode: 0o600 });
  renameSync(tmp, path);
}

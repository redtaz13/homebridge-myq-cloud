// Ported from myqcloud/app_check.py (bvdcode/myqcloud, MIT).
import { APP_CHECK_PREFIX, APP_CHECK_PROFILE_DATA, APP_CHECK_PROFILE_MASK, APP_CHECK_SUFFIX } from './constants.js';

export interface AppCheckProfile {
  resource: string;
  parameters: Record<string, string>;
  payload: Record<string, string>;
  headers: Record<string, string>;
}

export function loadAppCheckProfile(): AppCheckProfile {
  const data = Buffer.concat([APP_CHECK_PREFIX, APP_CHECK_PROFILE_DATA, APP_CHECK_SUFFIX]);
  const decoded = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) {
    decoded[i] = data[i] ^ APP_CHECK_PROFILE_MASK[i % APP_CHECK_PROFILE_MASK.length];
  }
  const [project, application, credential, attestation, pkg, certificate] =
    decoded.toString('ascii').split('\0');
  return {
    resource: `projects/${project}/apps/${application}:exchangeDebugToken`,
    parameters: { key: credential },
    payload: { debugToken: attestation },
    headers: { 'X-Android-Package': pkg, 'X-Android-Cert': certificate },
  };
}

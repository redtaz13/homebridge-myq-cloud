// Ported from myqcloud/const.py (bvdcode/myqcloud, MIT).
export const MFA_METHOD_EMAIL = 'email';
export const MFA_METHOD_SMS = 'sms';

export const IDENTITY_BASE_URL = 'https://partner-identity.myq-cloud.com';
export const ACCOUNTS_BASE_URL = 'https://accounts.myq-cloud.com';
export const DEVICES_BASE_URL = 'https://devices.myq-cloud.com';
export const GARAGE_DEVICES_BASE_URL = 'https://account-devices-gdo.myq-cloud.com';
export const LIGHT_DEVICES_BASE_URL = 'https://account-devices-lamp.myq-cloud.com';

export const OAUTH_CLIENT_ID = 'ANDROID_CGI_MYQ';
export const OAUTH_REDIRECT_URI = 'com.myqops://android';
export const OAUTH_SCOPE = 'MyQ_Residential offline_access';
export const APP_VERSION = '5.243.1.73243';
export const USER_AGENT = 'sdk_gphone_x86/Android 11';
export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/153.0.0.0 Mobile Safari/537.36';
export const BRAND_ID = '1';

export const BROWSER_AUTH_TIMEOUT_MS = 10 * 60 * 1000;
export const TOKEN_EXPIRY_MARGIN_MS = 60 * 1000;
export const RATE_LIMIT_MIN_RETRY_SECONDS = 60;

// Firebase App Check registration blobs, kept obfuscated exactly as upstream
// (myqcloud/const.py APP_CHECK_DATA + myqcloud/oauth.py _APP_CHECK_DATA,
// combined with myqcloud/app_check.py _PROFILE_DATA/_PROFILE_MASK).
export const APP_CHECK_PREFIX = Buffer.from(
  '26ce38db38df881debb4aa63859dfc9f73874291c4c7091ff400244f7203664472837397' +
  '22c99b1cf1b9e43bd8c3e6d2209204f3c0980c1dae552a760b722c1d18ce0daf3bc9a331', 'hex');
export const APP_CHECK_SUFFIX = Buffer.from(
  '7b9653e3999c5147e355731238543f1865db209038c08800ecb8ac24878aa0eb729504f3' +
  '919c0f19a8512517730b604e2f877ec02ecc8b16aee8e738de90b08d2f950ef3ccc55d10', 'hex');
export const APP_CHECK_PROFILE_DATA = Buffer.from(
  'caade842d9a6b999558403ddb2a40071996457317d53021908d03ef67e98a843aa9f9c3f' +
  'c7c7e1dd22d902a4c0c81510f905295b0c08624872f37cb379e8de4698beb167c490b98a', 'hex');
export const APP_CHECK_PROFILE_MASK = Buffer.from(
  '4bb749f64cade97398ddde0aeaf3d1eb16f43691f5fd3829cd341d764a3b567c', 'hex');

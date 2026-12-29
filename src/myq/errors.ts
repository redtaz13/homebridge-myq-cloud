// Ported from myqcloud/exceptions.py (bvdcode/myqcloud, MIT).
export class MyQError extends Error {}
export class MyQAuthenticationError extends MyQError {}
export class MyQForbiddenError extends MyQAuthenticationError {}
export class MyQInvalidCredentialsError extends MyQAuthenticationError {}
export class MyQInvalidMfaError extends MyQAuthenticationError {}
export class MyQCloudflareChallengeError extends MyQError {}
export class MyQAuthorizationDeniedError extends MyQError {}
export class MyQBrowserSessionExpiredError extends MyQError {}
export class MyQInvalidCallbackError extends MyQError {}
export class MyQApiError extends MyQError {}
export class MyQUnsupportedDeviceError extends MyQApiError {}
export class MyQUnsupportedAuthPageError extends MyQApiError {}
export class MyQRateLimitError extends MyQApiError {
  constructor(public retryAfterSeconds: number) {
    super('MyQ service requests are temporarily paused');
  }
}

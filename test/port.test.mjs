import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseForms } from '../dist/myq/forms.js';
import { loadAppCheckProfile } from '../dist/myq/appCheck.js';
import { BrowserAuthorization } from '../dist/myq/browserAuth.js';
import { createAuthorizationUrl } from '../dist/myq/oauth.js';
import { parseGarageDoor, parseLight } from '../dist/myq/models.js';
import { IDENTITY_BASE_URL } from '../dist/myq/constants.js';

test('form parser finds login fields and hidden values', () => {
  const html = `<form action="/Account/Login" method="post">
    <input name="__RequestVerificationToken" type="hidden" value="tok123" />
    <input name="Email" id="Email" type="email" />
    <input name="Password" id="Password" type="password" />
    <input type="submit" value="Sign in" /></form>`;
  const [form] = parseForms(html, 'https://partner-identity.myq-cloud.com/Account/Login');
  assert.equal(form.emailField, 'Email');
  assert.equal(form.passwordField, 'Password');
  assert.equal(form.fields['__RequestVerificationToken'], 'tok123');
});

test('form parser finds OTP field on verifyotp form', () => {
  const html = `<form action="/Account/VerifyOtp" method="post">
    <input name="__RequestVerificationToken" type="hidden" value="t" />
    <input name="OtpCode" id="OtpCode" type="text" autocomplete="one-time-code" /></form>`;
  const [form] = parseForms(html, 'https://partner-identity.myq-cloud.com/Account/VerifyOtp');
  assert.equal(form.otpField, 'OtpCode');
});

test('app check profile decodes to the myQ android app registration', () => {
  const profile = loadAppCheckProfile();
  assert.match(profile.resource, /^projects\/.+\/apps\/1:\d+:android:[0-9a-f]+:exchangeDebugToken$/);
  assert.equal(profile.headers['X-Android-Package'], 'com.chamberlain.android.liftmaster.myq');
  assert.ok(profile.parameters.key.length > 10);
  assert.ok(profile.payload.debugToken.length > 10);
});

test('browser authorization validates state, issuer and single use', () => {
  const { url } = createAuthorizationUrl();
  const auth = BrowserAuthorization.create(url);
  const state = new URL(auth.url).searchParams.get('state');
  const callback = `com.myqops://android?code=abc123&state=${state}&iss=${encodeURIComponent(IDENTITY_BASE_URL)}`;
  assert.equal(auth.consume(callback), 'abc123');
  assert.throws(() => auth.consume(callback), /expired/i);
});

test('browser authorization rejects a foreign callback', () => {
  const { url } = createAuthorizationUrl();
  const auth = BrowserAuthorization.create(url);
  assert.throws(
    () => auth.consume('com.myqops://android?code=x&state=wrong&iss=https%3A%2F%2Fpartner-identity.myq-cloud.com'),
    /does not match|Invalid/,
  );
});

test('device parsing maps door and light state', () => {
  const door = parseGarageDoor('acct1', {
    serial_number: 'CG123', name: 'Garage', device_model: '87504', device_type: 'garagedoor',
    state: { door_state: 'closed', online: true, active_fault_codes: [] },
  });
  assert.equal(door.doorState, 'closed');
  assert.equal(door.isGate, false);
  const gate = parseGarageDoor('acct1', {
    serial_number: 'CG9', name: 'Gate', device_type: 'gate', state: { door_state: 'open' },
  });
  assert.equal(gate.isGate, true);
  const light = parseLight('acct1', {
    serial_number: 'L1', name: 'Porch', state: { lamp_state: 'ON', online: true },
  });
  assert.equal(light.lampState, 'on');
});

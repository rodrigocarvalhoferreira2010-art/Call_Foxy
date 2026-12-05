import test from 'node:test';
import assert from 'node:assert/strict';
import { generateFallbackUsername, resolveAuthErrorTranslationKey } from './authErrors';

test('resolveAuthErrorTranslationKey maps Firebase Email/Password and Google errors', () => {
  assert.equal(resolveAuthErrorTranslationKey({ code: 'auth/email-already-in-use' }), 'auth.errEmailInUse');
  assert.equal(resolveAuthErrorTranslationKey({ code: 'auth/weak-password' }), 'auth.errWeakPassword');
  assert.equal(resolveAuthErrorTranslationKey({ code: 'auth/invalid-credential' }), 'auth.errInvalidCredential');
  assert.equal(resolveAuthErrorTranslationKey({ code: 'auth/wrong-password' }), 'auth.errInvalidCredential');
  assert.equal(resolveAuthErrorTranslationKey({ code: 'auth/user-not-found' }), 'auth.errInvalidCredential');
  assert.equal(resolveAuthErrorTranslationKey({ code: 'auth/invalid-email' }), 'auth.errInvalidEmail');
  assert.equal(resolveAuthErrorTranslationKey({ code: 'auth/network-request-failed' }), 'auth.errNetwork');
  assert.equal(resolveAuthErrorTranslationKey({ code: 'auth/too-many-requests' }), 'auth.errTooManyRequests');
  assert.equal(resolveAuthErrorTranslationKey({ code: 'auth/operation-not-allowed' }), 'auth.emailDisabled');
  assert.equal(resolveAuthErrorTranslationKey({ code: 'USER_CANCELLED' }), 'auth.googlePopupClosed');
  assert.equal(resolveAuthErrorTranslationKey(new Error('Google Sign-In failed: [10] Developer console is not set up correctly')), 'auth.googleNativeConfig');
  assert.equal(resolveAuthErrorTranslationKey(new Error('GOOGLE_POPUP_BLOCKED')), 'auth.googlePopupBlocked');
  assert.equal(resolveAuthErrorTranslationKey(new Error('unknown error')), null);
});

test('generateFallbackUsername creates valid 2..32 char unique username from email', () => {
  const generated = generateFallbackUsername('Alex.Silva+1@example.com', 'ab12');
  assert.equal(generated, 'AlexSilva1_ab12');
  assert.ok(generated.length >= 2 && generated.length <= 32);

  const shortEmail = generateFallbackUsername('a@b.co', '9z8x');
  assert.equal(shortEmail, 'foxy_9z8x');
});

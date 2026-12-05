import type { TranslationKey } from '../i18n/translations';

export function resolveAuthErrorTranslationKey(err: unknown): TranslationKey | null {
  const code =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const combined = `${code} ${msg}`;

  if (
    code === 'USER_CANCELLED' ||
    combined.includes('popup-closed-by-user') ||
    combined.includes('cancelled-popup-request') ||
    combined.includes('USER_CANCELLED')
  ) {
    return 'auth.googlePopupClosed';
  }
  if (msg === 'GOOGLE_POPUP_BLOCKED' || code === 'auth/popup-blocked' || combined.includes('popup-blocked')) {
    return 'auth.googlePopupBlocked';
  }
  if (
    msg === 'GOOGLE_NATIVE_CONFIG' ||
    combined.includes('Developer console') ||
    combined.includes('28404') ||
    combined.includes('28444') ||
    combined.includes('Client ID is not set') ||
    combined.includes('No credentials available') ||
    /\b10:/.test(combined)
  ) {
    return 'auth.googleNativeConfig';
  }
  if (
    msg === 'GOOGLE_REDIRECT_FAILED' ||
    msg === 'GOOGLE_NATIVE_NO_ID_TOKEN' ||
    combined.includes('operation-not-supported') ||
    combined.includes('unauthorized-domain') ||
    combined.includes('web-storage-unsupported')
  ) {
    return 'auth.googleRedirectFailed';
  }
  if (code === 'auth/email-already-in-use' || combined.includes('email-already-in-use')) {
    return 'auth.errEmailInUse';
  }
  if (code === 'auth/weak-password' || combined.includes('weak-password')) {
    return 'auth.errWeakPassword';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    combined.includes('invalid-credential') ||
    combined.includes('wrong-password') ||
    combined.includes('user-not-found')
  ) {
    return 'auth.errInvalidCredential';
  }
  if (code === 'auth/invalid-email' || combined.includes('invalid-email')) {
    return 'auth.errInvalidEmail';
  }
  if (code === 'auth/network-request-failed' || combined.includes('network-request-failed')) {
    return 'auth.errNetwork';
  }
  if (code === 'auth/too-many-requests' || combined.includes('too-many-requests')) {
    return 'auth.errTooManyRequests';
  }
  if (code === 'auth/operation-not-allowed' || combined.includes('operation-not-allowed')) {
    return 'auth.emailDisabled';
  }
  return null;
}

export function generateFallbackUsername(email: string, suffixSeed?: string): string {
  const rawPrefix = (email.split('@')[0] || 'foxy').replace(/[^a-zA-Z0-9_]/g, '');
  const prefix = (rawPrefix.length >= 2 ? rawPrefix : 'foxy').slice(0, 20);
  const suffix = (suffixSeed || Math.random().toString(36).slice(2, 6)).replace(/[^a-zA-Z0-9]/g, '').slice(0, 6) || 'fox';
  return `${prefix}_${suffix}`.slice(0, 32);
}

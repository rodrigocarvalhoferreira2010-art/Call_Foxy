import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedCorsOrigin, parseAllowedOriginsEnv } from './cors.ts';

test('isAllowedCorsOrigin allows Capacitor Android/iOS, localhost, and Render origins', () => {
  const extra = parseAllowedOriginsEnv('https://custom.example.com/');

  assert.equal(isAllowedCorsOrigin('https://localhost', extra), true);
  assert.equal(isAllowedCorsOrigin('http://localhost', extra), true);
  assert.equal(isAllowedCorsOrigin('http://localhost:5173', extra), true);
  assert.equal(isAllowedCorsOrigin('capacitor://localhost', extra), true);
  assert.equal(isAllowedCorsOrigin('ionic://localhost', extra), true);
  assert.equal(isAllowedCorsOrigin('https://callfoxy-teste.onrender.com', extra), true);
  assert.equal(isAllowedCorsOrigin('https://user.github.io', extra), true);
  assert.equal(isAllowedCorsOrigin('https://custom.example.com', extra), true);

  assert.equal(isAllowedCorsOrigin('https://evil.example.org', extra), false);
  assert.equal(isAllowedCorsOrigin(undefined, extra), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NATIVE_FALLBACK_API_URL,
  buildApiUrl,
  buildWsUrl,
  normalizeApiBaseUrl,
  resolveApiBaseUrl,
  resolveMediaUrl,
} from './api.ts';

test('normalizeApiBaseUrl trims whitespace and trailing slashes', () => {
  assert.equal(normalizeApiBaseUrl('  https://callfoxy-teste.onrender.com///  '), 'https://callfoxy-teste.onrender.com');
  assert.equal(normalizeApiBaseUrl(''), '');
  assert.equal(normalizeApiBaseUrl(undefined), '');
});

test('resolveApiBaseUrl uses relative "" on web and fallback URL on native Capacitor', () => {
  assert.equal(resolveApiBaseUrl(undefined, false), '');
  assert.equal(resolveApiBaseUrl('', false), '');
  assert.equal(resolveApiBaseUrl(undefined, true), NATIVE_FALLBACK_API_URL);
  assert.equal(resolveApiBaseUrl('https://custom.callfoxy.app/', true), 'https://custom.callfoxy.app');
  assert.equal(resolveApiBaseUrl('https://custom.callfoxy.app/', false), 'https://custom.callfoxy.app');
});

test('buildApiUrl and buildWsUrl produce relative paths on web and full URLs on native', () => {
  assert.equal(buildApiUrl('/api/rooms', ''), '/api/rooms');
  assert.equal(buildApiUrl('api/rooms', ''), '/api/rooms');
  assert.equal(buildApiUrl('/api/rooms', NATIVE_FALLBACK_API_URL), 'https://callfoxy-teste.onrender.com/api/rooms');
  assert.equal(buildWsUrl('/ws', NATIVE_FALLBACK_API_URL), 'wss://callfoxy-teste.onrender.com/ws');
  assert.equal(buildWsUrl('/ws', 'http://192.168.1.50:3000'), 'ws://192.168.1.50:3000/ws');
});

test('resolveMediaUrl prefixes uploaded /api/ paths on native while keeping bundled /src/assets relative', () => {
  assert.equal(resolveMediaUrl('/api/uploads/avatars/a.jpg', ''), '/api/uploads/avatars/a.jpg');
  assert.equal(
    resolveMediaUrl('/api/uploads/avatars/a.jpg', NATIVE_FALLBACK_API_URL),
    'https://callfoxy-teste.onrender.com/api/uploads/avatars/a.jpg'
  );
  assert.equal(
    resolveMediaUrl('/api/uploads/audio/clip.mp3', NATIVE_FALLBACK_API_URL),
    'https://callfoxy-teste.onrender.com/api/uploads/audio/clip.mp3'
  );
  assert.equal(
    resolveMediaUrl('/src/assets/images/avatar_fox_orange_1796410113166.jpg', NATIVE_FALLBACK_API_URL),
    '/src/assets/images/avatar_fox_orange_1796410113166.jpg'
  );
  assert.equal(resolveMediaUrl('https://lh3.googleusercontent.com/a/123', NATIVE_FALLBACK_API_URL), 'https://lh3.googleusercontent.com/a/123');
});

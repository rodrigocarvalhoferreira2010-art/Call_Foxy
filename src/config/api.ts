import { Capacitor } from '@capacitor/core';

export const NATIVE_FALLBACK_API_URL = 'https://callfoxy-teste.onrender.com';

export function normalizeApiBaseUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}

export function isNativeCapacitor(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function resolveApiBaseUrl(
  envApiUrl: string | undefined = typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env.VITE_API_URL as string | undefined)
    : undefined,
  native: boolean = isNativeCapacitor()
): string {
  const configured = normalizeApiBaseUrl(envApiUrl);
  if (configured) return configured;
  return native ? NATIVE_FALLBACK_API_URL : '';
}

export const API_BASE_URL: string = resolveApiBaseUrl();

export function buildApiUrl(path: string, baseUrl: string = API_BASE_URL): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}

export function buildWsUrl(path = '/ws', baseUrl: string = API_BASE_URL): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (baseUrl) {
    const parsed = new URL(baseUrl);
    const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProto}//${parsed.host}${normalizedPath}`;
  }
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}${normalizedPath}`;
  }
  return `ws://localhost:3000${normalizedPath}`;
}

export function resolveMediaUrl(url?: string | null, baseUrl: string = API_BASE_URL): string {
  const value = (url || '').trim();
  if (!value) return '';
  if (/^(https?:|data:|blob:)/i.test(value)) return value;
  if (baseUrl && (value.startsWith('/api/') || value.startsWith('/uploads/'))) {
    return `${baseUrl}${value}`;
  }
  return value;
}

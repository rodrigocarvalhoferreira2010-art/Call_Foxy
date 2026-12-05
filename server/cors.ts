const ALLOWED_CORS_PATTERNS: RegExp[] = [
  /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i,
  /^capacitor:\/\/localhost$/i,
  /^ionic:\/\/localhost$/i,
  /^https:\/\/[a-z0-9-]+\.onrender\.com$/i,
  /^https:\/\/[a-z0-9-]+\.github\.io$/i,
  /^https:\/\/[a-z0-9-]+\.web\.app$/i,
  /^https:\/\/[a-z0-9-]+\.firebaseapp\.com$/i,
  /^https:\/\/[a-z0-9-]+\.run\.app$/i,
];

export function parseAllowedOriginsEnv(raw?: string): Set<string> {
  return new Set(
    (raw || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );
}

export function isAllowedCorsOrigin(origin: string | undefined, extraOrigins: Set<string>): boolean {
  if (!origin) return false;
  const normalized = origin.trim().replace(/\/+$/, '');
  if (extraOrigins.has(normalized)) return true;
  return ALLOWED_CORS_PATTERNS.some((re) => re.test(normalized));
}

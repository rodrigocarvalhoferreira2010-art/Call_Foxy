export const BLUEPRINT_CONSTRAINTS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  ID_MAX_LEN: 128,
  USERNAME_MIN_LEN: 2,
  USERNAME_MAX_LEN: 32,
  EMAIL_MAX_LEN: 254,
  BIO_MAX_LEN: 240,
  AVATAR_URL_MAX_LEN: 500,
  ROOM_NAME_MIN_LEN: 2,
  ROOM_NAME_MAX_LEN: 60,
  ROOM_DESC_MAX_LEN: 300,
  ROOM_MIN_CAPACITY: 2,
  ROOM_MAX_CAPACITY: 12,
  MESSAGE_MIN_LEN: 1,
  MESSAGE_MAX_LEN: 1000,
  BAN_REASON_MAX_LEN: 200,
  INVITE_CODE_PATTERN: /^[A-Z0-9]{6,16}$/,
  SOUND_TITLE_MIN_LEN: 1,
  SOUND_TITLE_MAX_LEN: 48,
  SOUND_MAX_BYTES: 10 * 1024 * 1024, // 10 MB
  GROUP_NAME_MIN_LEN: 2,
  GROUP_NAME_MAX_LEN: 50,
  GROUP_MAX_MEMBERS: 25,
} as const;

export const ALLOWED_THEMES = ['ember', 'aurora', 'midnight', 'crimson'] as const;
export type RoomTheme = (typeof ALLOWED_THEMES)[number];

export const ALLOWED_STATUSES = ['online', 'away', 'busy', 'in-call'] as const;
export type UserStatus = (typeof ALLOWED_STATUSES)[number];

export const ALLOWED_LANGUAGES = ['pt-BR', 'en', 'fr'] as const;
export type LanguageCode = (typeof ALLOWED_LANGUAGES)[number];

export const ALLOWED_SOUND_CATEGORIES = ['reactions', 'alerts', 'music', 'effects', 'custom'] as const;
export type SoundCategory = (typeof ALLOWED_SOUND_CATEGORIES)[number];

export function isValidId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.length >= 1 &&
    id.length <= BLUEPRINT_CONSTRAINTS.ID_MAX_LEN &&
    BLUEPRINT_CONSTRAINTS.ID_PATTERN.test(id)
  );
}

export function sanitizePlainText(input: string, maxLength: number): string {
  // Strip control characters except newlines/tabs, collapse excessive whitespace, and bound length
  const cleaned = input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  return cleaned.slice(0, maxLength);
}

export function normalizeUsernameKey(username: string): string {
  return username.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isValidLanguageCode(lang: unknown): lang is LanguageCode {
  return typeof lang === 'string' && (ALLOWED_LANGUAGES as readonly string[]).includes(lang);
}

export function validateUsername(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: 'Username must be text.' };
  const cleaned = sanitizePlainText(raw, BLUEPRINT_CONSTRAINTS.USERNAME_MAX_LEN).replace(/\s+/g, ' ');
  if (cleaned.length < BLUEPRINT_CONSTRAINTS.USERNAME_MIN_LEN) {
    return { ok: false, error: `Username must be at least ${BLUEPRINT_CONSTRAINTS.USERNAME_MIN_LEN} characters.` };
  }
  return { ok: true, value: cleaned };
}

export function validateGroupName(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: 'Group name must be text.' };
  const cleaned = sanitizePlainText(raw, BLUEPRINT_CONSTRAINTS.GROUP_NAME_MAX_LEN);
  if (cleaned.length < BLUEPRINT_CONSTRAINTS.GROUP_NAME_MIN_LEN) {
    return { ok: false, error: `Group name must be at least ${BLUEPRINT_CONSTRAINTS.GROUP_NAME_MIN_LEN} characters.` };
  }
  return { ok: true, value: cleaned };
}

export function validateRoomInput(input: {
  name: unknown;
  description?: unknown;
  isPublic: unknown;
  passcode?: unknown;
  maxParticipants: unknown;
  theme: unknown;
  allowScreenShare: unknown;
  allowSoundboard: unknown;
}): {
  ok: true;
  data: {
    name: string;
    description: string;
    isPublic: boolean;
    passcode: string;
    maxParticipants: number;
    theme: RoomTheme;
    allowScreenShare: boolean;
    allowSoundboard: boolean;
  };
} | { ok: false; error: string } {
  if (typeof input.name !== 'string') return { ok: false, error: 'Room name is required.' };
  const name = sanitizePlainText(input.name, BLUEPRINT_CONSTRAINTS.ROOM_NAME_MAX_LEN);
  if (name.length < BLUEPRINT_CONSTRAINTS.ROOM_NAME_MIN_LEN) {
    return { ok: false, error: `Room name must be at least ${BLUEPRINT_CONSTRAINTS.ROOM_NAME_MIN_LEN} characters.` };
  }
  const description =
    typeof input.description === 'string'
      ? sanitizePlainText(input.description, BLUEPRINT_CONSTRAINTS.ROOM_DESC_MAX_LEN)
      : '';
  if (typeof input.isPublic !== 'boolean') return { ok: false, error: 'Visibility must be public or private.' };
  const passcode = typeof input.passcode === 'string' ? input.passcode.trim().slice(0, 64) : '';
  if (passcode.length > 0 && passcode.length < 4) {
    return { ok: false, error: 'Optional access code must be at least 4 characters.' };
  }
  const maxParticipants = Number(input.maxParticipants);
  if (
    !Number.isInteger(maxParticipants) ||
    maxParticipants < BLUEPRINT_CONSTRAINTS.ROOM_MIN_CAPACITY ||
    maxParticipants > BLUEPRINT_CONSTRAINTS.ROOM_MAX_CAPACITY
  ) {
    return {
      ok: false,
      error: `Max participants must be between ${BLUEPRINT_CONSTRAINTS.ROOM_MIN_CAPACITY} and ${BLUEPRINT_CONSTRAINTS.ROOM_MAX_CAPACITY}.`,
    };
  }
  const theme = typeof input.theme === 'string' && (ALLOWED_THEMES as readonly string[]).includes(input.theme)
    ? (input.theme as RoomTheme)
    : 'ember';
  return {
    ok: true,
    data: {
      name,
      description,
      isPublic: input.isPublic,
      passcode,
      maxParticipants,
      theme,
      allowScreenShare: Boolean(input.allowScreenShare),
      allowSoundboard: Boolean(input.allowSoundboard),
    },
  };
}

export function validateChatMessage(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: 'Message must be text.' };
  const cleaned = sanitizePlainText(raw, BLUEPRINT_CONSTRAINTS.MESSAGE_MAX_LEN);
  if (cleaned.length < BLUEPRINT_CONSTRAINTS.MESSAGE_MIN_LEN) {
    return { ok: false, error: 'Message cannot be empty.' };
  }
  return { ok: true, value: cleaned };
}

export function validateAvatarUrl(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: 'Invalid avatar URL.' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: '' };
  if (trimmed.length > BLUEPRINT_CONSTRAINTS.AVATAR_URL_MAX_LEN) {
    return { ok: false, error: 'Avatar URL is too long.' };
  }
  if (trimmed.startsWith('/src/assets/images/') || trimmed.startsWith('/api/uploads/avatars/')) {
    return { ok: true, value: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { ok: true, value: trimmed };
    }
    return { ok: false, error: 'Avatar URL must use http or https.' };
  } catch {
    return { ok: false, error: 'Invalid avatar URL format.' };
  }
}

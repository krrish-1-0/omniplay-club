import type { PlayerProfile } from '@omniplay/shared';

const PROFILE_STORAGE_KEY = 'omniplay_club_profile_v1';
const FAVORITES_STORAGE_KEY = 'omniplay_club_favorites_v1';
const RECENTS_STORAGE_KEY = 'omniplay_club_recents_v1';
const MAX_RECENTS = 12;

export const AVATAR_COLORS = [
  '#6366F1', // Indigo
  '#8B5CF6', // Violet
  '#EC4899', // Pink
  '#F43F5E', // Rose
  '#F59E0B', // Amber
  '#10B981', // Emerald
  '#06B6D4', // Cyan
  '#3B82F6', // Blue
] as const;

const ADJECTIVES = [
  'Swift',
  'Clever',
  'Lucky',
  'Calm',
  'Bold',
  'Sharp',
  'Cosmic',
  'Velvet',
];

const NOUNS = [
  'Fox',
  'Knight',
  'Otter',
  'Falcon',
  'Rook',
  'Panda',
  'Spark',
  'Owl',
];

function createRandomId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function createDefaultProfile(): PlayerProfile {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  const num = Math.floor(10 + Math.random() * 89);
  const avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

  return {
    id: createRandomId(),
    nickname: `${adj}${noun}${num}`,
    avatarColor,
    wins: 0,
    gamesPlayed: 0,
  };
}

export function loadProfile(): PlayerProfile {
  if (typeof window === 'undefined') {
    return createDefaultProfile();
  }

  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
      if (parsed && typeof parsed.id === 'string' && typeof parsed.nickname === 'string') {
        return {
          id: parsed.id,
          nickname: parsed.nickname.trim() || 'Player',
          avatarColor:
            typeof parsed.avatarColor === 'string' && parsed.avatarColor
              ? parsed.avatarColor
              : AVATAR_COLORS[0],
          wins: typeof parsed.wins === 'number' && Number.isFinite(parsed.wins) ? parsed.wins : 0,
          gamesPlayed:
            typeof parsed.gamesPlayed === 'number' && Number.isFinite(parsed.gamesPlayed)
              ? parsed.gamesPlayed
              : 0,
        };
      }
    }
  } catch {
    // Fall through to fresh profile
  }

  const fresh = createDefaultProfile();
  saveProfile(fresh);
  return fresh;
}

export function saveProfile(profile: PlayerProfile): PlayerProfile {
  const sanitized: PlayerProfile = {
    id: profile.id || createRandomId(),
    nickname: profile.nickname.trim().slice(0, 20) || 'Player',
    avatarColor: profile.avatarColor || AVATAR_COLORS[0],
    wins: Math.max(0, Math.floor(profile.wins || 0)),
    gamesPlayed: Math.max(0, Math.floor(profile.gamesPlayed || 0)),
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore storage errors
    }
  }
  return sanitized;
}

export function loadFavorites(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function toggleFavorite(gameId: string): string[] {
  const current = loadFavorites();
  const exists = current.includes(gameId);
  const next = exists ? current.filter((id) => id !== gameId) : [gameId, ...current];

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function loadRecents(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function recordRecent(gameId: string): string[] {
  const current = loadRecents();
  const next = [gameId, ...current.filter((id) => id !== gameId)].slice(0, MAX_RECENTS);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

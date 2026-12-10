import type { Room } from 'colyseus.js';
import type { GameDefinition } from '@omniplay/shared';

export interface GameViewProps {
  room: Room;
  state: Record<string, unknown>;
  sessionId: string;
  game: GameDefinition;
}

export interface RoomPlayerRecord {
  sessionId: string;
  nickname: string;
  color: string;
  ready: boolean;
  score: number;
  isBot: boolean;
  seat: number;
}

/**
 * Normalizes a Colyseus MapSchema or plain JSON map into a sorted array of players.
 */
export function extractPlayers(raw: unknown): RoomPlayerRecord[] {
  if (!raw || typeof raw !== 'object') return [];
  const list: RoomPlayerRecord[] = [];

  const pushEntry = (val: unknown, fallbackKey?: string) => {
    if (!val || typeof val !== 'object') return;
    const rec = val as Record<string, unknown>;
    list.push({
      sessionId: typeof rec.sessionId === 'string' ? rec.sessionId : (fallbackKey ?? ''),
      nickname: typeof rec.nickname === 'string' ? rec.nickname : 'Player',
      color: typeof rec.color === 'string' ? rec.color : '#38BDF8',
      ready: Boolean(rec.ready),
      score: typeof rec.score === 'number' ? rec.score : 0,
      isBot: Boolean(rec.isBot),
      seat: typeof rec.seat === 'number' ? rec.seat : 0,
    });
  };

  if (typeof (raw as { forEach?: unknown }).forEach === 'function') {
    (raw as { forEach: (cb: (val: unknown, key: string) => void) => void }).forEach(
      (val, key) => pushEntry(val, key),
    );
  } else {
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      pushEntry(val, key);
    }
  }

  return list.sort((a, b) => a.seat - b.seat);
}

/**
 * Normalizes a Colyseus ArraySchema or plain JS array into a string array.
 */
export function extractStringArray(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item));
  }
  if (typeof raw === 'object' && typeof (raw as { forEach?: unknown }).forEach === 'function') {
    const out: string[] = [];
    (raw as { forEach: (cb: (val: unknown) => void) => void }).forEach((val) => {
      out.push(String(val));
    });
    return out;
  }
  return [];
}

/**
 * Safely parses JSON strings stored in Colyseus state fields.
 */
export function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

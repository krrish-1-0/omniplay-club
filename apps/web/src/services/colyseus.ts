import { Client, type Room } from 'colyseus.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export interface JoinPrivateRoomOptions {
  roomCode: string;
  gameId: string;
  variant: string;
  nickname: string;
  color: string;
}

export interface InviteParams {
  gameId: string | null;
  roomCode: string | null;
}

/**
 * Generates a clean 4-character uppercase room code (e.g., "K7M2")
 * excluding visually ambiguous characters (0, O, 1, I, L).
 */
export function generateRoomCode(length = 4): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

/**
 * Parses ?game=<gameId>&room=<roomCode> invite parameters from window.location.search.
 */
export function parseInviteParams(search?: string): InviteParams {
  const query =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';

  const params = new URLSearchParams(query);
  const rawGameId = params.get('game') ?? params.get('gameId');
  const rawRoomCode = params.get('room') ?? params.get('code') ?? params.get('roomCode');

  const gameId = rawGameId ? rawGameId.trim() : null;
  const roomCode = rawRoomCode
    ? rawRoomCode
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 6)
    : null;

  return {
    gameId: gameId || null,
    roomCode: roomCode || null,
  };
}

/**
 * Builds a shareable invite link that lands friends straight into the same private room.
 */
export function buildRoomInviteUrl(gameId: string, roomCode: string): string {
  const cleanCode = roomCode.trim().toUpperCase();
  if (typeof window === 'undefined') {
    return `?game=${encodeURIComponent(gameId)}&room=${encodeURIComponent(cleanCode)}`;
  }

  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('game', gameId);
  url.searchParams.set('room', cleanCode);
  return url.toString();
}

/**
 * Resolves the Colyseus WebSocket endpoint from VITE_COLYSEUS_URL or current host.
 */
export function getColyseusEndpoint(): string {
  const envUrl = import.meta.env.VITE_COLYSEUS_URL?.trim();
  if (envUrl) {
    if (envUrl.startsWith('/')) {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${protocol}//${window.location.host}${envUrl}`;
    }
    return envUrl;
  }

  if (typeof window === 'undefined') {
    return 'ws://localhost:2567';
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const hostname = window.location.hostname || 'localhost';
  return `${protocol}//${hostname}:2567`;
}

class OmniPlayClubClient {
  private client: Client | null = null;

  private getClient(): Client {
    if (!this.client) {
      this.client = new Client(getColyseusEndpoint());
    }
    return this.client;
  }

  /**
   * Joins or creates a private room matched by roomCode + gameId via Colyseus filterBy.
   */
  async joinPrivateRoom(engine: string, opts: JoinPrivateRoomOptions): Promise<Room> {
    const normalizedOpts: JoinPrivateRoomOptions = {
      ...opts,
      roomCode: opts.roomCode.trim().toUpperCase(),
      nickname: opts.nickname.trim() || 'Player',
    };
    return this.getClient().joinOrCreate(engine, normalizedOpts);
  }

  /**
   * Attempts to reconnect to a room using a Colyseus reconnection token.
   */
  async reconnect(reconnectionToken: string): Promise<Room> {
    return this.getClient().reconnect(reconnectionToken);
  }
}

export const clubClient = new OmniPlayClubClient();

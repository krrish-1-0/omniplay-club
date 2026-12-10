import React, { Component, Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Room } from 'colyseus.js';
import { AlertTriangle, ArrowLeft, Loader2 } from 'lucide-react';
import { getGameById, GAMES_CATALOG, type EngineType, type GameDefinition, type PlayerProfile } from '@omniplay/shared';
import { LobbyView } from './components/LobbyView';
import { RoomFrame, type ChatMessageItem, type RoomPlayerInfo } from './components/RoomFrame';
import { GuidedTourModal } from './components/GuidedTourModal';
import { TouchGesturePad } from './components/TouchGesturePad';
import { useDeviceMode } from './hooks/useDeviceMode';
import { clubClient, generateRoomCode, parseInviteParams } from './services/colyseus';
import { loadProfile, recordRecent, saveProfile } from './services/profile';
import { sfx } from './services/audio';

const TOUR_SEEN_KEY = 'omniplay_tour_seen_v1';

const ChessView = lazy(() => import('./views/ChessView'));
const LudoView = lazy(() => import('./views/LudoView'));
const CityTycoonView = lazy(() => import('./views/CityTycoonView'));
const StrategyGridView = lazy(() => import('./views/StrategyGridView'));
const CardTableView = lazy(() => import('./views/CardTableView'));
const BattleshipView = lazy(() => import('./views/BattleshipView'));
const TabletopClassicView = lazy(() => import('./views/TabletopClassicView'));
const WordTriviaView = lazy(() => import('./views/WordTriviaView'));
const PuzzleRaceView = lazy(() => import('./views/PuzzleRaceView'));
const Arcade2DView = lazy(() => import('./views/Arcade2DView'));

const ENGINE_VIEWS: Record<EngineType, React.LazyExoticComponent<React.ComponentType<{
  room: Room;
  state: Record<string, unknown>;
  sessionId: string;
  game: GameDefinition;
}>>> = {
  chess: ChessView,
  ludo: LudoView,
  city_tycoon: CityTycoonView,
  strategy_grid: StrategyGridView,
  card_table: CardTableView,
  battleship: BattleshipView,
  tabletop_classic: TabletopClassicView,
  word_trivia: WordTriviaView,
  puzzle_race: PuzzleRaceView,
  arcade_2d: Arcade2DView,
};

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class RoomErrorBoundary extends Component<
  { gameName: string; onLeave: () => void; children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected view error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-slate-900 border border-rose-500/40 rounded-2xl p-6 text-center space-y-4">
            <AlertTriangle className="w-10 h-10 text-rose-400 mx-auto" />
            <h2 className="text-lg font-bold text-white">{this.props.gameName} encountered an issue</h2>
            <p className="text-xs text-slate-400">{this.state.message}</p>
            <button
              type="button"
              onClick={this.props.onLeave}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-semibold text-sm"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Lobby
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function extractPlayers(rawPlayers: unknown): RoomPlayerInfo[] {
  const list: RoomPlayerInfo[] = [];
  if (!rawPlayers) return list;

  const pushEntry = (p: Record<string, unknown>, fallbackId: string) => {
    list.push({
      sessionId: String(p.sessionId || fallbackId),
      name: String(p.nickname || p.name || 'Player'),
      color: String(p.color || '#6366f1'),
      score: Number(p.score ?? 0),
      isBot: Boolean(p.isBot),
      seat: Number(p.seat ?? 0),
      ready: p.ready === undefined ? true : Boolean(p.ready),
    });
  };

  if (typeof (rawPlayers as Map<string, Record<string, unknown>>).forEach === 'function') {
    (rawPlayers as Map<string, Record<string, unknown>>).forEach((p, key) => pushEntry(p, key));
  } else if (typeof rawPlayers === 'object') {
    Object.entries(rawPlayers as Record<string, Record<string, unknown>>).forEach(([k, p]) =>
      pushEntry(p, k)
    );
  }
  return list.sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0));
}

function extractChat(rawChat: unknown): ChatMessageItem[] {
  const items: ChatMessageItem[] = [];
  if (!rawChat) return items;
  if (Symbol.iterator in Object(rawChat)) {
    for (const c of rawChat as Iterable<Record<string, unknown>>) {
      items.push({
        id: String(c.id || Math.random()),
        sender: String(c.sender || 'Player'),
        text: String(c.text || ''),
        timestamp: Number(c.timestamp || Date.now()),
      });
    }
  }
  return items;
}

export default function App() {
  const { deviceMode } = useDeviceMode();
  const [profile, setProfile] = useState<PlayerProfile>(() => loadProfile());
  const [activeGame, setActiveGame] = useState<GameDefinition | null>(null);
  const [roomCode, setRoomCode] = useState<string>('');
  const [room, setRoom] = useState<Room | null>(null);
  const [roomState, setRoomState] = useState<Record<string, unknown>>({});
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [tourOpen, setTourOpen] = useState<boolean>(() => {
    try {
      const { gameId } = parseInviteParams();
      if (gameId) return false;
      return localStorage.getItem(TOUR_SEEN_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const roomRef = useRef<Room | null>(null);
  const autoJoinedRef = useRef(false);

  const handleCloseTour = useCallback(() => {
    setTourOpen(false);
    try {
      localStorage.setItem(TOUR_SEEN_KEY, '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleUpdateProfile = useCallback((next: PlayerProfile) => {
    setProfile(saveProfile(next));
  }, []);

  const leaveCurrentRoom = useCallback(async () => {
    if (roomRef.current) {
      try {
        await roomRef.current.leave(true);
      } catch {
        // ignore leave error
      }
      roomRef.current = null;
    }
    setRoom(null);
    setRoomState({});
    setActiveGame(null);
    setRoomCode('');
    if (typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const connectToGameRoom = useCallback(
    async (game: GameDefinition, code: string) => {
      const normalizedCode = code.trim().toUpperCase() || generateRoomCode();
      setIsConnecting(true);
      setConnectionError(null);

      if (roomRef.current) {
        try {
          await roomRef.current.leave(true);
        } catch {
          // ignore
        }
        roomRef.current = null;
      }

      try {
        const joined = await clubClient.joinPrivateRoom(game.engine, {
          roomCode: normalizedCode,
          gameId: game.id,
          variant: game.variant,
          nickname: profile.nickname,
          color: profile.avatarColor,
        });

        roomRef.current = joined;
        setRoom(joined);
        setActiveGame(game);
        setRoomCode(normalizedCode);
        recordRecent(game.id);
        setProfile((prev) => saveProfile({ ...prev, gamesPlayed: prev.gamesPlayed + 1 }));

        if (typeof window !== 'undefined') {
          const nextUrl = `${window.location.pathname}?game=${encodeURIComponent(game.id)}&room=${encodeURIComponent(normalizedCode)}`;
          window.history.replaceState({}, '', nextUrl);
        }

        const syncState = () => {
          if (joined.state) {
            setRoomState({ ...(joined.state as unknown as Record<string, unknown>) });
          }
        };

        joined.onStateChange(syncState);
        joined.onMessage('switch_game', (msg: { gameId?: string }) => {
          if (!msg?.gameId) return;
          const nextGame = getGameById(msg.gameId);
          if (nextGame) {
            sfx.playNotify();
            connectToGameRoom(nextGame, normalizedCode);
          }
        });
        syncState();
        sfx.playNotify();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to connect to game server (port 2567)';
        setConnectionError(msg);
      } finally {
        setIsConnecting(false);
      }
    },
    [profile.avatarColor, profile.nickname]
  );

  // Auto-join from ?game=...&room=... invite link on load
  useEffect(() => {
    if (autoJoinedRef.current) return;
    autoJoinedRef.current = true;
    const { gameId, roomCode: urlCode } = parseInviteParams();
    if (gameId && urlCode) {
      const g = getGameById(gameId);
      if (g) {
        connectToGameRoom(g, urlCode);
      }
    }
  }, [connectToGameRoom]);

  const handleCreateRoom = useCallback(
    (game: GameDefinition) => {
      sfx.playClick();
      connectToGameRoom(game, generateRoomCode());
    },
    [connectToGameRoom]
  );

  const handleJoinRoomCode = useCallback(
    (code: string, explicitGameId?: string) => {
      const cleaned = code.trim().toUpperCase();
      if (!cleaned) return;
      const target = (explicitGameId ? getGameById(explicitGameId) : null) || GAMES_CATALOG[0];
      if (target) {
        sfx.playClick();
        connectToGameRoom(target, cleaned);
      }
    },
    [connectToGameRoom]
  );

  if (!activeGame) {
    return (
      <>
        <LobbyView
          profile={profile}
          onUpdateProfile={handleUpdateProfile}
          onCreateRoom={handleCreateRoom}
          onJoinRoomCode={handleJoinRoomCode}
          isConnecting={isConnecting}
          connectionError={connectionError}
          onClearError={() => setConnectionError(null)}
          deviceMode={deviceMode}
          onOpenTour={() => setTourOpen(true)}
        />
        <GuidedTourModal isOpen={tourOpen} onClose={handleCloseTour} deviceMode={deviceMode} />
      </>
    );
  }

  const players = extractPlayers(roomState.players);
  const chatMessages = extractChat(roomState.chat);
  const statusText = String(roomState.status || '');
  const turnSeatVal = typeof roomState.turnSeat === 'number' ? roomState.turnSeat : -1;
  const turnSessionId = players.find((p) => p.seat === turnSeatVal)?.sessionId;
  const ActiveView = ENGINE_VIEWS[activeGame.engine];

  return (
    <>
      <RoomFrame
        game={activeGame}
        roomCode={roomCode}
        room={room}
        players={players}
        currentSessionId={room?.sessionId}
        turnSessionId={turnSessionId}
        statusText={statusText}
        chatMessages={chatMessages}
        onSendChat={(text) => room?.send('chat', { text })}
        onLeaveRoom={leaveCurrentRoom}
        onAddBot={() => {
          sfx.playClick();
          room?.send('add_bot');
        }}
        onRematch={() => {
          sfx.playClick();
          room?.send('rematch');
        }}
        onSwitchGame={(nextGameId) => {
          sfx.playClick();
          room?.send('switch_game', { gameId: nextGameId });
        }}
        deviceMode={deviceMode}
        onOpenTour={() => setTourOpen(true)}
      >
        {room ? (
          <RoomErrorBoundary gameName={activeGame.name} onLeave={leaveCurrentRoom}>
            <Suspense
              fallback={
                <div className="flex-1 flex items-center justify-center gap-2 text-sm text-slate-300">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                  Loading {activeGame.name}...
                </div>
              }
            >
              <ActiveView
                room={room}
                state={roomState}
                sessionId={room.sessionId}
                game={activeGame}
              />
            </Suspense>
            <TouchGesturePad
              room={room}
              engineType={activeGame.engine}
              deviceMode={deviceMode}
            />
          </RoomErrorBoundary>
        ) : (
          <div className="flex-1 flex items-center justify-center gap-2 text-sm text-slate-300">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
            Connecting to private room {roomCode}...
          </div>
        )}
      </RoomFrame>
      <GuidedTourModal isOpen={tourOpen} onClose={handleCloseTour} deviceMode={deviceMode} />
    </>
  );
}

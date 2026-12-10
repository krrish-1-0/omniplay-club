import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Room } from 'colyseus.js';
import type { GameDefinition } from '@omniplay/shared';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Clock,
  Flag,
  Play,
  RotateCcw,
  Trophy,
  Zap,
} from 'lucide-react';
import * as sfx from '../services/audio';

interface PlayerEntry {
  sessionId: string;
  nickname: string;
  color: string;
  score: number;
  isBot: boolean;
  seat: number;
}

interface PlayerProgress {
  pct: number;
  moves: number;
  score: number;
  solved: boolean;
  errors?: number;
}

interface ViewProps {
  room: Room;
  state: Record<string, unknown>;
  sessionId: string;
  game: GameDefinition;
}

function extractPlayers(raw: unknown): PlayerEntry[] {
  const list: PlayerEntry[] = [];
  if (!raw || typeof raw !== 'object') return list;
  const maybeMap = raw as { forEach?: (cb: (val: unknown, key: string) => void) => void };
  if (typeof maybeMap.forEach === 'function') {
    maybeMap.forEach((val, key) => {
      if (val && typeof val === 'object') {
        const p = val as Record<string, unknown>;
        list.push({
          sessionId: String(p.sessionId ?? key),
          nickname: String(p.nickname ?? 'Player'),
          color: String(p.color ?? '#6366f1'),
          score: Number(p.score ?? 0),
          isBot: Boolean(p.isBot),
          seat: Number(p.seat ?? 0),
        });
      }
    });
  } else {
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      if (val && typeof val === 'object') {
        const p = val as Record<string, unknown>;
        list.push({
          sessionId: String(p.sessionId ?? key),
          nickname: String(p.nickname ?? 'Player'),
          color: String(p.color ?? '#6366f1'),
          score: Number(p.score ?? 0),
          isBot: Boolean(p.isBot),
          seat: Number(p.seat ?? 0),
        });
      }
    }
  }
  return list.sort((a, b) => a.seat - b.seat);
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const TILE_2048_STYLES: Record<number, string> = {
  0: 'bg-zinc-900/90 text-transparent border-white/[0.04]',
  2: 'bg-zinc-200 text-zinc-900 border-zinc-300',
  4: 'bg-amber-100 text-zinc-900 border-amber-200',
  8: 'bg-orange-400 text-white border-orange-300',
  16: 'bg-orange-500 text-white border-orange-400',
  32: 'bg-rose-500 text-white border-rose-400',
  64: 'bg-red-600 text-white border-red-400',
  128: 'bg-amber-400 text-zinc-950 border-amber-200 shadow-[0_0_14px_rgba(251,191,36,0.4)]',
  256: 'bg-amber-500 text-zinc-950 border-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.5)]',
  512: 'bg-emerald-500 text-white border-emerald-300 shadow-[0_0_18px_rgba(16,185,129,0.5)]',
  1024: 'bg-sky-500 text-white border-sky-300 shadow-[0_0_20px_rgba(14,165,233,0.6)]',
  2048: 'bg-violet-500 text-white border-violet-300 shadow-[0_0_24px_rgba(139,92,246,0.75)]',
};

const FLOOD_COLORS = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#a855f7', '#ec4899'];
const SIMON_PADS = [
  { id: 0, label: 'Red', idle: 'bg-rose-600/75 border-rose-400/50', lit: 'bg-rose-400 border-white shadow-[0_0_32px_rgba(244,63,94,0.9)] scale-[1.03]' },
  { id: 1, label: 'Blue', idle: 'bg-sky-600/75 border-sky-400/50', lit: 'bg-sky-400 border-white shadow-[0_0_32px_rgba(56,189,248,0.9)] scale-[1.03]' },
  { id: 2, label: 'Green', idle: 'bg-emerald-600/75 border-emerald-400/50', lit: 'bg-emerald-400 border-white shadow-[0_0_32px_rgba(52,211,153,0.9)] scale-[1.03]' },
  { id: 3, label: 'Yellow', idle: 'bg-amber-500/75 border-amber-300/50', lit: 'bg-amber-300 border-white shadow-[0_0_32px_rgba(251,191,36,0.9)] scale-[1.03]' },
];

const MEMORY_SYMBOLS = ['★', '♦', '♣', '♠', '▲', '●', '◆', '✦'];
const DISK_COLORS = ['#38bdf8', '#a855f7', '#f59e0b', '#f43f5e', '#10b981'];

export default function PuzzleRaceView({ room, state, sessionId, game }: ViewProps) {
  const variant = String(state.variant ?? game.variant ?? 'battle_2048');
  const status = String(state.status ?? 'waiting');
  const timerSec = Number(state.timerSec ?? 0);
  const seed = Number(state.seed ?? 1);
  const winner = String(state.winner ?? '');

  const players = useMemo(() => extractPlayers(state.players), [state.players]);
  const boardsMap = useMemo(
    () => parseJson<Record<string, Record<string, unknown>>>(state.boardsJson, {}),
    [state.boardsJson]
  );
  const progressMap = useMemo(
    () => parseJson<Record<string, PlayerProgress>>(state.progressJson, {}),
    [state.progressJson]
  );

  const myBoard = boardsMap[sessionId] ?? null;
  const myProg = progressMap[sessionId] ?? { pct: 0, moves: 0, score: 0, solved: false };
  const isPlaying = status === 'playing' && !myProg.solved;

  // Sudoku selected cell
  const [sudokuCell, setSudokuCell] = useState<[number, number] | null>(null);
  // Hanoi selected source peg
  const [hanoiFrom, setHanoiFrom] = useState<number | null>(null);
  // Simon playback animation
  const [simonLit, setSimonLit] = useState<number | null>(null);
  const [simonPlayingBack, setSimonPlayingBack] = useState<boolean>(false);
  const lastSimonLevelRef = useRef<number>(0);
  // Mastermind puzzle draft
  const [mmDraft, setMmDraft] = useState<number[]>([]);
  // Minesweeper flag toggle
  const [mineFlagMode, setMineFlagMode] = useState<boolean>(false);

  // Touch swipe tracking for 2048 & 15-puzzle
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const prevStatusRef = useRef<string>(status);

  useEffect(() => {
    if (status === 'finished' && prevStatusRef.current !== 'finished') {
      sfx.playWin();
    }
    prevStatusRef.current = status;
  }, [status]);

  const sendMove = useCallback(
    (payload: Record<string, unknown>) => {
      if (!isPlaying) return;
      room.send('action', payload);
    },
    [isPlaying, room]
  );

  // Keyboard controls for 2048, 15-puzzle, and Sudoku
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isPlaying) return;
      if (variant === 'battle_2048' || variant === 'fifteen_puzzle') {
        const keyMap: Record<string, 'up' | 'down' | 'left' | 'right'> = {
          ArrowUp: 'up',
          KeyW: 'up',
          ArrowDown: 'down',
          KeyS: 'down',
          ArrowLeft: 'left',
          KeyA: 'left',
          ArrowRight: 'right',
          KeyD: 'right',
        };
        const dir = keyMap[e.code];
        if (dir) {
          e.preventDefault();
          sfx.playMove();
          sendMove({ dir });
        }
      } else if (variant === 'sudoku_duel' && sudokuCell) {
        const [r, c] = sudokuCell;
        if (e.key >= '1' && e.key <= '9') {
          e.preventDefault();
          sfx.playClick();
          sendMove({ row: r, col: c, value: Number(e.key) });
        } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
          e.preventDefault();
          sfx.playClick();
          sendMove({ row: r, col: c, value: 0 });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPlaying, variant, sudokuCell, sendMove]);

  // Simon sequence playback helper
  const playSimonSequence = useCallback((seq: number[]) => {
    if (seq.length === 0) return;
    setSimonPlayingBack(true);
    seq.forEach((pad, idx) => {
      setTimeout(() => {
        setSimonLit(pad);
        sfx.playClick();
      }, idx * 520 + 180);
      setTimeout(() => {
        setSimonLit(null);
        if (idx === seq.length - 1) setSimonPlayingBack(false);
      }, idx * 520 + 440);
    });
  }, []);

  useEffect(() => {
    if (variant !== 'simon_sequence' || !myBoard) return;
    const level = Number(myBoard.level ?? 3);
    const seq = (myBoard.sequence as number[] | undefined) ?? [];
    if (level !== lastSimonLevelRef.current && seq.length > 0) {
      lastSimonLevelRef.current = level;
      playSimonSequence(seq);
    }
  }, [variant, myBoard, playSimonSequence]);

  const sortedRacers = useMemo(() => {
    return [...players].sort((a, b) => {
      const pa = progressMap[a.sessionId]?.pct ?? 0;
      const pb = progressMap[b.sessionId]?.pct ?? 0;
      if (pb !== pa) return pb - pa;
      return (progressMap[b.sessionId]?.score ?? b.score) - (progressMap[a.sessionId]?.score ?? a.score);
    });
  }, [players, progressMap]);

  const renderProgressSidebar = () => (
    <div className="w-full lg:w-72 shrink-0 rounded-2xl border border-white/10 bg-[#111115]/95 p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
          <Zap className="h-3.5 w-3.5 text-amber-400" />
          Live Race
        </div>
        <div className="flex items-center gap-1.5 font-mono text-sm font-black text-sky-300 tabular-nums">
          <Clock className="h-3.5 w-3.5" />
          {Math.floor(timerSec / 60)}:{String(timerSec % 60).padStart(2, '0')}
        </div>
      </div>

      <div className="text-[11px] text-zinc-500">
        Shared Seed <span className="font-mono text-zinc-300">#{seed}</span> • Your Moves:{' '}
        <span className="font-mono text-zinc-200">{myProg.moves}</span>
      </div>

      <div className="space-y-3">
        {sortedRacers.map((p, idx) => {
          const prog = progressMap[p.sessionId] ?? { pct: 0, moves: 0, score: p.score, solved: false };
          const isMe = p.sessionId === sessionId;
          return (
            <div
              key={p.sessionId}
              className={`rounded-xl border p-3 transition-all ${
                isMe ? 'border-indigo-400/40 bg-indigo-500/10' : 'border-white/[0.06] bg-zinc-900/70'
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-mono text-zinc-500">#{idx + 1}</span>
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: p.color }} />
                  <span className="truncate font-semibold text-white">
                    {p.nickname}
                    {isMe ? ' (You)' : ''}
                  </span>
                </div>
                <span className="font-mono font-bold text-indigo-300 tabular-nums">{prog.pct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${Math.min(100, prog.pct)}%`, backgroundColor: p.color }}
                />
              </div>
              <div className="mt-1.5 flex justify-between text-[10px] text-zinc-400 tabular-nums">
                <span>Score: {prog.score}</span>
                <span>{prog.moves} moves</span>
              </div>
            </div>
          );
        })}
      </div>

      {status === 'finished' && (
        <div className="rounded-xl border border-amber-400/40 bg-amber-500/15 p-3 text-center space-y-2.5">
          <div className="flex items-center justify-center gap-1.5 text-sm font-bold text-amber-300">
            <Trophy className="h-4 w-4" />
            {winner ? `${winner} Wins!` : 'Race Finished'}
          </div>
          <button
            type="button"
            onClick={() => {
              sfx.playClick();
              room.send('rematch');
            }}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-400 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            New Seed Rematch
          </button>
        </div>
      )}
    </div>
  );

  const renderPuzzleBoard = () => {
    if (!myBoard) {
      return (
        <div className="flex h-64 items-center justify-center text-sm text-zinc-400">
          Syncing puzzle seed...
        </div>
      );
    }

    // ==================== 1. 2048 BATTLE ====================
    if (variant === 'battle_2048') {
      const grid = (myBoard.grid as number[][] | undefined) ?? [];
      return (
        <div className="flex flex-col items-center gap-4">
          <div
            onTouchStart={(e) => {
              const t = e.touches[0];
              touchStartRef.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchEnd={(e) => {
              if (!touchStartRef.current) return;
              const t = e.changedTouches[0];
              const dx = t.clientX - touchStartRef.current.x;
              const dy = t.clientY - touchStartRef.current.y;
              touchStartRef.current = null;
              if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
              const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
              sfx.playMove();
              sendMove({ dir });
            }}
            className="grid w-full max-w-[360px] grid-cols-4 gap-2.5 rounded-2xl border border-white/10 bg-zinc-950 p-3 shadow-2xl touch-none"
          >
            {grid.flatMap((row, r) =>
              row.map((val, c) => (
                <div
                  key={`${r}-${c}`}
                  className={`aspect-square flex items-center justify-center rounded-xl border text-2xl font-black transition-all ${
                    TILE_2048_STYLES[val] ?? 'bg-fuchsia-600 text-white border-fuchsia-300'
                  }`}
                >
                  {val > 0 ? val : ''}
                </div>
              ))
            )}
          </div>

          <div className="flex items-center gap-2">
            {(['left', 'up', 'down', 'right'] as const).map((dir) => {
              const Icon =
                dir === 'up' ? ArrowUp : dir === 'down' ? ArrowDown : dir === 'left' ? ArrowLeft : ArrowRight;
              return (
                <button
                  key={dir}
                  type="button"
                  disabled={!isPlaying}
                  onClick={() => {
                    sfx.playMove();
                    sendMove({ dir });
                  }}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-zinc-900 text-zinc-200 hover:border-indigo-400 hover:bg-indigo-500/20 disabled:opacity-40"
                >
                  <Icon className="h-5 w-5" />
                </button>
              );
            })}
          </div>
          <span className="text-xs text-zinc-500">Use Arrow keys, WASD, or swipe to merge tiles toward 2048</span>
        </div>
      );
    }

    // ==================== 2. SUDOKU DUEL ====================
    if (variant === 'sudoku_duel') {
      const grid = (myBoard.grid as number[][] | undefined) ?? [];
      const given = (myBoard.given as boolean[][] | undefined) ?? [];
      return (
        <div className="flex flex-col items-center gap-4">
          <div className="grid grid-cols-9 rounded-xl border-2 border-zinc-400/50 bg-zinc-950 overflow-hidden shadow-2xl">
            {grid.map((row, r) =>
              row.map((val, c) => {
                const isGiven = Boolean(given[r]?.[c]);
                const isSel = sudokuCell?.[0] === r && sudokuCell?.[1] === c;
                const borderR = c === 2 || c === 5 ? 'border-r-2 border-r-zinc-400/60' : 'border-r border-r-white/10';
                const borderB = r === 2 || r === 5 ? 'border-b-2 border-b-zinc-400/60' : 'border-b border-b-white/10';
                return (
                  <button
                    key={`${r}-${c}`}
                    type="button"
                    onClick={() => {
                      if (!isGiven) {
                        sfx.playClick();
                        setSudokuCell([r, c]);
                      }
                    }}
                    className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center text-sm sm:text-base font-bold transition-colors ${borderR} ${borderB} ${
                      isSel
                        ? 'bg-indigo-500/40 text-white'
                        : isGiven
                          ? 'bg-zinc-900/90 text-zinc-300 cursor-default'
                          : 'bg-zinc-950 text-sky-300 hover:bg-zinc-800/80 cursor-pointer'
                    }`}
                  >
                    {val > 0 ? val : ''}
                  </button>
                );
              })
            )}
          </div>

          <div className="flex flex-wrap justify-center gap-1.5">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((num) => (
              <button
                key={num}
                type="button"
                disabled={!isPlaying || !sudokuCell}
                onClick={() => {
                  if (!sudokuCell) return;
                  sfx.playClick();
                  sendMove({ row: sudokuCell[0], col: sudokuCell[1], value: num });
                }}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-zinc-900 text-sm font-bold text-white hover:border-indigo-400 hover:bg-indigo-500/20 disabled:opacity-40"
              >
                {num === 0 ? '✕' : num}
              </button>
            ))}
          </div>
        </div>
      );
    }

    // ==================== 3. 15-PUZZLE ====================
    if (variant === 'fifteen_puzzle') {
      const tiles = (myBoard.tiles as number[] | undefined) ?? [];
      return (
        <div className="flex flex-col items-center gap-3">
          <div className="grid w-full max-w-[340px] grid-cols-4 gap-2 rounded-2xl border border-white/10 bg-zinc-950 p-3 shadow-2xl">
            {tiles.map((t, idx) => {
              const inPlace = t !== 0 && t === idx + 1;
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={!isPlaying || t === 0}
                  onClick={() => {
                    sfx.playMove();
                    sendMove({ index: idx });
                  }}
                  className={`aspect-square flex items-center justify-center rounded-xl border text-2xl font-black transition-all ${
                    t === 0
                      ? 'border-transparent bg-zinc-900/40'
                      : inPlace
                        ? 'border-emerald-400/50 bg-emerald-500/25 text-emerald-200 hover:scale-[1.03]'
                        : 'border-white/15 bg-zinc-800 text-white hover:border-indigo-400 hover:bg-indigo-500/25'
                  }`}
                >
                  {t > 0 ? t : ''}
                </button>
              );
            })}
          </div>
          <span className="text-xs text-zinc-500">Click adjacent tiles or use Arrow/WASD keys to order 1–15</span>
        </div>
      );
    }

    // ==================== 4. LIGHTS OUT ====================
    if (variant === 'lights_out') {
      const grid = (myBoard.grid as boolean[][] | undefined) ?? [];
      return (
        <div className="flex flex-col items-center gap-3">
          <div className="grid w-full max-w-[340px] grid-cols-5 gap-2 rounded-2xl border border-white/10 bg-zinc-950 p-3 shadow-2xl">
            {grid.map((row, r) =>
              row.map((isOn, c) => (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  disabled={!isPlaying}
                  onClick={() => {
                    sfx.playClick();
                    sendMove({ row: r, col: c });
                  }}
                  className={`aspect-square rounded-xl border-2 transition-all ${
                    isOn
                      ? 'border-amber-200 bg-amber-400 shadow-[0_0_20px_rgba(251,191,36,0.75)]'
                      : 'border-white/10 bg-zinc-900 hover:border-white/25'
                  }`}
                />
              ))
            )}
          </div>
          <span className="text-xs text-zinc-400">Toggle all 25 lights OFF to win!</span>
        </div>
      );
    }

    // ==================== 5. SIMON SEQUENCE ====================
    if (variant === 'simon_sequence') {
      const level = Number(myBoard.level ?? 3);
      const step = Number(myBoard.step ?? 0);
      const seq = (myBoard.sequence as number[] | undefined) ?? [];
      return (
        <div className="flex flex-col items-center gap-4">
          <div className="flex items-center gap-3 text-xs text-zinc-300">
            <span className="rounded-lg bg-zinc-900 border border-white/10 px-3 py-1 font-bold">
              Level {level} / 12
            </span>
            <span className="rounded-lg bg-zinc-900 border border-white/10 px-3 py-1">
              Step {step} / {level}
            </span>
            <button
              type="button"
              disabled={simonPlayingBack}
              onClick={() => playSimonSequence(seq)}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/20 border border-indigo-400/40 px-3 py-1 font-semibold text-indigo-300 hover:bg-indigo-500/30 disabled:opacity-40"
            >
              <Play className="h-3 w-3" />
              Replay
            </button>
          </div>

          <div className="grid w-full max-w-[320px] grid-cols-2 gap-3">
            {SIMON_PADS.map((pad) => {
              const lit = simonLit === pad.id;
              return (
                <button
                  key={pad.id}
                  type="button"
                  disabled={!isPlaying || simonPlayingBack}
                  onClick={() => {
                    setSimonLit(pad.id);
                    setTimeout(() => setSimonLit(null), 180);
                    sfx.playMove();
                    sendMove({ color: pad.id });
                  }}
                  className={`aspect-square rounded-3xl border-2 text-sm font-black text-white transition-all ${
                    lit ? pad.lit : `${pad.idle} hover:brightness-110`
                  }`}
                >
                  {pad.label}
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    // ==================== 6. COLOR FLOOD ====================
    if (variant === 'color_flood') {
      const grid = (myBoard.grid as number[][] | undefined) ?? [];
      const activeColor = grid[0]?.[0] ?? 0;
      return (
        <div className="flex flex-col items-center gap-4">
          <div className="grid w-full max-w-[340px] grid-cols-10 gap-0.5 rounded-2xl border border-white/15 bg-zinc-950 p-2 shadow-2xl">
            {grid.map((row, r) =>
              row.map((colIdx, c) => (
                <div
                  key={`${r}-${c}`}
                  className="aspect-square rounded-[3px] transition-colors duration-200"
                  style={{ backgroundColor: FLOOD_COLORS[colIdx % FLOOD_COLORS.length] }}
                />
              ))
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {FLOOD_COLORS.map((hex, idx) => (
              <button
                key={hex}
                type="button"
                disabled={!isPlaying || idx === activeColor}
                onClick={() => {
                  sfx.playMove();
                  sendMove({ color: idx });
                }}
                className={`h-11 w-11 rounded-full border-2 transition-transform ${
                  idx === activeColor
                    ? 'border-white scale-90 opacity-50'
                    : 'border-white/30 hover:scale-110'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
          <span className="text-xs text-zinc-400">Flood the entire 10×10 board from top-left into one color!</span>
        </div>
      );
    }

    // ==================== 7. TOWER OF HANOI ====================
    if (variant === 'tower_of_hanoi') {
      const pegs = (myBoard.pegs as number[][] | undefined) ?? [[], [], []];
      const diskCount = Number(myBoard.diskCount ?? 4);
      return (
        <div className="flex flex-col items-center gap-4 w-full max-w-xl">
          <div className="grid w-full grid-cols-3 gap-4 rounded-2xl border border-white/10 bg-zinc-950/90 p-5 shadow-2xl">
            {[0, 1, 2].map((pegIdx) => {
              const stack = pegs[pegIdx] ?? [];
              const selected = hanoiFrom === pegIdx;
              return (
                <button
                  key={pegIdx}
                  type="button"
                  disabled={!isPlaying}
                  onClick={() => {
                    if (hanoiFrom === null) {
                      if (stack.length > 0) {
                        sfx.playClick();
                        setHanoiFrom(pegIdx);
                      }
                    } else if (hanoiFrom === pegIdx) {
                      setHanoiFrom(null);
                    } else {
                      sfx.playMove();
                      sendMove({ from: hanoiFrom, to: pegIdx });
                      setHanoiFrom(null);
                    }
                  }}
                  className={`relative flex h-52 flex-col items-center justify-end rounded-xl border-2 p-3 transition-all ${
                    selected
                      ? 'border-amber-400 bg-amber-500/10'
                      : 'border-white/10 bg-zinc-900/60 hover:border-indigo-400/50'
                  }`}
                >
                  {/* Vertical Rod */}
                  <div className="pointer-events-none absolute bottom-4 top-6 w-2 rounded-full bg-zinc-700" />
                  {/* Disks */}
                  <div className="relative z-10 flex w-full flex-col-reverse items-center gap-1.5 pb-1">
                    {stack.map((diskSize, di) => {
                      const pct = 32 + (diskSize / Math.max(1, diskCount)) * 64;
                      return (
                        <div
                          key={di}
                          className="h-7 rounded-lg border border-white/25 shadow-md flex items-center justify-center text-xs font-black text-zinc-950"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: DISK_COLORS[(diskSize - 1) % DISK_COLORS.length],
                          }}
                        >
                          {diskSize}
                        </div>
                      );
                    })}
                  </div>
                  <span className="mt-2 text-[10px] font-bold uppercase text-zinc-500">
                    Peg {pegIdx + 1} {pegIdx === 2 ? '(Goal)' : ''}
                  </span>
                </button>
              );
            })}
          </div>
          <span className="text-xs text-zinc-400">Move the entire stack to Peg 3 — never place a larger disk on a smaller one.</span>
        </div>
      );
    }

    // ==================== 8. MEMORY PAIRS ====================
    if (variant === 'memory_pairs') {
      const cards = (myBoard.cards as number[] | undefined) ?? [];
      const matched = (myBoard.matched as boolean[] | undefined) ?? [];
      const flipped = (myBoard.flipped as number[] | undefined) ?? [];
      return (
        <div className="grid w-full max-w-[340px] grid-cols-4 gap-2.5">
          {cards.map((val, idx) => {
            const isUp = matched[idx] || flipped.includes(idx);
            return (
              <button
                key={idx}
                type="button"
                disabled={!isPlaying || isUp}
                onClick={() => {
                  sfx.playCard();
                  sendMove({ index: idx });
                }}
                className={`aspect-square flex items-center justify-center rounded-xl border-2 text-2xl font-black transition-all ${
                  matched[idx]
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                    : isUp
                      ? 'border-indigo-400 bg-indigo-500/25 text-white'
                      : 'border-white/15 bg-zinc-900 text-zinc-600 hover:border-indigo-400/50'
                }`}
              >
                {isUp ? MEMORY_SYMBOLS[val % MEMORY_SYMBOLS.length] : '?'}
              </button>
            );
          })}
        </div>
      );
    }

    // ==================== 9. NONOGRAM ====================
    if (variant === 'nonogram') {
      const grid = (myBoard.grid as number[][] | undefined) ?? [];
      const rowClues = (myBoard.rowClues as number[][] | undefined) ?? [];
      const colClues = (myBoard.colClues as number[][] | undefined) ?? [];
      return (
        <div className="rounded-2xl border border-white/10 bg-zinc-950 p-4 shadow-2xl">
          <div className="grid grid-cols-[60px_repeat(5,48px)] gap-1.5 items-center">
            <div />
            {colClues.map((clue, c) => (
              <div key={c} className="text-center text-xs font-bold text-sky-300">
                {clue.join(' ')}
              </div>
            ))}
            {grid.map((row, r) => (
              <div key={r} className="contents">
                <div className="pr-2 text-right text-xs font-bold text-sky-300">
                  {(rowClues[r] ?? [0]).join(' ')}
                </div>
                {row.map((val, c) => (
                  <button
                    key={`${r}-${c}`}
                    type="button"
                    disabled={!isPlaying}
                    onClick={() => {
                      sfx.playClick();
                      sendMove({ row: r, col: c });
                    }}
                    className={`h-12 w-12 rounded-lg border transition-all ${
                      val === 1
                        ? 'border-indigo-300 bg-indigo-500'
                        : 'border-white/10 bg-zinc-900 hover:bg-zinc-800'
                    }`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      );
    }

    // ==================== 10. MINESWEEPER RACE ====================
    if (variant === 'minesweeper_vs') {
      const visible = (myBoard.visible as number[][] | undefined) ?? [];
      return (
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={() => setMineFlagMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
              mineFlagMode
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-white/10 bg-zinc-900 text-zinc-300'
            }`}
          >
            <Flag className="h-3.5 w-3.5" />
            Flag Mode: {mineFlagMode ? 'ON' : 'OFF'}
          </button>
          <div className="grid w-full max-w-[340px] grid-cols-8 gap-1">
            {visible.map((row, r) =>
              row.map((val, c) => (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  disabled={!isPlaying || val >= 0}
                  onClick={() => {
                    sfx.playClick();
                    sendMove({ row: r, col: c, flag: mineFlagMode });
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    sfx.playClick();
                    sendMove({ row: r, col: c, flag: true });
                  }}
                  className={`aspect-square flex items-center justify-center rounded-md text-xs font-bold ${
                    val >= 0
                      ? 'bg-zinc-900 text-sky-300 border border-white/5'
                      : val === -1
                        ? 'bg-amber-500/25 border border-amber-400/50 text-amber-300'
                        : 'bg-zinc-800 border border-white/10 hover:bg-indigo-500/25'
                  }`}
                >
                  {val === -1 ? '⚑' : val > 0 ? val : ''}
                </button>
              ))
            )}
          </div>
        </div>
      );
    }

    // ==================== 11. MASTERMIND RACE ====================
    const guesses = (myBoard.guesses as Array<{ code: number[]; exact: number; misplaced: number }> | undefined) ?? [];
    return (
      <div className="w-full max-w-md space-y-3">
        <div className="space-y-1.5 max-h-60 overflow-y-auto">
          {guesses.map((g, i) => (
            <div key={i} className="flex items-center justify-between rounded-xl bg-zinc-900 px-3 py-2 border border-white/10">
              <div className="flex gap-2">
                {g.code.map((c, ci) => (
                  <span key={ci} className="h-6 w-6 rounded-full" style={{ backgroundColor: FLOOD_COLORS[c % 6] }} />
                ))}
              </div>
              <span className="text-xs text-zinc-300">
                Exact: <strong>{g.exact}</strong> • Misplaced: <strong>{g.misplaced}</strong>
              </span>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-2">
            {[0, 1, 2, 3].map((slot) => (
              <div
                key={slot}
                className="h-9 w-9 rounded-full border border-white/20"
                style={{ backgroundColor: mmDraft[slot] !== undefined ? FLOOD_COLORS[mmDraft[slot]] : '#18181b' }}
              />
            ))}
          </div>
          <button
            type="button"
            disabled={!isPlaying || mmDraft.length !== 4}
            onClick={() => {
              sfx.playMove();
              sendMove({ code: mmDraft });
              setMmDraft([]);
            }}
            className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
          >
            Guess
          </button>
        </div>
        <div className="flex justify-center gap-2">
          {FLOOD_COLORS.map((hex, idx) => (
            <button
              key={hex}
              type="button"
              onClick={() => mmDraft.length < 4 && setMmDraft((prev) => [...prev, idx])}
              className="h-8 w-8 rounded-full border border-white/25"
              style={{ backgroundColor: hex }}
            />
          ))}
          <button
            type="button"
            onClick={() => setMmDraft([])}
            className="rounded-lg bg-zinc-800 px-2.5 text-xs text-zinc-300"
          >
            Clear
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
      <div className="flex w-full max-w-5xl flex-col items-center gap-5 lg:flex-row lg:items-start lg:justify-center">
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#111115]/95 p-5 shadow-2xl w-full">
          {renderPuzzleBoard()}
        </div>
        {renderProgressSidebar()}
      </div>
    </div>
  );
}

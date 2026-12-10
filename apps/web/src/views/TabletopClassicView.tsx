import { useEffect, useMemo, useRef, useState } from 'react';
import type { Room } from 'colyseus.js';
import type { GameDefinition } from '@omniplay/shared';
import { Dices, RotateCcw, Sparkles, Target, Trophy } from 'lucide-react';
import * as sfx from '../services/audio';

interface PlayerEntry {
  sessionId: string;
  nickname: string;
  color: string;
  score: number;
  isBot: boolean;
  seat: number;
}

interface MancalaBoard {
  kind: 'mancala';
  pits: number[];
  lastMove?: { seat: number; pit: number; extraTurn: boolean; captured: number };
}

interface DotsBoxesBoard {
  kind: 'dots_and_boxes';
  rows: number;
  cols: number;
  hEdges: number[][];
  vEdges: number[][];
  boxes: number[][];
  lastEdge?: { orientation: 'h' | 'v'; r: number; c: number; seat: number };
}

interface BackgammonBoard {
  kind: 'backgammon';
  points: number[];
  bar: [number, number];
  borneOff: [number, number];
  dice: number[];
  remainingDice: number[];
  rolled: boolean;
  lastMove?: string;
}

interface ChineseCheckersBoard {
  kind: 'chinese_checkers';
  cells: Record<string, number>;
  targets: Record<string, string[]>;
  lastMove?: { from: string; to: string; seat: number };
}

interface CarromCoin {
  id: string;
  type: 'white' | 'black' | 'queen' | 'striker';
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  pocketed: boolean;
}

interface CarromBoard {
  kind: 'carrom_2d';
  size: number;
  coins: CarromCoin[];
  queenPendingSeat: number;
  queenOwner: number;
  lastEvent: string;
}

interface YachtBoard {
  kind: 'yacht_dice';
  dice: number[];
  held: boolean[];
  rollsLeft: number;
  scorecards: Record<string, Record<string, number | null>>;
}

interface DominoBoard {
  kind: 'dominoes_block';
  chain: Array<{ a: number; b: number }>;
  leftEnd: number | null;
  rightEnd: number | null;
  hands: Record<string, Array<{ a: number; b: number }>>;
  boneyardCount: number;
  passesInRow: number;
}

interface FarkleBoard {
  kind: 'farkle';
  dice: number[];
  turnScore: number;
  canRoll: boolean;
  targetScore: number;
  lastEvent: string;
}

interface RpslsBoard {
  kind: 'rpsls';
  round: number;
  targetWins: number;
  choices: Record<string, string>;
  revealed: Record<string, string>;
  lastOutcome: string;
}

interface SpectrumBoard {
  kind: 'spectrum_guess';
  round: number;
  maxRounds: number;
  leftLabel: string;
  rightLabel: string;
  targetValue: number;
  clue: string;
  clueGiverSeat: number;
  guesses: Record<string, number>;
  phase: 'clue' | 'guess' | 'reveal';
}

type AnyTabletopBoard =
  | MancalaBoard
  | DotsBoxesBoard
  | BackgammonBoard
  | ChineseCheckersBoard
  | CarromBoard
  | YachtBoard
  | DominoBoard
  | FarkleBoard
  | RpslsBoard
  | SpectrumBoard;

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

const SEAT_COLORS = ['#6366f1', '#ec4899', '#10b981', '#f59e0b', '#06b6d4', '#8b5cf6'];

const HEX_DIRS = [
  { q: 1, r: 0 },
  { q: -1, r: 0 },
  { q: 0, r: 1 },
  { q: 0, r: -1 },
  { q: 1, r: -1 },
  { q: -1, r: 1 },
];

function computeBackgammonMoves(board: BackgammonBoard, seat: number) {
  const { points, bar, remainingDice } = board;
  const dir = seat === 0 ? 1 : -1;
  const moves: Array<{ from: number | 'bar'; to: number | 'off'; die: number }> = [];
  const uniqueDice = Array.from(new Set(remainingDice));

  const canLand = (idx: number) => {
    if (idx < 0 || idx > 23) return false;
    const val = points[idx];
    return seat === 0 ? val >= -1 : val <= 1;
  };

  const allInHome = () => {
    if (bar[seat] > 0) return false;
    for (let i = 0; i < 24; i++) {
      if (seat === 0 && points[i] > 0 && i < 18) return false;
      if (seat === 1 && points[i] < 0 && i > 5) return false;
    }
    return true;
  };

  if (bar[seat] > 0) {
    for (const d of uniqueDice) {
      const dest = seat === 0 ? d - 1 : 24 - d;
      if (canLand(dest)) moves.push({ from: 'bar', to: dest, die: d });
    }
    return moves;
  }

  const homeReady = allInHome();
  for (let i = 0; i < 24; i++) {
    const hasMine = seat === 0 ? points[i] > 0 : points[i] < 0;
    if (!hasMine) continue;
    for (const d of uniqueDice) {
      const dest = i + dir * d;
      if (dest >= 0 && dest <= 23) {
        if (canLand(dest)) moves.push({ from: i, to: dest, die: d });
      } else if (homeReady) {
        moves.push({ from: i, to: 'off', die: d });
      }
    }
  }
  return moves;
}

function getChineseCheckersReachable(cells: Record<string, number>, fromKey: string): Set<string> {
  const reachable = new Set<string>();
  const [fq, fr] = fromKey.split(',').map(Number);
  for (const d of HEX_DIRS) {
    const nk = `${fq + d.q},${fr + d.r}`;
    if (cells[nk] === -1) reachable.add(nk);
  }
  const visited = new Set<string>([fromKey]);
  const queue: Array<{ q: number; r: number }> = [{ q: fq, r: fr }];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur) break;
    for (const d of HEX_DIRS) {
      const midKey = `${cur.q + d.q},${cur.r + d.r}`;
      const landQ = cur.q + d.q * 2;
      const landR = cur.r + d.r * 2;
      const landKey = `${landQ},${landR}`;
      if (
        cells[midKey] !== undefined &&
        cells[midKey] !== -1 &&
        cells[landKey] === -1 &&
        !visited.has(landKey)
      ) {
        visited.add(landKey);
        reachable.add(landKey);
        queue.push({ q: landQ, r: landR });
      }
    }
  }
  return reachable;
}

export default function TabletopClassicView({ room, state, sessionId }: ViewProps) {
  const status = String(state.status ?? 'waiting');
  const turnSeat = Number(state.turnSeat ?? 0);
  const winner = String(state.winner ?? '');

  const players = useMemo(() => extractPlayers(state.players), [state.players]);
  const me = useMemo(() => players.find((p) => p.sessionId === sessionId), [players, sessionId]);
  const mySeat = me?.seat ?? 0;
  const isMyTurn = status === 'playing' && turnSeat === mySeat;

  const board = useMemo(
    () => parseJson<AnyTabletopBoard | null>(state.boardJson, null),
    [state.boardJson]
  );
  const scores = useMemo(
    () => parseJson<Record<string, number>>(state.scoresJson, {}),
    [state.scoresJson]
  );

  // Backgammon selection
  const [bgSelected, setBgSelected] = useState<number | 'bar' | null>(null);
  // Chinese checkers selection
  const [ccSelected, setCcSelected] = useState<string | null>(null);
  // Carrom striker state
  const [strikerX, setStrikerX] = useState<number>(300);
  const [aimAngle, setAimAngle] = useState<number>(-Math.PI / 2);
  const [strikePower, setStrikePower] = useState<number>(18);
  const [isDraggingAim, setIsDraggingAim] = useState<boolean>(false);
  const carromCanvasRef = useRef<HTMLCanvasElement | null>(null);
  // Spectrum inputs
  const [spectrumClue, setSpectrumClue] = useState('');
  const [spectrumGuess, setSpectrumGuess] = useState(50);

  const prevStatusRef = useRef<string>(status);
  useEffect(() => {
    if (status === 'finished' && prevStatusRef.current !== 'finished') {
      sfx.playWin();
    }
    prevStatusRef.current = status;
  }, [status]);

  // Reset selections when turn changes
  useEffect(() => {
    setBgSelected(null);
    setCcSelected(null);
    if (board?.kind === 'carrom_2d') {
      setAimAngle(mySeat === 0 ? -Math.PI / 2 : Math.PI / 2);
    }
  }, [turnSeat, board?.kind, mySeat]);

  // Draw Carrom 2D canvas
  useEffect(() => {
    if (!board || board.kind !== 'carrom_2d') return;
    const canvas = carromCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = board.size || 600;
    const baselineY = mySeat === 0 ? size - 90 : 90;

    // Wooden frame
    ctx.fillStyle = '#3b2416';
    ctx.fillRect(0, 0, size, size);
    // Play surface
    ctx.fillStyle = '#e9d2ad';
    ctx.fillRect(18, 18, size - 36, size - 36);

    // Subtle board border
    ctx.strokeStyle = '#7c4a26';
    ctx.lineWidth = 3;
    ctx.strokeRect(18, 18, size - 36, size - 36);

    // Center rose circle
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 62, 0, Math.PI * 2);
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 16, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(225, 29, 72, 0.2)';
    ctx.fill();
    ctx.strokeStyle = '#e11d48';
    ctx.stroke();

    // Baselines
    for (const by of [90, size - 90]) {
      ctx.beginPath();
      ctx.moveTo(110, by);
      ctx.lineTo(size - 110, by);
      ctx.strokeStyle = '#854d0e';
      ctx.lineWidth = 2;
      ctx.stroke();
      for (const bx of [110, size - 110]) {
        ctx.beginPath();
        ctx.arc(bx, by, 10, 0, Math.PI * 2);
        ctx.fillStyle = '#dc2626';
        ctx.fill();
      }
    }

    // 4 Corner pockets
    const pockets = [
      { x: 28, y: 28 },
      { x: size - 28, y: 28 },
      { x: 28, y: size - 28 },
      { x: size - 28, y: size - 28 },
    ];
    for (const pk of pockets) {
      ctx.beginPath();
      ctx.arc(pk.x, pk.y, 24, 0, Math.PI * 2);
      ctx.fillStyle = '#18181b';
      ctx.fill();
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Coins
    for (const coin of board.coins) {
      if (coin.pocketed || coin.type === 'striker') continue;
      ctx.beginPath();
      ctx.arc(coin.x, coin.y, coin.r, 0, Math.PI * 2);
      if (coin.type === 'queen') {
        ctx.fillStyle = '#e11d48';
        ctx.strokeStyle = '#fda4af';
      } else if (coin.type === 'white') {
        ctx.fillStyle = '#fef3c7';
        ctx.strokeStyle = '#b45309';
      } else {
        ctx.fillStyle = '#18181b';
        ctx.strokeStyle = '#52525b';
      }
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(coin.x, coin.y, coin.r * 0.55, 0, Math.PI * 2);
      ctx.strokeStyle = coin.type === 'black' ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Striker preview
    const drawSx = isMyTurn ? strikerX : (board.coins.find((c) => c.type === 'striker')?.x ?? size / 2);
    const drawSy = isMyTurn ? baselineY : (board.coins.find((c) => c.type === 'striker')?.y ?? size - 90);

    if (isMyTurn) {
      // Aim vector line
      const len = 40 + strikePower * 7;
      ctx.save();
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.moveTo(drawSx, drawSy);
      ctx.lineTo(drawSx + Math.cos(aimAngle) * len, drawSy + Math.sin(aimAngle) * len);
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }

    ctx.beginPath();
    ctx.arc(drawSx, drawSy, 16, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();
  }, [board, isMyTurn, strikerX, aimAngle, strikePower, mySeat]);

  const renderScoreHeader = () => (
    <div className="w-full max-w-4xl mx-auto mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#111115]/90 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        {players.map((p) => {
          const active = status === 'playing' && turnSeat === p.seat;
          return (
            <div
              key={p.sessionId}
              className={`flex items-center gap-2.5 rounded-xl border px-3 py-1.5 transition-all ${
                active
                  ? 'border-indigo-400/50 bg-indigo-500/15'
                  : 'border-white/[0.06] bg-zinc-900/70'
              }`}
            >
              <span className="h-3 w-3 rounded-full" style={{ backgroundColor: p.color }} />
              <span className="text-xs font-semibold text-white">
                {p.nickname}
                {p.sessionId === sessionId ? ' (You)' : ''}
              </span>
              <span className="rounded-md bg-zinc-950/80 px-2 py-0.5 text-xs font-bold text-indigo-300 tabular-nums">
                {scores[String(p.seat)] ?? p.score}
              </span>
            </div>
          );
        })}
      </div>

      <div>
        {status === 'finished' ? (
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-500/20 px-4 py-1 text-xs font-bold text-amber-300">
            <Trophy className="h-3.5 w-3.5" />
            {winner ? `${winner} Wins!` : 'Match Finished'}
          </div>
        ) : status === 'waiting' ? (
          <span className="rounded-full border border-white/10 bg-zinc-800 px-3 py-1 text-xs text-zinc-400">
            Waiting for opponent (or click + Bot)
          </span>
        ) : (
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-semibold ${
              isMyTurn
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                : 'border-white/10 bg-zinc-800/80 text-zinc-400'
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${isMyTurn ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-500'}`} />
            {isMyTurn ? 'Your Turn' : `${players.find((p) => p.seat === turnSeat)?.nickname ?? 'Opponent'}'s Turn`}
          </span>
        )}
      </div>
    </div>
  );

  if (!board) {
    return (
      <div className="flex h-full w-full items-center justify-center text-sm text-zinc-400">
        Setting up tabletop board...
      </div>
    );
  }

  // ==================== 1. MANCALA ====================
  if (board.kind === 'mancala') {
    const topPits = [12, 11, 10, 9, 8, 7]; // seat 1
    const bottomPits = [0, 1, 2, 3, 4, 5]; // seat 0

    const renderPebbles = (count: number) => {
      const visible = Math.min(count, 12);
      return (
        <div className="flex flex-wrap items-center justify-center gap-1 max-w-[54px]">
          {Array.from({ length: visible }).map((_, i) => (
            <span
              key={i}
              className="h-2.5 w-2.5 rounded-full bg-gradient-to-br from-amber-200 via-amber-400 to-amber-700 shadow-sm"
            />
          ))}
        </div>
      );
    };

    return (
      <div className="flex h-full w-full flex-col items-center justify-center overflow-y-auto p-4">
        {renderScoreHeader()}

        {board.lastMove && (
          <div className="mb-3 flex items-center gap-2 text-xs text-amber-300/90">
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              Seat {board.lastMove.seat + 1} sowed pit #{board.lastMove.pit + 1}
              {board.lastMove.captured > 0 ? ` • Captured ${board.lastMove.captured} stones!` : ''}
              {board.lastMove.extraTurn ? ' • Extra Turn!' : ''}
            </span>
          </div>
        )}

        <div className="w-full max-w-3xl rounded-[2rem] border-4 border-amber-900/80 bg-gradient-to-b from-[#6b3e22] via-[#5a321a] to-[#472613] p-5 shadow-2xl">
          <div className="grid grid-cols-[88px_1fr_88px] items-stretch gap-4">
            {/* Left Store (Seat 1 - index 13) */}
            <div className="flex flex-col items-center justify-between rounded-3xl border-2 border-amber-950/70 bg-[#3a1f0f]/80 py-4 px-2 shadow-inner">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/70">
                P2 Store
              </span>
              {renderPebbles(board.pits[13])}
              <span className="text-2xl font-black text-amber-100 tabular-nums">{board.pits[13]}</span>
            </div>

            {/* 2x6 Pits */}
            <div className="flex flex-col justify-between gap-4">
              {/* Top Row: Seat 1 (12..7) */}
              <div className="grid grid-cols-6 gap-2.5">
                {topPits.map((pitIdx) => {
                  const stones = board.pits[pitIdx] ?? 0;
                  const clickable = isMyTurn && mySeat === 1 && stones > 0;
                  return (
                    <button
                      key={pitIdx}
                      type="button"
                      disabled={!clickable}
                      onClick={() => {
                        sfx.playMove();
                        room.send('move', { pit: pitIdx });
                      }}
                      className={`group flex h-24 flex-col items-center justify-between rounded-2xl border-2 p-2 shadow-inner transition-all ${
                        clickable
                          ? 'border-amber-400/60 bg-[#3d2110] hover:scale-105 hover:border-amber-300 cursor-pointer'
                          : 'border-amber-950/70 bg-[#331b0d]/85 cursor-default'
                      }`}
                    >
                      <span className="text-xs font-bold text-amber-200 tabular-nums">{stones}</span>
                      {renderPebbles(stones)}
                      <span className="text-[9px] text-amber-400/50">P2</span>
                    </button>
                  );
                })}
              </div>

              {/* Bottom Row: Seat 0 (0..5) */}
              <div className="grid grid-cols-6 gap-2.5">
                {bottomPits.map((pitIdx) => {
                  const stones = board.pits[pitIdx] ?? 0;
                  const clickable = isMyTurn && mySeat === 0 && stones > 0;
                  return (
                    <button
                      key={pitIdx}
                      type="button"
                      disabled={!clickable}
                      onClick={() => {
                        sfx.playMove();
                        room.send('move', { pit: pitIdx });
                      }}
                      className={`group flex h-24 flex-col items-center justify-between rounded-2xl border-2 p-2 shadow-inner transition-all ${
                        clickable
                          ? 'border-amber-400/70 bg-[#3d2110] hover:scale-105 hover:border-amber-300 cursor-pointer'
                          : 'border-amber-950/70 bg-[#331b0d]/85 cursor-default'
                      }`}
                    >
                      <span className="text-[9px] text-amber-400/50">P1</span>
                      {renderPebbles(stones)}
                      <span className="text-xs font-bold text-amber-200 tabular-nums">{stones}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right Store (Seat 0 - index 6) */}
            <div className="flex flex-col items-center justify-between rounded-3xl border-2 border-amber-950/70 bg-[#3a1f0f]/80 py-4 px-2 shadow-inner">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/70">
                P1 Store
              </span>
              {renderPebbles(board.pits[6])}
              <span className="text-2xl font-black text-amber-100 tabular-nums">{board.pits[6]}</span>
            </div>
          </div>
        </div>

        {status === 'finished' && (
          <button
            type="button"
            onClick={() => {
              sfx.playClick();
              room.send('rematch');
            }}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-400"
          >
            <RotateCcw className="h-4 w-4" />
            Rematch
          </button>
        )}
      </div>
    );
  }

  // ==================== 2. DOTS & BOXES ====================
  if (board.kind === 'dots_and_boxes') {
    const spacing = 84;
    const pad = 42;
    const svgW = board.cols * spacing + pad * 2;
    const svgH = board.rows * spacing + pad * 2;

    const seatColor = (seat: number) =>
      players.find((p) => p.seat === seat)?.color ?? SEAT_COLORS[seat % SEAT_COLORS.length];

    return (
      <div className="flex h-full w-full flex-col items-center justify-center overflow-y-auto p-4">
        {renderScoreHeader()}

        <div className="rounded-3xl border border-white/10 bg-[#111115]/95 p-5 shadow-2xl">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full max-w-[440px] h-auto select-none"
          >
            {/* Claimed Boxes */}
            {board.boxes.map((row, br) =>
              row.map((owner, bc) => {
                if (owner === -1) return null;
                const col = seatColor(owner);
                const x = pad + bc * spacing;
                const y = pad + br * spacing;
                return (
                  <g key={`box-${br}-${bc}`}>
                    <rect
                      x={x + 6}
                      y={y + 6}
                      width={spacing - 12}
                      height={spacing - 12}
                      rx={10}
                      fill={col}
                      fillOpacity={0.28}
                    />
                    <text
                      x={x + spacing / 2}
                      y={y + spacing / 2 + 6}
                      textAnchor="middle"
                      fill={col}
                      fontSize="20"
                      fontWeight="800"
                    >
                      P{owner + 1}
                    </text>
                  </g>
                );
              })
            )}

            {/* Horizontal Edges */}
            {board.hEdges.map((row, r) =>
              row.map((owner, c) => {
                const x1 = pad + c * spacing;
                const y1 = pad + r * spacing;
                const x2 = x1 + spacing;
                const claimed = owner !== -1;
                const isLast =
                  board.lastEdge?.orientation === 'h' &&
                  board.lastEdge.r === r &&
                  board.lastEdge.c === c;
                return (
                  <g
                    key={`h-${r}-${c}`}
                    className={!claimed && isMyTurn ? 'cursor-pointer group' : ''}
                    onClick={() => {
                      if (claimed || !isMyTurn) return;
                      sfx.playMove();
                      room.send('move', { orientation: 'h', r, c });
                    }}
                  >
                    <line
                      x1={x1 + 10}
                      y1={y1}
                      x2={x2 - 10}
                      y2={y1}
                      stroke={claimed ? seatColor(owner) : 'rgba(255,255,255,0.12)'}
                      strokeWidth={claimed ? (isLast ? 8 : 6) : 5}
                      strokeLinecap="round"
                      className={!claimed && isMyTurn ? 'group-hover:stroke-indigo-400 transition-colors' : ''}
                    />
                    {/* Invisible generous hitbox */}
                    {!claimed && isMyTurn && (
                      <rect
                        x={x1 + 8}
                        y={y1 - 14}
                        width={spacing - 16}
                        height={28}
                        fill="transparent"
                      />
                    )}
                  </g>
                );
              })
            )}

            {/* Vertical Edges */}
            {board.vEdges.map((row, r) =>
              row.map((owner, c) => {
                const x1 = pad + c * spacing;
                const y1 = pad + r * spacing;
                const y2 = y1 + spacing;
                const claimed = owner !== -1;
                const isLast =
                  board.lastEdge?.orientation === 'v' &&
                  board.lastEdge.r === r &&
                  board.lastEdge.c === c;
                return (
                  <g
                    key={`v-${r}-${c}`}
                    className={!claimed && isMyTurn ? 'cursor-pointer group' : ''}
                    onClick={() => {
                      if (claimed || !isMyTurn) return;
                      sfx.playMove();
                      room.send('move', { orientation: 'v', r, c });
                    }}
                  >
                    <line
                      x1={x1}
                      y1={y1 + 10}
                      x2={x1}
                      y2={y2 - 10}
                      stroke={claimed ? seatColor(owner) : 'rgba(255,255,255,0.12)'}
                      strokeWidth={claimed ? (isLast ? 8 : 6) : 5}
                      strokeLinecap="round"
                      className={!claimed && isMyTurn ? 'group-hover:stroke-indigo-400 transition-colors' : ''}
                    />
                    {!claimed && isMyTurn && (
                      <rect
                        x={x1 - 14}
                        y={y1 + 8}
                        width={28}
                        height={spacing - 16}
                        fill="transparent"
                      />
                    )}
                  </g>
                );
              })
            )}

            {/* Dots */}
            {Array.from({ length: board.rows + 1 }).map((_, r) =>
              Array.from({ length: board.cols + 1 }).map((__, c) => (
                <circle
                  key={`dot-${r}-${c}`}
                  cx={pad + c * spacing}
                  cy={pad + r * spacing}
                  r={7}
                  fill="#f4f4f5"
                  stroke="#27272a"
                  strokeWidth={2}
                />
              ))
            )}
          </svg>
        </div>
      </div>
    );
  }

  // ==================== 3. BACKGAMMON ====================
  if (board.kind === 'backgammon') {
    const legalMoves = isMyTurn && board.rolled ? computeBackgammonMoves(board, mySeat) : [];
    const validSources = new Set<number | 'bar'>(legalMoves.map((m) => m.from));
    const validDestsForSelected = legalMoves.filter((m) => m.from === bgSelected);

    const handlePointClick = (idx: number) => {
      if (!isMyTurn || !board.rolled) return;
      const move = validDestsForSelected.find((m) => m.to === idx);
      if (move) {
        sfx.playMove();
        room.send('move', { from: move.from, to: move.to, die: move.die });
        setBgSelected(null);
        return;
      }
      if (validSources.has(idx)) {
        sfx.playClick();
        setBgSelected(bgSelected === idx ? null : idx);
      }
    };

    const topPoints = [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
    const bottomPoints = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];

    const renderPoint = (idx: number, isTop: boolean) => {
      const count = board.points[idx] ?? 0;
      const owner = count > 0 ? 0 : count < 0 ? 1 : -1;
      const absCount = Math.abs(count);
      const isSource = validSources.has(idx);
      const isSelected = bgSelected === idx;
      const isTarget = validDestsForSelected.some((m) => m.to === idx);
      const darkTriangle = idx % 2 === 0;

      return (
        <button
          key={idx}
          type="button"
          onClick={() => handlePointClick(idx)}
          className={`relative flex h-44 w-full flex-col items-center ${
            isTop ? 'justify-start pt-1.5' : 'justify-end pb-1.5'
          } rounded-lg transition-all ${
            isSelected
              ? 'ring-2 ring-amber-400 bg-amber-400/15'
              : isTarget
                ? 'ring-2 ring-emerald-400 bg-emerald-400/15 cursor-pointer'
                : isSource
                  ? 'hover:bg-white/10 cursor-pointer'
                  : 'cursor-default'
          }`}
        >
          {/* Triangle background */}
          <div
            className="pointer-events-none absolute inset-x-1 inset-y-0 opacity-85"
            style={{
              clipPath: isTop ? 'polygon(0 0, 100% 0, 50% 92%)' : 'polygon(50% 8%, 0 100%, 100% 100%)',
              backgroundColor: darkTriangle ? '#7c3f1d' : '#c99c6b',
            }}
          />
          <span
            className={`pointer-events-none absolute ${
              isTop ? '-top-4' : '-bottom-4'
            } text-[9px] font-mono text-amber-200/50`}
          >
            {idx + 1}
          </span>
          <div
            className={`relative z-10 flex ${
              isTop ? 'flex-col' : 'flex-col-reverse'
            } items-center gap-0.5`}
          >
            {Array.from({ length: Math.min(absCount, 5) }).map((_, ci) => (
              <div
                key={ci}
                className={`flex h-6 w-6 items-center justify-center rounded-full border-2 text-[10px] font-black shadow ${
                  owner === 0
                    ? 'bg-zinc-100 border-zinc-400 text-zinc-900'
                    : 'bg-rose-600 border-rose-300 text-white'
                }`}
              >
                {ci === 4 && absCount > 5 ? absCount : ''}
              </div>
            ))}
          </div>
        </button>
      );
    };

    const canBearOff = validDestsForSelected.some((m) => m.to === 'off');

    return (
      <div className="flex h-full w-full flex-col items-center justify-center overflow-y-auto p-4">
        {renderScoreHeader()}

        <div className="mb-3 flex flex-wrap items-center justify-center gap-3">
          {!board.rolled && isMyTurn ? (
            <button
              type="button"
              onClick={() => {
                sfx.playDice();
                room.send('roll');
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2 text-sm font-bold text-zinc-950 shadow-lg hover:bg-amber-400"
            >
              <Dices className="h-4 w-4" />
              Roll Dice
            </button>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-900 px-3.5 py-1.5 text-xs text-zinc-200">
              <span>Dice:</span>
              {board.dice.map((d, i) => (
                <span
                  key={i}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white text-zinc-950 font-black"
                >
                  {d}
                </span>
              ))}
              {board.remainingDice.length > 0 && (
                <span className="text-zinc-400">
                  (Remaining: {board.remainingDice.join(', ')})
                </span>
              )}
            </div>
          )}

          {canBearOff && (
            <button
              type="button"
              onClick={() => {
                const move = validDestsForSelected.find((m) => m.to === 'off');
                if (move) {
                  sfx.playCapture();
                  room.send('move', { from: move.from, to: 'off', die: move.die });
                  setBgSelected(null);
                }
              }}
              className="rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400"
            >
              Bear Off Checker!
            </button>
          )}

          {board.lastMove && (
            <span className="text-xs text-zinc-400">{board.lastMove}</span>
          )}
        </div>

        <div className="w-full max-w-4xl rounded-3xl border-4 border-[#4b2712] bg-[#2a180d] p-5 shadow-2xl">
          <div className="grid grid-cols-[6fr_48px_6fr] gap-2">
            {/* Top Left 12..17 */}
            <div className="grid grid-cols-6 gap-1">
              {topPoints.slice(0, 6).map((idx) => renderPoint(idx, true))}
            </div>
            {/* Center Bar */}
            <button
              type="button"
              disabled={!validSources.has('bar')}
              onClick={() => {
                if (validSources.has('bar')) {
                  sfx.playClick();
                  setBgSelected(bgSelected === 'bar' ? null : 'bar');
                }
              }}
              className={`row-span-2 flex flex-col items-center justify-center gap-3 rounded-xl border border-amber-900/60 bg-[#3a2010] p-1 ${
                bgSelected === 'bar'
                  ? 'ring-2 ring-amber-400'
                  : validSources.has('bar')
                    ? 'ring-2 ring-emerald-400/70 cursor-pointer'
                    : ''
              }`}
            >
              <span className="text-[9px] font-bold uppercase tracking-widest text-amber-300/60">BAR</span>
              <div className="text-center text-[11px] font-bold text-white">P1: {board.bar[0]}</div>
              <div className="text-center text-[11px] font-bold text-rose-400">P2: {board.bar[1]}</div>
              <div className="mt-2 border-t border-white/10 pt-2 text-center text-[10px] text-amber-200/70">
                Off
                <div>{board.borneOff[0]}/{board.borneOff[1]}</div>
              </div>
            </button>
            {/* Top Right 18..23 */}
            <div className="grid grid-cols-6 gap-1">
              {topPoints.slice(6, 12).map((idx) => renderPoint(idx, true))}
            </div>

            {/* Bottom Left 11..6 */}
            <div className="grid grid-cols-6 gap-1 mt-6">
              {bottomPoints.slice(0, 6).map((idx) => renderPoint(idx, false))}
            </div>
            {/* Bottom Right 5..0 */}
            <div className="grid grid-cols-6 gap-1 mt-6">
              {bottomPoints.slice(6, 12).map((idx) => renderPoint(idx, false))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 4. CHINESE CHECKERS ====================
  if (board.kind === 'chinese_checkers') {
    const reachable = ccSelected ? getChineseCheckersReachable(board.cells, ccSelected) : new Set<string>();
    const hexSize = 20;
    const entries = Object.entries(board.cells);

    const toPixel = (q: number, r: number) => ({
      x: 260 + hexSize * (Math.sqrt(3) * q + (Math.sqrt(3) / 2) * r),
      y: 260 + hexSize * (1.5 * r),
    });

    return (
      <div className="flex h-full w-full flex-col items-center justify-center overflow-y-auto p-4">
        {renderScoreHeader()}

        <div className="rounded-3xl border border-white/10 bg-[#111115]/95 p-4 shadow-2xl">
          <svg viewBox="0 0 520 520" className="w-full max-w-[480px] h-auto select-none">
            {entries.map(([key, val]) => {
              const [q, r] = key.split(',').map(Number);
              const { x, y } = toPixel(q, r);
              const isSelected = ccSelected === key;
              const isReachable = reachable.has(key);
              const isMine = val === mySeat;
              const fill =
                val === -1
                  ? '#1f1f26'
                  : players.find((p) => p.seat === val)?.color ?? SEAT_COLORS[val % SEAT_COLORS.length];

              return (
                <g
                  key={key}
                  onClick={() => {
                    if (!isMyTurn) return;
                    if (isReachable && ccSelected) {
                      sfx.playMove();
                      room.send('move', { from: ccSelected, to: key });
                      setCcSelected(null);
                    } else if (isMine) {
                      sfx.playClick();
                      setCcSelected(isSelected ? null : key);
                    }
                  }}
                  className={isMyTurn && (isMine || isReachable) ? 'cursor-pointer' : ''}
                >
                  {isReachable && (
                    <circle
                      cx={x}
                      cy={y}
                      r={13}
                      fill="rgba(52,211,153,0.22)"
                      stroke="#34d399"
                      strokeWidth={2}
                    />
                  )}
                  <circle
                    cx={x}
                    cy={y}
                    r={val === -1 ? 7 : 11}
                    fill={fill}
                    stroke={isSelected ? '#fbbf24' : val === -1 ? 'rgba(255,255,255,0.16)' : '#ffffff'}
                    strokeWidth={isSelected ? 3 : 1.5}
                  />
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    );
  }

  // ==================== 5. CARROM 2D ====================
  if (board.kind === 'carrom_2d') {
    const size = board.size || 600;
    const baselineY = mySeat === 0 ? size - 90 : 90;

    const updateAimFromPointer = (clientX: number, clientY: number) => {
      const canvas = carromCanvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const px = ((clientX - rect.left) / rect.width) * size;
      const py = ((clientY - rect.top) / rect.height) * size;
      const dx = px - strikerX;
      const dy = py - baselineY;
      setAimAngle(Math.atan2(dy, dx));
      const dist = Math.hypot(dx, dy);
      setStrikePower(Math.max(5, Math.min(26, Math.round(dist / 9))));
    };

    const fireCarromStrike = () => {
      if (!isMyTurn) return;
      sfx.playCapture();
      room.send('strike', {
        strikerX,
        angle: aimAngle,
        power: strikePower,
      });
    };

    return (
      <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
        {renderScoreHeader()}

        <div className="mb-2 text-xs font-medium text-amber-300">{board.lastEvent}</div>

        <div className="flex flex-col items-center gap-4 lg:flex-row lg:items-start">
          <div className="rounded-3xl border border-amber-900/60 bg-[#111115] p-3 shadow-2xl">
            <canvas
              ref={carromCanvasRef}
              width={size}
              height={size}
              onPointerDown={(e) => {
                if (!isMyTurn) return;
                setIsDraggingAim(true);
                updateAimFromPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (!isDraggingAim || !isMyTurn) return;
                updateAimFromPointer(e.clientX, e.clientY);
              }}
              onPointerUp={() => {
                if (isDraggingAim) {
                  setIsDraggingAim(false);
                }
              }}
              className="h-[340px] w-[340px] sm:h-[420px] sm:w-[420px] rounded-2xl cursor-crosshair touch-none"
            />
          </div>

          <div className="w-full max-w-xs rounded-2xl border border-white/10 bg-[#111115]/95 p-4 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Target className="h-4 w-4 text-sky-400" />
              Striker Controls
            </div>

            <div>
              <label className="mb-1 flex justify-between text-xs text-zinc-400">
                <span>Baseline Position</span>
                <span className="tabular-nums text-zinc-200">{Math.round(strikerX)}</span>
              </label>
              <input
                type="range"
                min={110}
                max={490}
                value={strikerX}
                disabled={!isMyTurn}
                onChange={(e) => setStrikerX(Number(e.target.value))}
                className="w-full accent-sky-400"
              />
            </div>

            <div>
              <label className="mb-1 flex justify-between text-xs text-zinc-400">
                <span>Strike Power</span>
                <span className="tabular-nums text-zinc-200">{strikePower} / 26</span>
              </label>
              <input
                type="range"
                min={5}
                max={26}
                value={strikePower}
                disabled={!isMyTurn}
                onChange={(e) => setStrikePower(Number(e.target.value))}
                className="w-full accent-amber-400"
              />
            </div>

            <p className="text-[11px] text-zinc-400">
              Drag on the board to aim your striker toward your{' '}
              <strong className="text-white">{mySeat === 0 ? 'White' : 'Black'}</strong> coins, then hit Strike!
            </p>

            <button
              type="button"
              disabled={!isMyTurn}
              onClick={fireCarromStrike}
              className="w-full rounded-xl bg-sky-500 py-2.5 text-sm font-bold text-zinc-950 shadow-lg hover:bg-sky-400 disabled:opacity-40"
            >
              Strike!
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 6. YACHT DICE ====================
  if (board.kind === 'yacht_dice') {
    const myCard = board.scorecards[String(mySeat)] ?? {};
    return (
      <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
        {renderScoreHeader()}
        <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-[#111115]/95 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-center gap-3">
            {board.dice.map((d, idx) => (
              <button
                key={idx}
                type="button"
                disabled={!isMyTurn || board.rollsLeft === 3}
                onClick={() => {
                  sfx.playClick();
                  room.send('action', { type: 'toggle_hold', index: idx });
                }}
                className={`flex h-16 w-16 flex-col items-center justify-center rounded-2xl border-2 text-2xl font-black transition-all ${
                  board.held[idx]
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200 scale-105'
                    : 'border-white/15 bg-zinc-900 text-white hover:border-white/30'
                }`}
              >
                {d}
                {board.held[idx] && <span className="text-[9px] uppercase text-amber-300">Held</span>}
              </button>
            ))}
          </div>

          <div className="flex justify-center">
            <button
              type="button"
              disabled={!isMyTurn || board.rollsLeft <= 0}
              onClick={() => {
                sfx.playDice();
                room.send('roll');
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-6 py-2.5 text-sm font-bold text-white hover:bg-indigo-400 disabled:opacity-40"
            >
              <Dices className="h-4 w-4" />
              Roll Dice ({board.rollsLeft} left)
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {Object.entries(myCard).map(([cat, val]) => (
              <button
                key={cat}
                type="button"
                disabled={!isMyTurn || val !== null || board.rollsLeft === 3}
                onClick={() => {
                  sfx.playMove();
                  room.send('action', { type: 'score', category: cat });
                }}
                className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs transition-all ${
                  val !== null
                    ? 'border-white/5 bg-zinc-900/50 text-zinc-500'
                    : isMyTurn && board.rollsLeft < 3
                      ? 'border-indigo-400/40 bg-indigo-500/10 text-white hover:bg-indigo-500/20 cursor-pointer'
                      : 'border-white/10 bg-zinc-900 text-zinc-400'
                }`}
              >
                <span className="capitalize">{cat.replace(/_/g, ' ')}</span>
                <span className="font-bold tabular-nums">{val === null ? '—' : val}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ==================== 7. BLOCK DOMINOES ====================
  if (board.kind === 'dominoes_block') {
    const myHand = board.hands[String(mySeat)] ?? [];
    return (
      <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
        {renderScoreHeader()}
        <div className="w-full max-w-4xl rounded-2xl border border-white/10 bg-[#111115]/95 p-5 space-y-5">
          <div className="min-h-[110px] flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-emerald-950/35 p-4">
            {board.chain.length === 0 ? (
              <span className="text-xs text-zinc-400">Play any domino to start the chain!</span>
            ) : (
              board.chain.map((t, i) => (
                <div
                  key={i}
                  className="flex items-center rounded-lg border border-white/20 bg-zinc-100 text-zinc-950 font-black text-xs shadow"
                >
                  <span className="px-2 py-1.5">{t.a}</span>
                  <span className="h-5 w-px bg-zinc-400" />
                  <span className="px-2 py-1.5">{t.b}</span>
                </div>
              ))
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-zinc-400">
              Ends: <strong className="text-white">{board.leftEnd ?? '—'}</strong> /{' '}
              <strong className="text-white">{board.rightEnd ?? '—'}</strong> • Boneyard: {board.boneyardCount}
            </span>
            <button
              type="button"
              disabled={!isMyTurn}
              onClick={() => {
                sfx.playCard();
                room.send('action', { type: 'draw' });
              }}
              className="rounded-xl border border-white/15 bg-zinc-900 px-3.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
            >
              {board.boneyardCount > 0 ? 'Draw Tile' : 'Pass Turn'}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {myHand.map((tile, idx) => {
              const fitsLeft = board.chain.length === 0 || tile.a === board.leftEnd || tile.b === board.leftEnd;
              const fitsRight = board.chain.length === 0 || tile.a === board.rightEnd || tile.b === board.rightEnd;
              return (
                <div
                  key={idx}
                  className="flex flex-col items-center gap-1 rounded-xl border border-white/10 bg-zinc-900 p-2"
                >
                  <div className="flex items-center rounded-md bg-zinc-100 text-zinc-950 font-black text-sm">
                    <span className="px-2.5 py-1">{tile.a}</span>
                    <span className="h-5 w-px bg-zinc-400" />
                    <span className="px-2.5 py-1">{tile.b}</span>
                  </div>
                  {isMyTurn && (fitsLeft || fitsRight) && (
                    <div className="flex gap-1">
                      {fitsLeft && (
                        <button
                          type="button"
                          onClick={() => {
                            sfx.playMove();
                            room.send('move', { tileIndex: idx, side: 'left' });
                          }}
                          className="rounded bg-indigo-500 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-indigo-400"
                        >
                          Left
                        </button>
                      )}
                      {fitsRight && (
                        <button
                          type="button"
                          onClick={() => {
                            sfx.playMove();
                            room.send('move', { tileIndex: idx, side: 'right' });
                          }}
                          className="rounded bg-emerald-500 px-2 py-0.5 text-[10px] font-bold text-zinc-950 hover:bg-emerald-400"
                        >
                          Right
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ==================== 8. FARKLE ====================
  if (board.kind === 'farkle') {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center overflow-y-auto p-4">
        {renderScoreHeader()}
        <div className="w-full max-w-xl rounded-2xl border border-white/10 bg-[#111115]/95 p-6 text-center space-y-5">
          <div className="text-xs uppercase tracking-wider text-zinc-400">
            Target: {board.targetScore} pts • Unbanked Turn Score:{' '}
            <strong className="text-amber-300 text-base">{board.turnScore}</strong>
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            {(board.dice.length > 0 ? board.dice : [1, 2, 3, 4, 5, 6]).map((d, i) => (
              <div
                key={i}
                className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/15 bg-zinc-900 text-2xl font-black text-white shadow"
              >
                {d}
              </div>
            ))}
          </div>
          <div className="text-sm text-zinc-300">{board.lastEvent}</div>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              disabled={!isMyTurn}
              onClick={() => {
                sfx.playDice();
                room.send('roll');
              }}
              className="rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-bold text-white hover:bg-indigo-400 disabled:opacity-40"
            >
              Roll 6 Dice
            </button>
            <button
              type="button"
              disabled={!isMyTurn || board.turnScore <= 0}
              onClick={() => {
                sfx.playCapture();
                room.send('action', { type: 'bank' });
              }}
              className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              Bank +{board.turnScore}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 9. RPSLS ====================
  if (board.kind === 'rpsls') {
    const throws = ['rock', 'paper', 'scissors', 'lizard', 'spock'];
    return (
      <div className="flex h-full w-full flex-col items-center justify-center overflow-y-auto p-4">
        {renderScoreHeader()}
        <div className="w-full max-w-xl rounded-2xl border border-white/10 bg-[#111115]/95 p-6 text-center space-y-5">
          <div className="text-sm font-semibold text-amber-300">{board.lastOutcome}</div>
          <div className="flex flex-wrap justify-center gap-2.5">
            {throws.map((t) => (
              <button
                key={t}
                type="button"
                disabled={status !== 'playing'}
                onClick={() => {
                  sfx.playClick();
                  room.send('action', { choice: t });
                }}
                className="rounded-xl border border-white/15 bg-zinc-900 px-4 py-3 text-sm font-bold capitalize text-white hover:border-indigo-400 hover:bg-indigo-500/20 disabled:opacity-40"
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ==================== 10. SPECTRUM GUESS ====================
  const isClueGiver = board.clueGiverSeat === mySeat;
  return (
    <div className="flex h-full w-full flex-col items-center justify-center overflow-y-auto p-4">
      {renderScoreHeader()}
      <div className="w-full max-w-xl rounded-2xl border border-white/10 bg-[#111115]/95 p-6 space-y-5">
        <div className="flex items-center justify-between text-sm font-bold">
          <span className="text-sky-300">{board.leftLabel}</span>
          <span className="text-xs text-zinc-500">Round {board.round}/{board.maxRounds}</span>
          <span className="text-rose-300">{board.rightLabel}</span>
        </div>

        <div className="relative h-6 w-full rounded-full bg-gradient-to-r from-sky-500/40 via-zinc-800 to-rose-500/40 border border-white/10">
          {(isClueGiver || board.phase === 'reveal') && (
            <div
              className="absolute top-0 bottom-0 w-2 -ml-1 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.9)]"
              style={{ left: `${board.targetValue}%` }}
            />
          )}
        </div>

        {board.phase === 'clue' && isClueGiver && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!spectrumClue.trim()) return;
              sfx.playMove();
              room.send('action', { clue: spectrumClue.trim() });
              setSpectrumClue('');
            }}
            className="flex gap-2"
          >
            <input
              value={spectrumClue}
              onChange={(e) => setSpectrumClue(e.target.value)}
              placeholder={`Give a clue for ${board.targetValue}/100...`}
              className="flex-1 rounded-xl border border-white/15 bg-zinc-900 px-3 py-2 text-sm text-white"
            />
            <button type="submit" className="rounded-xl bg-indigo-500 px-4 py-2 text-sm font-bold text-white">
              Send Clue
            </button>
          </form>
        )}

        {board.phase === 'guess' && (
          <div className="space-y-3 text-center">
            <div className="text-sm text-zinc-300">
              Clue: <strong className="text-amber-300">{board.clue}</strong>
            </div>
            {!isClueGiver && (
              <>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={spectrumGuess}
                  onChange={(e) => setSpectrumGuess(Number(e.target.value))}
                  className="w-full accent-indigo-400"
                />
                <button
                  type="button"
                  onClick={() => {
                    sfx.playMove();
                    room.send('action', { guess: spectrumGuess });
                  }}
                  className="rounded-xl bg-emerald-500 px-5 py-2 text-sm font-bold text-zinc-950"
                >
                  Lock Guess ({spectrumGuess})
                </button>
              </>
            )}
          </div>
        )}

        {board.phase === 'reveal' && (
          <div className="text-center space-y-3">
            <div className="text-sm text-emerald-300">Target was {board.targetValue}/100!</div>
            <button
              type="button"
              onClick={() => {
                sfx.playClick();
                room.send('action', { type: 'next' });
              }}
              className="rounded-xl bg-indigo-500 px-5 py-2 text-sm font-bold text-white"
            >
              Next Round
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

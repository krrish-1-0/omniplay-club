import { useEffect, useMemo, useRef, useState } from 'react';
import { Dices, Star, Trophy } from 'lucide-react';
import * as sfx from '../services/audio';
import { extractPlayers, safeJsonParse, type GameViewProps } from './types';

interface LudoToken {
  seat: number;
  tokenIndex: number;
  progress: number;
  trackPos: number;
}

const SEAT_PALETTE = [
  { hex: '#EF4444', light: '#FCA5A5', name: 'Red' },
  { hex: '#3B82F6', light: '#93C5FD', name: 'Blue' },
  { hex: '#22C55E', light: '#86EFAC', name: 'Green' },
  { hex: '#F59E0B', light: '#FCD34D', name: 'Amber' },
  { hex: '#A855F7', light: '#D8B4FE', name: 'Purple' },
  { hex: '#06B6D4', light: '#67E8F9', name: 'Cyan' },
  { hex: '#EC4899', light: '#F9A8D4', name: 'Pink' },
  { hex: '#F97316', light: '#FDBA74', name: 'Orange' },
];

const SNAKES_AND_LADDERS: Record<number, number> = {
  // Ladders
  4: 14,
  9: 31,
  20: 38,
  28: 84,
  40: 59,
  51: 67,
  63: 81,
  71: 91,
  // Snakes
  17: 7,
  54: 34,
  62: 19,
  64: 60,
  87: 24,
  93: 73,
  95: 75,
  99: 78,
};

// Classic 4P 15x15 Ludo 52-square clockwise outer track [row, col]
const LUDO_4P_TRACK: [number, number][] = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7], [0, 8],
  [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14], [8, 14],
  [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7], [14, 6],
  [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0], [6, 0],
];

// Home stretch coordinates for each of the 4 seats (length 6)
const LUDO_4P_HOME_STRETCH: Record<number, [number, number][]> = {
  0: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6]],
  1: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]],
  2: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 8]],
  3: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7], [8, 7]],
};

// Yard token resting slots [row, col] for each seat's 4 tokens
const LUDO_4P_YARDS: Record<number, [number, number][]> = {
  0: [[1.6, 1.6], [1.6, 3.4], [3.4, 1.6], [3.4, 3.4]],
  1: [[1.6, 10.6], [1.6, 12.4], [3.4, 10.6], [3.4, 12.4]],
  2: [[10.6, 10.6], [10.6, 12.4], [12.4, 10.6], [12.4, 12.4]],
  3: [[10.6, 1.6], [10.6, 3.4], [12.4, 1.6], [12.4, 3.4]],
};

const LUDO_4P_FINISH: Record<number, [number, number]> = {
  0: [7, 6.4],
  1: [6.4, 7],
  2: [7, 7.6],
  3: [7.6, 7],
};

function DiceSvg({ value, rolling }: { value: number; rolling: boolean }) {
  const pipMap: Record<number, [number, number][]> = {
    1: [[24, 24]],
    2: [[14, 14], [34, 34]],
    3: [[14, 14], [24, 24], [34, 34]],
    4: [[14, 14], [34, 14], [14, 34], [34, 34]],
    5: [[14, 14], [34, 14], [24, 24], [14, 34], [34, 34]],
    6: [[14, 12], [34, 12], [14, 24], [34, 24], [14, 36], [34, 36]],
  };
  const pips = pipMap[value] ?? [];

  return (
    <svg
      viewBox="0 0 48 48"
      className={`h-12 w-12 shrink-0 transition-transform duration-200 ${
        rolling ? 'animate-spin' : ''
      }`}
    >
      <rect
        x="3"
        y="3"
        width="42"
        height="42"
        rx="10"
        fill="#F8FAFC"
        stroke="#CBD5E1"
        strokeWidth="2.5"
      />
      {pips.length > 0 ? (
        pips.map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r="4" fill="#0F172A" />
        ))
      ) : (
        <text
          x="24"
          y="29"
          textAnchor="middle"
          fontSize="16"
          fontWeight="700"
          fill="#64748B"
        >
          ?
        </text>
      )}
    </svg>
  );
}

function snakeSquareToXY(square: number): { x: number; y: number } {
  const clamped = Math.max(1, Math.min(100, square));
  const zero = clamped - 1;
  const rowFromBottom = Math.floor(zero / 10);
  const colInRow = zero % 10;
  const col = rowFromBottom % 2 === 0 ? colInRow : 9 - colInRow;
  const row = 9 - rowFromBottom;
  return { x: col * 50 + 25, y: row * 50 + 25 };
}

export default function LudoView({ room, state, sessionId, game }: GameViewProps) {
  const variant = typeof state.variant === 'string' ? state.variant : game.variant;
  const playerCount = typeof state.playerCount === 'number' ? state.playerCount : 4;
  const turnSeat = typeof state.turnSeat === 'number' ? state.turnSeat : 0;
  const diceValue = typeof state.diceValue === 'number' ? state.diceValue : 0;
  const canRoll = Boolean(state.canRoll);
  const status = typeof state.status === 'string' ? state.status : 'waiting';
  const winner = typeof state.winner === 'string' ? state.winner : '';

  const tokens = useMemo(
    () => safeJsonParse<LudoToken[]>(state.tokensJson, []),
    [state.tokensJson],
  );
  const players = useMemo(() => extractPlayers(state.players), [state.players]);

  const isSnakes = variant === 'snakes_ladders';
  const trackLen = playerCount * 13;
  const goal = trackLen + 6;

  const myPlayer = players.find((p) => p.sessionId === sessionId);
  const mySeat = myPlayer?.seat ?? -1;
  const isMyTurn = status === 'playing' && mySeat === turnSeat;

  const [rollingAnim, setRollingAnim] = useState<boolean>(false);
  const prevDiceRef = useRef<number>(diceValue);
  const prevWinnerRef = useRef<string>(winner);

  useEffect(() => {
    if (diceValue > 0 && diceValue !== prevDiceRef.current) {
      setRollingAnim(true);
      const t = setTimeout(() => setRollingAnim(false), 320);
      prevDiceRef.current = diceValue;
      return () => clearTimeout(t);
    }
    prevDiceRef.current = diceValue;
    return undefined;
  }, [diceValue]);

  useEffect(() => {
    if (winner && winner !== prevWinnerRef.current) {
      sfx.playWin();
    }
    prevWinnerRef.current = winner;
  }, [winner]);

  const safeSquares = useMemo(() => {
    const set = new Set<number>();
    for (let s = 0; s < playerCount; s += 1) {
      set.add(s * 13);
      set.add((s * 13 + 8) % trackLen);
    }
    return set;
  }, [playerCount, trackLen]);

  const movableTokenKeys = useMemo(() => {
    const set = new Set<string>();
    if (!isMyTurn || canRoll || isSnakes || diceValue <= 0) return set;
    for (const tok of tokens) {
      if (tok.seat !== mySeat) continue;
      const movable =
        tok.progress === -1
          ? diceValue === 6
          : tok.progress < goal && tok.progress + diceValue <= goal;
      if (movable) {
        set.add(`${tok.seat}-${tok.tokenIndex}`);
      }
    }
    return set;
  }, [isMyTurn, canRoll, isSnakes, diceValue, tokens, mySeat, goal]);

  const handleRoll = () => {
    if (!isMyTurn || !canRoll) return;
    sfx.playDice();
    setRollingAnim(true);
    setTimeout(() => setRollingAnim(false), 320);
    room.send('roll');
  };

  const handleMoveToken = (tokenIndex: number) => {
    if (!isMyTurn || canRoll || isSnakes) return;
    if (!movableTokenKeys.has(`${mySeat}-${tokenIndex}`)) return;
    sfx.playMove();
    room.send('move_token', { tokenIndex });
  };

  const activeTurnPlayer = players.find((p) => p.seat === turnSeat);

  // Compute SVG coordinates for 4P classic Ludo tokens
  const get4PTokenCoords = (tok: LudoToken): { x: number; y: number } => {
    const cellSize = 40;
    if (tok.progress === -1) {
      const slot = LUDO_4P_YARDS[tok.seat]?.[tok.tokenIndex] ?? [2, 2];
      return { x: slot[1] * cellSize + 20, y: slot[0] * cellSize + 20 };
    }
    if (tok.progress >= goal) {
      const fin = LUDO_4P_FINISH[tok.seat] ?? [7, 7];
      return { x: fin[1] * cellSize + 20, y: fin[0] * cellSize + 20 };
    }
    if (tok.progress >= trackLen) {
      const stretchIdx = Math.min(5, tok.progress - trackLen);
      const pos = LUDO_4P_HOME_STRETCH[tok.seat]?.[stretchIdx] ?? [7, 7];
      return { x: pos[1] * cellSize + 20, y: pos[0] * cellSize + 20 };
    }
    const pos = LUDO_4P_TRACK[tok.trackPos % 52] ?? [6, 1];
    return { x: pos[1] * cellSize + 20, y: pos[0] * cellSize + 20 };
  };

  // Compute SVG coordinates for 6P/8P circular radial Ludo board
  const getRadialTokenCoords = (tok: LudoToken): { x: number; y: number } => {
    const cx = 300;
    const cy = 300;
    const outerR = 235;
    const seatAngle = (tok.seat / playerCount) * Math.PI * 2 - Math.PI / 2;

    if (tok.progress === -1) {
      const yardR = 272;
      const spread = (tok.tokenIndex - 1.5) * 0.08;
      return {
        x: cx + Math.cos(seatAngle + spread) * yardR,
        y: cy + Math.sin(seatAngle + spread) * yardR,
      };
    }
    if (tok.progress >= goal) {
      return {
        x: cx + Math.cos(seatAngle) * 26,
        y: cy + Math.sin(seatAngle) * 26,
      };
    }
    if (tok.progress >= trackLen) {
      const step = tok.progress - trackLen; // 0..5
      const r = outerR - 30 - step * 28;
      return {
        x: cx + Math.cos(seatAngle) * r,
        y: cy + Math.sin(seatAngle) * r,
      };
    }
    const angle = (tok.trackPos / trackLen) * Math.PI * 2 - Math.PI / 2;
    return {
      x: cx + Math.cos(angle) * outerR,
      y: cy + Math.sin(angle) * outerR,
    };
  };

  return (
    <div className="flex h-full w-full flex-col gap-4 lg:flex-row lg:items-start lg:justify-center">
      {/* Board Area */}
      <div className="flex flex-1 flex-col items-center gap-3">
        {/* Turn & Status Header */}
        <div className="flex w-full max-w-[600px] items-center justify-between rounded-xl border border-white/[0.08] bg-[#111115] px-4 py-2.5">
          <div className="flex items-center gap-2.5 text-sm">
            {status === 'gameover' ? (
              <>
                <Trophy className="h-4 w-4 text-amber-400" />
                <span className="font-semibold text-amber-300">{winner} Wins!</span>
              </>
            ) : status === 'waiting' ? (
              <>
                <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
                <span className="text-zinc-300">Waiting for at least 2 players…</span>
              </>
            ) : (
              <>
                <span
                  className="h-3.5 w-3.5 rounded-full ring-2 ring-white/25"
                  style={{
                    backgroundColor:
                      activeTurnPlayer?.color ??
                      SEAT_PALETTE[turnSeat % SEAT_PALETTE.length].hex,
                  }}
                />
                <span className="font-medium text-zinc-100">
                  {activeTurnPlayer?.nickname ?? `Seat ${turnSeat + 1}`}&apos;s Turn
                </span>
                {isMyTurn && (
                  <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                    {canRoll ? 'Roll Dice' : 'Pick Token'}
                  </span>
                )}
              </>
            )}
          </div>
          <span className="text-xs text-zinc-400">
            {isSnakes ? 'Snakes & Ladders' : `${playerCount}P Board`}
          </span>
        </div>

        {/* SVG Interactive Board */}
        <div className="w-full max-w-[600px] overflow-hidden rounded-2xl border border-white/[0.1] bg-[#14141A] p-2 shadow-2xl">
          {isSnakes ? (
            <svg viewBox="0 0 500 500" className="h-auto w-full select-none rounded-xl">
              {/* 10x10 Grid */}
              {Array.from({ length: 100 }, (_, i) => {
                const sq = i + 1;
                const { x, y } = snakeSquareToXY(sq);
                const isAlt = (Math.floor(i / 10) + (i % 10)) % 2 === 0;
                const isLadderStart =
                  SNAKES_AND_LADDERS[sq] !== undefined && SNAKES_AND_LADDERS[sq] > sq;
                const isSnakeHead =
                  SNAKES_AND_LADDERS[sq] !== undefined && SNAKES_AND_LADDERS[sq] < sq;
                const fill =
                  sq === 100
                    ? '#F59E0B'
                    : isLadderStart
                      ? '#134E4A'
                      : isSnakeHead
                        ? '#4C1D24'
                        : isAlt
                          ? '#1E293B'
                          : '#0F172A';
                return (
                  <g key={sq}>
                    <rect
                      x={x - 25}
                      y={y - 25}
                      width="50"
                      height="50"
                      fill={fill}
                      stroke="#334155"
                      strokeWidth="1"
                    />
                    <text
                      x={x - 20}
                      y={y - 11}
                      fontSize="10"
                      fontWeight="600"
                      fill={sq === 100 ? '#0F172A' : '#94A3B8'}
                    >
                      {sq}
                    </text>
                  </g>
                );
              })}

              {/* Ladders & Snakes Overlay */}
              {Object.entries(SNAKES_AND_LADDERS).map(([fromStr, to]) => {
                const from = Number(fromStr);
                const p1 = snakeSquareToXY(from);
                const p2 = snakeSquareToXY(to);
                if (to > from) {
                  // Ladder
                  const dx = p2.x - p1.x;
                  const dy = p2.y - p1.y;
                  const len = Math.hypot(dx, dy) || 1;
                  const nx = (-dy / len) * 6;
                  const ny = (dx / len) * 6;
                  const steps = Math.max(3, Math.floor(len / 22));
                  return (
                    <g key={`lad-${from}`} opacity="0.9">
                      <line
                        x1={p1.x + nx}
                        y1={p1.y + ny}
                        x2={p2.x + nx}
                        y2={p2.y + ny}
                        stroke="#FBBF24"
                        strokeWidth="3"
                        strokeLinecap="round"
                      />
                      <line
                        x1={p1.x - nx}
                        y1={p1.y - ny}
                        x2={p2.x - nx}
                        y2={p2.y - ny}
                        stroke="#FBBF24"
                        strokeWidth="3"
                        strokeLinecap="round"
                      />
                      {Array.from({ length: steps }, (_, sIdx) => {
                        const t = (sIdx + 1) / (steps + 1);
                        const rx = p1.x + dx * t;
                        const ry = p1.y + dy * t;
                        return (
                          <line
                            key={sIdx}
                            x1={rx + nx}
                            y1={ry + ny}
                            x2={rx - nx}
                            y2={ry - ny}
                            stroke="#FDE68A"
                            strokeWidth="2"
                          />
                        );
                      })}
                    </g>
                  );
                }
                // Snake
                const mx = (p1.x + p2.x) / 2 + (p1.y > p2.y ? 26 : -26);
                const my = (p1.y + p2.y) / 2;
                return (
                  <g key={`snk-${from}`} opacity="0.9">
                    <path
                      d={`M ${p1.x} ${p1.y} Q ${mx} ${my} ${p2.x} ${p2.y}`}
                      fill="none"
                      stroke="#F43F5E"
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray="6 3"
                    />
                    <circle cx={p1.x} cy={p1.y} r="6" fill="#E11D48" stroke="#FFF" strokeWidth="1.5" />
                  </g>
                );
              })}

              {/* Snakes & Ladders Player Tokens */}
              {tokens.map((tok) => {
                const activePlayer = players.find((p) => p.seat === tok.seat);
                if (!activePlayer) return null;
                const base = snakeSquareToXY(tok.progress);
                const sameSquare = tokens.filter(
                  (t) => t.progress === tok.progress && players.some((p) => p.seat === t.seat),
                );
                const idxInSq = sameSquare.findIndex((t) => t.seat === tok.seat);
                const offsetX = sameSquare.length > 1 ? ((idxInSq % 2) - 0.5) * 16 : 0;
                const offsetY = sameSquare.length > 2 ? (Math.floor(idxInSq / 2) - 0.5) * 16 : 0;
                const color = activePlayer.color || SEAT_PALETTE[tok.seat % SEAT_PALETTE.length].hex;
                return (
                  <g
                    key={`snk-tok-${tok.seat}`}
                    transform={`translate(${base.x + offsetX}, ${base.y + offsetY})`}
                  >
                    <circle r="11" fill={color} stroke="#FFFFFF" strokeWidth="2.5" />
                    <text
                      y="4"
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="800"
                      fill="#FFFFFF"
                    >
                      {tok.seat + 1}
                    </text>
                  </g>
                );
              })}
            </svg>
          ) : playerCount === 4 ? (
            <svg viewBox="0 0 600 600" className="h-auto w-full select-none rounded-xl bg-[#0F172A]">
              {/* 4 Corner Yards */}
              {[
                { seat: 0, x: 0, y: 0 },
                { seat: 1, x: 360, y: 0 },
                { seat: 2, x: 360, y: 360 },
                { seat: 3, x: 0, y: 360 },
              ].map(({ seat, x, y }) => (
                <g key={`yard-${seat}`}>
                  <rect
                    x={x}
                    y={y}
                    width="240"
                    height="240"
                    fill={SEAT_PALETTE[seat].hex}
                    fillOpacity="0.22"
                    stroke={SEAT_PALETTE[seat].hex}
                    strokeWidth="2.5"
                  />
                  <rect
                    x={x + 28}
                    y={y + 28}
                    width="184"
                    height="184"
                    rx="18"
                    fill="#111827"
                    stroke={SEAT_PALETTE[seat].hex}
                    strokeOpacity="0.55"
                    strokeWidth="2"
                  />
                  {LUDO_4P_YARDS[seat].map(([r, c], idx) => (
                    <circle
                      key={idx}
                      cx={c * 40 + 20}
                      cy={r * 40 + 20}
                      r="16"
                      fill={SEAT_PALETTE[seat].hex}
                      fillOpacity="0.2"
                      stroke={SEAT_PALETTE[seat].hex}
                      strokeOpacity="0.6"
                      strokeWidth="1.5"
                    />
                  ))}
                </g>
              ))}

              {/* 52 Outer Track Squares */}
              {LUDO_4P_TRACK.map(([r, c], idx) => {
                const isSafe = safeSquares.has(idx);
                const startSeat = idx % 13 === 0 ? Math.floor(idx / 13) : -1;
                const fill =
                  startSeat >= 0
                    ? SEAT_PALETTE[startSeat].hex
                    : isSafe
                      ? '#1E293B'
                      : '#0F172A';
                return (
                  <g key={`trk-${idx}`}>
                    <rect
                      x={c * 40}
                      y={r * 40}
                      width="40"
                      height="40"
                      fill={fill}
                      fillOpacity={startSeat >= 0 ? 0.55 : 1}
                      stroke="#334155"
                      strokeWidth="1.2"
                    />
                    {isSafe && (
                      <text
                        x={c * 40 + 20}
                        y={r * 40 + 25}
                        textAnchor="middle"
                        fontSize="16"
                        fill={startSeat >= 0 ? '#FFFFFF' : '#FBBF24'}
                      >
                        ★
                      </text>
                    )}
                  </g>
                );
              })}

              {/* 4 Colored Home Stretches */}
              {[0, 1, 2, 3].map((seat) =>
                LUDO_4P_HOME_STRETCH[seat].slice(0, 5).map(([r, c], idx) => (
                  <rect
                    key={`hs-${seat}-${idx}`}
                    x={c * 40}
                    y={r * 40}
                    width="40"
                    height="40"
                    fill={SEAT_PALETTE[seat].hex}
                    fillOpacity="0.35"
                    stroke={SEAT_PALETTE[seat].hex}
                    strokeOpacity="0.7"
                    strokeWidth="1.2"
                  />
                )),
              )}

              {/* Center Home Triangles */}
              <polygon points="240,240 300,300 240,360" fill={SEAT_PALETTE[0].hex} fillOpacity="0.7" />
              <polygon points="240,240 360,240 300,300" fill={SEAT_PALETTE[1].hex} fillOpacity="0.7" />
              <polygon points="360,240 360,360 300,300" fill={SEAT_PALETTE[2].hex} fillOpacity="0.7" />
              <polygon points="240,360 360,360 300,300" fill={SEAT_PALETTE[3].hex} fillOpacity="0.7" />
              <rect
                x="240"
                y="240"
                width="120"
                height="120"
                fill="none"
                stroke="#475569"
                strokeWidth="2"
              />

              {/* Tokens */}
              {tokens.map((tok) => {
                const pos = get4PTokenCoords(tok);
                const key = `${tok.seat}-${tok.tokenIndex}`;
                const isMovable = movableTokenKeys.has(key);
                const color = SEAT_PALETTE[tok.seat % SEAT_PALETTE.length].hex;
                // Slight fan offset when multiple tokens share the same trackPos
                const stackSiblings =
                  tok.trackPos >= 0
                    ? tokens.filter((t) => t.trackPos === tok.trackPos)
                    : [];
                const stackIdx = stackSiblings.findIndex(
                  (t) => t.seat === tok.seat && t.tokenIndex === tok.tokenIndex,
                );
                const dx = stackSiblings.length > 1 ? ((stackIdx % 2) - 0.5) * 12 : 0;
                const dy = stackSiblings.length > 2 ? (Math.floor(stackIdx / 2) - 0.5) * 12 : 0;

                return (
                  <g
                    key={key}
                    transform={`translate(${pos.x + dx}, ${pos.y + dy})`}
                    onClick={() => handleMoveToken(tok.tokenIndex)}
                    className={isMovable ? 'cursor-pointer' : 'cursor-default'}
                  >
                    {isMovable && (
                      <circle
                        r="17"
                        fill="none"
                        stroke="#FDE047"
                        strokeWidth="3"
                        className="animate-pulse"
                      />
                    )}
                    <circle
                      r="12"
                      fill={color}
                      stroke={isMovable ? '#FFFFFF' : '#0F172A'}
                      strokeWidth="2.5"
                    />
                    <text
                      y="4"
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="800"
                      fill="#FFFFFF"
                    >
                      {tok.tokenIndex + 1}
                    </text>
                  </g>
                );
              })}
            </svg>
          ) : (
            /* Radial 6P / 8P Ludo Ring */
            <svg viewBox="0 0 600 600" className="h-auto w-full select-none rounded-xl bg-[#0F172A]">
              {/* Track Ring */}
              <circle
                cx="300"
                cy="300"
                r="235"
                fill="none"
                stroke="#1E293B"
                strokeWidth="28"
              />
              {Array.from({ length: trackLen }, (_, i) => {
                const angle = (i / trackLen) * Math.PI * 2 - Math.PI / 2;
                const x = 300 + Math.cos(angle) * 235;
                const y = 300 + Math.sin(angle) * 235;
                const isSafe = safeSquares.has(i);
                const startSeat = i % 13 === 0 ? Math.floor(i / 13) : -1;
                return (
                  <g key={`rad-${i}`}>
                    <circle
                      cx={x}
                      cy={y}
                      r={startSeat >= 0 ? 10 : 7}
                      fill={
                        startSeat >= 0
                          ? SEAT_PALETTE[startSeat % SEAT_PALETTE.length].hex
                          : isSafe
                            ? '#F59E0B'
                            : '#334155'
                      }
                      stroke="#0F172A"
                      strokeWidth="1.5"
                    />
                  </g>
                );
              })}

              {/* Home Spokes */}
              {Array.from({ length: playerCount }, (_, seat) => {
                const angle = (seat / playerCount) * Math.PI * 2 - Math.PI / 2;
                const x1 = 300 + Math.cos(angle) * 205;
                const y1 = 300 + Math.sin(angle) * 205;
                const x2 = 300 + Math.cos(angle) * 42;
                const y2 = 300 + Math.sin(angle) * 42;
                return (
                  <line
                    key={`spoke-${seat}`}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={SEAT_PALETTE[seat % SEAT_PALETTE.length].hex}
                    strokeOpacity="0.45"
                    strokeWidth="12"
                    strokeLinecap="round"
                  />
                );
              })}
              <circle cx="300" cy="300" r="40" fill="#1E293B" stroke="#475569" strokeWidth="2" />
              <text x="300" y="305" textAnchor="middle" fontSize="13" fontWeight="700" fill="#F8FAFC">
                HOME
              </text>

              {/* Radial Tokens */}
              {tokens.map((tok) => {
                const pos = getRadialTokenCoords(tok);
                const key = `${tok.seat}-${tok.tokenIndex}`;
                const isMovable = movableTokenKeys.has(key);
                const color = SEAT_PALETTE[tok.seat % SEAT_PALETTE.length].hex;
                return (
                  <g
                    key={key}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() => handleMoveToken(tok.tokenIndex)}
                    className={isMovable ? 'cursor-pointer' : 'cursor-default'}
                  >
                    {isMovable && (
                      <circle r="15" fill="none" stroke="#FDE047" strokeWidth="3" className="animate-pulse" />
                    )}
                    <circle r="10" fill={color} stroke="#FFFFFF" strokeWidth="2" />
                    <text y="3.5" textAnchor="middle" fontSize="9" fontWeight="800" fill="#FFFFFF">
                      {tok.tokenIndex + 1}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      </div>

      {/* Controls & Roster Sidebar */}
      <div className="flex w-full flex-col gap-3 lg:w-72">
        {/* Dice & Action Card */}
        <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-4">
          <div className="flex items-center justify-between gap-3">
            <DiceSvg value={diceValue} rolling={rollingAnim} />
            <div className="flex-1">
              <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Dice Roll
              </p>
              <p className="text-lg font-bold text-white">
                {diceValue > 0 ? `Rolled ${diceValue}` : 'Ready'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRoll}
            disabled={!isMyTurn || !canRoll}
            className={`mt-4 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all ${
              isMyTurn && canRoll
                ? 'bg-emerald-500 text-zinc-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 active:scale-[0.98]'
                : 'cursor-not-allowed bg-white/[0.05] text-zinc-500'
            }`}
          >
            <Dices className="h-4 w-4" />
            {isMyTurn && canRoll
              ? 'Roll Dice'
              : isMyTurn && !canRoll && !isSnakes
                ? 'Select a Token'
                : 'Waiting for Turn'}
          </button>

          {/* Quick Token Selection Pills when multiple tokens can move */}
          {movableTokenKeys.size > 0 && (
            <div className="mt-3 border-t border-white/[0.07] pt-3">
              <p className="mb-2 text-xs font-medium text-amber-300">
                Choose a highlighted token to move:
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {tokens
                  .filter((t) => movableTokenKeys.has(`${t.seat}-${t.tokenIndex}`))
                  .map((t) => (
                    <button
                      key={`pick-${t.tokenIndex}`}
                      type="button"
                      onClick={() => handleMoveToken(t.tokenIndex)}
                      className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-400/20"
                    >
                      Token #{t.tokenIndex + 1}{' '}
                      <span className="text-[10px] text-amber-300/80">
                        ({t.progress === -1 ? 'Yard' : `${t.progress}/${goal}`})
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>

        {/* Player Progress Roster */}
        <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Players
            </h3>
            {!isSnakes && (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-400">
                <Star className="h-3 w-3" /> Safe Tiles
              </span>
            )}
          </div>
          <div className="space-y-1.5">
            {players.map((p) => {
              const pTokens = tokens.filter((t) => t.seat === p.seat);
              const homeCount = pTokens.filter((t) => t.progress >= goal).length;
              const sqPos = pTokens[0]?.progress ?? 1;
              const active = status === 'playing' && turnSeat === p.seat;
              const palette = SEAT_PALETTE[p.seat % SEAT_PALETTE.length];
              return (
                <div
                  key={p.sessionId}
                  className={`flex items-center justify-between rounded-lg px-2.5 py-2 text-xs ${
                    active
                      ? 'bg-white/10 text-white ring-1 ring-white/20'
                      : 'bg-white/[0.02] text-zinc-300'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: p.color || palette.hex }}
                    />
                    <span className="truncate font-medium">
                      {p.nickname}
                      {p.sessionId === sessionId ? ' (You)' : ''}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                    {isSnakes ? `Sq ${sqPos}/100` : `${homeCount}/4 Home`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

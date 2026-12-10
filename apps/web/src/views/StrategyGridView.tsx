import { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, SkipForward, Skull, Trophy } from 'lucide-react';
import * as sfx from '../services/audio';
import { extractPlayers, safeJsonParse, type GameViewProps } from './types';

const MORRIS_EDGES: Array<[[number, number], [number, number]]> = [
  // Outer ring
  [[0, 0], [0, 3]], [[0, 3], [0, 6]], [[0, 6], [3, 6]], [[3, 6], [6, 6]],
  [[6, 6], [6, 3]], [[6, 3], [6, 0]], [[6, 0], [3, 0]], [[3, 0], [0, 0]],
  // Middle ring
  [[1, 1], [1, 3]], [[1, 3], [1, 5]], [[1, 5], [3, 5]], [[3, 5], [5, 5]],
  [[5, 5], [5, 3]], [[5, 3], [5, 1]], [[5, 1], [3, 1]], [[3, 1], [1, 1]],
  // Inner ring
  [[2, 2], [2, 3]], [[2, 3], [2, 4]], [[2, 4], [3, 4]], [[3, 4], [4, 4]],
  [[4, 4], [4, 3]], [[4, 3], [4, 2]], [[4, 2], [3, 2]], [[3, 2], [2, 2]],
  // Spokes
  [[0, 3], [1, 3]], [[1, 3], [2, 3]],
  [[6, 3], [5, 3]], [[5, 3], [4, 3]],
  [[3, 0], [3, 1]], [[3, 1], [3, 2]],
  [[3, 6], [3, 5]], [[3, 5], [3, 4]],
];

const MORRIS_NODES: [number, number][] = [
  [0, 0], [0, 3], [0, 6],
  [1, 1], [1, 3], [1, 5],
  [2, 2], [2, 3], [2, 4],
  [3, 0], [3, 1], [3, 2], [3, 4], [3, 5], [3, 6],
  [4, 2], [4, 3], [4, 4],
  [5, 1], [5, 3], [5, 5],
  [6, 0], [6, 3], [6, 6],
];

function computeReversiValid(grid: number[][], seat: number): Set<string> {
  const valid = new Set<string>();
  if (grid.length !== 8 || grid[0]?.length !== 8) return valid;
  const pVal = seat + 1;
  const opp = 3 - pVal;
  const dirs = [
    [-1, -1], [-1, 0], [-1, 1],
    [0, -1], [0, 1],
    [1, -1], [1, 0], [1, 1],
  ];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (grid[r][c] !== 0) continue;
      let ok = false;
      for (const [dr, dc] of dirs) {
        let nr = r + dr;
        let nc = c + dc;
        let seenOpp = false;
        while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && grid[nr][nc] === opp) {
          seenOpp = true;
          nr += dr;
          nc += dc;
        }
        if (seenOpp && nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && grid[nr][nc] === pVal) {
          ok = true;
          break;
        }
      }
      if (ok) valid.add(`${r},${c}`);
    }
  }
  return valid;
}

export default function StrategyGridView({ room, state, sessionId, game }: GameViewProps) {
  const variant = typeof state.variant === 'string' ? state.variant : game.variant;
  const rows = typeof state.rows === 'number' ? state.rows : 8;
  const cols = typeof state.cols === 'number' ? state.cols : 8;
  const turnSeat = typeof state.turnSeat === 'number' ? state.turnSeat : 0;
  const status = typeof state.status === 'string' ? state.status : 'waiting';
  const winner = typeof state.winner === 'string' ? state.winner : '';
  const lastCell = typeof state.lastCell === 'string' ? state.lastCell : '';

  const grid = useMemo(
    () => safeJsonParse<number[][]>(state.gridJson, []),
    [state.gridJson],
  );
  const scores = useMemo(
    () => safeJsonParse<Record<number, number>>(state.scoresJson, { 0: 0, 1: 0 }),
    [state.scoresJson],
  );
  const players = useMemo(() => extractPlayers(state.players), [state.players]);

  const myPlayer = players.find((p) => p.sessionId === sessionId);
  const mySeat = myPlayer?.seat ?? -1;
  const isMyTurn = status === 'playing' && mySeat === turnSeat;

  const isCheckers = variant === 'checkers_8x8' || variant === 'draughts_10x10';
  const isReversi = variant === 'reversi';
  const isConnect4 = variant === 'connect_four';
  const isStoneGrid =
    variant === 'gomoku' ||
    variant === 'pente' ||
    variant === 'go_9x9' ||
    variant === 'go_13x13';
  const isGo = variant === 'go_9x9' || variant === 'go_13x13';
  const isTTT = variant === 'tic_tac_toe' || variant === 'ultimate_ttt';
  const isHex = variant === 'hex_11x11';
  const isMorris = variant === 'nine_mens_morris';
  const isNim = variant === 'nim';
  const isChomp = variant === 'chomp';

  const [selected, setSelected] = useState<[number, number] | null>(null);
  const [hoverCell, setHoverCell] = useState<[number, number] | null>(null);
  const prevLastCellRef = useRef<string>(lastCell);
  const prevWinnerRef = useRef<string>(winner);

  useEffect(() => {
    setSelected(null);
  }, [turnSeat, status, variant]);

  useEffect(() => {
    if (lastCell && lastCell !== prevLastCellRef.current) {
      sfx.playMove();
    }
    prevLastCellRef.current = lastCell;
  }, [lastCell]);

  useEffect(() => {
    if (winner && winner !== prevWinnerRef.current) {
      sfx.playWin();
    }
    prevWinnerRef.current = winner;
  }, [winner]);

  const reversiValid = useMemo(
    () => (isReversi && isMyTurn ? computeReversiValid(grid, mySeat) : new Set<string>()),
    [isReversi, isMyTurn, grid, mySeat],
  );

  const handleCellAction = (r: number, c: number) => {
    if (!isMyTurn || mySeat < 0) return;

    if (isConnect4) {
      room.send('move', { col: c });
      return;
    }

    if (isCheckers) {
      const val = grid[r]?.[c] ?? 0;
      const ownVals = mySeat === 0 ? [1, 3] : [2, 4];
      if (ownVals.includes(val)) {
        setSelected([r, c]);
        sfx.playClick();
        return;
      }
      if (selected && val === 0) {
        room.send('move', {
          fromR: selected[0],
          fromC: selected[1],
          toR: r,
          toC: c,
        });
        setSelected(null);
      }
      return;
    }

    if (isMorris) {
      const val = grid[r]?.[c] ?? -1;
      const myVal = mySeat + 1;
      if (selected) {
        if (selected[0] === r && selected[1] === c) {
          setSelected(null);
          sfx.playClick();
          return;
        }
        if (val === 0) {
          room.send('move', {
            fromR: selected[0],
            fromC: selected[1],
            toR: r,
            toC: c,
            row: r,
            col: c,
          });
          setSelected(null);
          return;
        }
      }
      if (val === myVal) {
        setSelected([r, c]);
        sfx.playClick();
        return;
      }
      // Placement or mill-removal click
      room.send('move', { row: r, col: c });
      return;
    }

    // Direct placement / bite / take move
    room.send('move', { row: r, col: c });
  };

  const handlePass = () => {
    if (!isMyTurn) return;
    sfx.playClick();
    room.send('pass');
  };

  const activeTurnPlayer = players.find((p) => p.seat === turnSeat);
  const p0 = players.find((p) => p.seat === 0);
  const p1 = players.find((p) => p.seat === 1);

  return (
    <div className="flex h-full w-full flex-col items-center gap-4">
      {/* Top Score Pills & Turn Bar */}
      <div className="flex w-full max-w-[640px] flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#111115] px-4 py-2.5">
        <div className="flex items-center gap-2 text-sm">
          {status === 'gameover' ? (
            <>
              <Trophy className="h-4 w-4 text-amber-400" />
              <span className="font-semibold text-amber-300">
                {winner === 'draw' ? 'Draw Match' : `${winner} Wins!`}
              </span>
            </>
          ) : status === 'waiting' ? (
            <>
              <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
              <span className="text-zinc-300">Waiting for opponent…</span>
            </>
          ) : (
            <>
              <span
                className="h-3 w-3 rounded-full ring-2 ring-white/25"
                style={{ backgroundColor: turnSeat === 0 ? '#38BDF8' : '#F43F5E' }}
              />
              <span className="font-medium text-zinc-100">
                {activeTurnPlayer?.nickname ?? `Player ${turnSeat + 1}`}&apos;s Turn
              </span>
              {isMyTurn && (
                <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                  Your Turn
                </span>
              )}
            </>
          )}
        </div>

        {/* Live Score Pills + Pass Button */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/10 px-2.5 py-1 text-xs font-semibold text-sky-300">
            <span className="h-2 w-2 rounded-full bg-sky-400" />
            <span>{p0?.nickname ?? 'P1'}</span>
            <span className="font-mono text-white">{scores[0] ?? 0}</span>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-300">
            <span className="h-2 w-2 rounded-full bg-rose-400" />
            <span>{p1?.nickname ?? 'P2'}</span>
            <span className="font-mono text-white">{scores[1] ?? 0}</span>
          </div>
          {isGo && isMyTurn && (
            <button
              type="button"
              onClick={handlePass}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
            >
              <SkipForward className="h-3.5 w-3.5" />
              Pass
            </button>
          )}
        </div>
      </div>

      {/* Adaptive Board Renderer */}
      <div className="flex w-full max-w-[640px] flex-1 items-center justify-center">
        {isHex ? (
          /* Rhombic SVG Hex 11x11 Board */
          <div className="w-full overflow-x-auto rounded-2xl border border-white/[0.1] bg-[#11131A] p-3 shadow-2xl">
            <svg viewBox="0 0 640 420" className="h-auto w-full select-none">
              {/* Top/Bottom Rails (Seat 0 - Sky) */}
              <line x1="45" y1="22" x2="435" y2="22" stroke="#38BDF8" strokeWidth="5" strokeLinecap="round" />
              <line x1="205" y1="396" x2="595" y2="396" stroke="#38BDF8" strokeWidth="5" strokeLinecap="round" />
              {/* Left/Right Rails (Seat 1 - Rose) */}
              <line x1="30" y1="38" x2="188" y2="380" stroke="#F43F5E" strokeWidth="5" strokeLinecap="round" />
              <line x1="452" y1="38" x2="610" y2="380" stroke="#F43F5E" strokeWidth="5" strokeLinecap="round" />

              {grid.map((rowArr, r) =>
                rowArr.map((val, c) => {
                  const hexR = 17;
                  const dx = 35;
                  const dy = 31;
                  const cx = 56 + c * dx + r * (dx / 2);
                  const cy = 50 + r * dy;
                  const pts = Array.from({ length: 6 }, (_, i) => {
                    const ang = (Math.PI / 3) * i - Math.PI / 6;
                    return `${cx + hexR * Math.cos(ang)},${cy + hexR * Math.sin(ang)}`;
                  }).join(' ');
                  const isLast = lastCell === `${r},${c}`;
                  const fill =
                    val === 1 ? '#38BDF8' : val === 2 ? '#F43F5E' : '#1E293B';
                  return (
                    <polygon
                      key={`${r}-${c}`}
                      points={pts}
                      fill={fill}
                      stroke={isLast ? '#FDE047' : '#334155'}
                      strokeWidth={isLast ? 2.5 : 1.3}
                      onClick={() => handleCellAction(r, c)}
                      className={
                        isMyTurn && val === 0
                          ? 'cursor-pointer hover:brightness-125'
                          : 'cursor-default'
                      }
                    />
                  );
                }),
              )}
            </svg>
          </div>
        ) : isMorris ? (
          /* Nine Men's Morris SVG Concentric Board */
          <div className="w-full max-w-[520px] rounded-2xl border border-white/[0.1] bg-[#161310] p-4 shadow-2xl">
            <svg viewBox="0 0 420 420" className="h-auto w-full select-none">
              {MORRIS_EDGES.map(([[r1, c1], [r2, c2]], i) => (
                <line
                  key={i}
                  x1={c1 * 60 + 30}
                  y1={r1 * 60 + 30}
                  x2={c2 * 60 + 30}
                  y2={r2 * 60 + 30}
                  stroke="#A88B68"
                  strokeWidth="3.5"
                />
              ))}
              {MORRIS_NODES.map(([r, c]) => {
                const val = grid[r]?.[c] ?? 0;
                const isSel = selected?.[0] === r && selected?.[1] === c;
                const isLast = lastCell === `${r},${c}`;
                const cx = c * 60 + 30;
                const cy = r * 60 + 30;
                return (
                  <g
                    key={`${r}-${c}`}
                    onClick={() => handleCellAction(r, c)}
                    className={isMyTurn ? 'cursor-pointer' : 'cursor-default'}
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={val === 0 ? 11 : 18}
                      fill={
                        val === 1 ? '#38BDF8' : val === 2 ? '#F43F5E' : '#29221C'
                      }
                      stroke={isSel ? '#FDE047' : isLast ? '#FBBF24' : '#D6B892'}
                      strokeWidth={isSel ? 3.5 : 2}
                    />
                  </g>
                );
              })}
            </svg>
          </div>
        ) : isStoneGrid ? (
          /* Kaya-Wood Intersection Grid for Go / Gomoku / Pente */
          <div className="w-full max-w-[580px] rounded-2xl border border-amber-900/50 bg-[#D7A86E] p-3 shadow-2xl">
            <svg
              viewBox={`0 0 ${cols * 40} ${rows * 40}`}
              className="h-auto w-full select-none"
            >
              {/* Grid Lines */}
              {Array.from({ length: rows }, (_, r) => (
                <line
                  key={`h-${r}`}
                  x1={20}
                  y1={r * 40 + 20}
                  x2={(cols - 1) * 40 + 20}
                  y2={r * 40 + 20}
                  stroke="#5C3D1E"
                  strokeWidth="1.5"
                />
              ))}
              {Array.from({ length: cols }, (_, c) => (
                <line
                  key={`v-${c}`}
                  x1={c * 40 + 20}
                  y1={20}
                  x2={c * 40 + 20}
                  y2={(rows - 1) * 40 + 20}
                  stroke="#5C3D1E"
                  strokeWidth="1.5"
                />
              ))}

              {/* Center Hoshi Star Point */}
              <circle
                cx={Math.floor(cols / 2) * 40 + 20}
                cy={Math.floor(rows / 2) * 40 + 20}
                r="4"
                fill="#5C3D1E"
              />

              {/* Intersections & Stones */}
              {grid.map((rowArr, r) =>
                rowArr.map((val, c) => {
                  const cx = c * 40 + 20;
                  const cy = r * 40 + 20;
                  const isLast = lastCell === `${r},${c}`;
                  return (
                    <g
                      key={`${r}-${c}`}
                      onClick={() => handleCellAction(r, c)}
                      className={
                        isMyTurn && val === 0 ? 'cursor-pointer' : 'cursor-default'
                      }
                    >
                      <rect
                        x={cx - 19}
                        y={cy - 19}
                        width="38"
                        height="38"
                        fill="transparent"
                      />
                      {val === 1 && (
                        <circle
                          cx={cx}
                          cy={cy}
                          r="16"
                          fill="#111827"
                          stroke={isLast ? '#FDE047' : '#374151'}
                          strokeWidth={isLast ? 3 : 1.5}
                        />
                      )}
                      {val === 2 && (
                        <circle
                          cx={cx}
                          cy={cy}
                          r="16"
                          fill="#F8FAFC"
                          stroke={isLast ? '#F59E0B' : '#94A3B8'}
                          strokeWidth={isLast ? 3 : 1.5}
                        />
                      )}
                    </g>
                  );
                }),
              )}
            </svg>
          </div>
        ) : isConnect4 ? (
          /* Cobalt Slotted Connect Four Frame */
          <div className="w-full max-w-[540px] rounded-2xl border-2 border-blue-500/40 bg-[#1D4ED8] p-3 shadow-2xl">
            <div
              className="grid gap-2"
              style={{
                gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              }}
            >
              {grid.map((rowArr, r) =>
                rowArr.map((val, c) => {
                  const isHoveredCol = isMyTurn && hoverCell?.[1] === c;
                  const isLast = lastCell === `${r},${c}`;
                  return (
                    <button
                      key={`${r}-${c}`}
                      type="button"
                      onMouseEnter={() => setHoverCell([r, c])}
                      onMouseLeave={() => setHoverCell(null)}
                      onClick={() => handleCellAction(r, c)}
                      disabled={!isMyTurn}
                      className={`aspect-square rounded-full border-2 transition-all ${
                        val === 1
                          ? 'border-rose-300 bg-rose-500 shadow-inner'
                          : val === 2
                            ? 'border-amber-200 bg-amber-400 shadow-inner'
                            : isHoveredCol
                              ? 'border-blue-300/60 bg-[#0B1633]'
                              : 'border-blue-900/70 bg-[#090D1A]'
                      } ${isLast ? 'ring-2 ring-white' : ''}`}
                    />
                  );
                }),
              )}
            </div>
          </div>
        ) : isNim ? (
          /* Nim 4-Heap Rows */
          <div className="w-full max-w-[520px] space-y-3 rounded-2xl border border-white/[0.1] bg-[#111115] p-5 shadow-2xl">
            <p className="text-center text-xs text-zinc-400">
              Click any stone to remove it and all stones to its right in that row. Take the last stone to win!
            </p>
            {grid.map((rowArr, r) => (
              <div key={r} className="flex items-center justify-center gap-2.5 py-1">
                {rowArr.map((val, c) => {
                  if (val === -1) return null;
                  const willTake =
                    isMyTurn && hoverCell !== null && hoverCell[0] === r && c >= hoverCell[1];
                  return (
                    <button
                      key={`${r}-${c}`}
                      type="button"
                      onMouseEnter={() => setHoverCell([r, c])}
                      onMouseLeave={() => setHoverCell(null)}
                      onClick={() => handleCellAction(r, c)}
                      disabled={!isMyTurn}
                      className={`h-11 w-11 rounded-full border-2 transition-all ${
                        willTake
                          ? 'scale-95 border-rose-400 bg-rose-500/70'
                          : 'border-amber-300/60 bg-amber-400/80 hover:bg-amber-300'
                      }`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        ) : isChomp ? (
          /* Chomp Chocolate Bar Grid */
          <div className="w-full max-w-[540px] rounded-2xl border border-amber-900/50 bg-[#1B130E] p-4 shadow-2xl">
            <p className="mb-3 text-center text-xs text-amber-200/80">
              Click a square to chomp it and everything below/right. Avoid the poison top-left square!
            </p>
            <div
              className="grid gap-1.5"
              style={{
                gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              }}
            >
              {grid.map((rowArr, r) =>
                rowArr.map((val, c) => {
                  const eaten = val === -1;
                  const isPoison = r === 0 && c === 0;
                  const willChomp =
                    !eaten &&
                    isMyTurn &&
                    hoverCell !== null &&
                    r >= hoverCell[0] &&
                    c >= hoverCell[1];
                  return (
                    <button
                      key={`${r}-${c}`}
                      type="button"
                      onMouseEnter={() => setHoverCell([r, c])}
                      onMouseLeave={() => setHoverCell(null)}
                      onClick={() => handleCellAction(r, c)}
                      disabled={eaten || !isMyTurn}
                      className={`flex aspect-square items-center justify-center rounded-lg border transition-all ${
                        eaten
                          ? 'border-transparent bg-transparent'
                          : isPoison
                            ? 'border-emerald-400 bg-emerald-900/70 text-emerald-300'
                            : willChomp
                              ? 'border-rose-400 bg-rose-700/70'
                              : 'border-amber-700/70 bg-[#5C3A21] hover:brightness-110'
                      }`}
                    >
                      {!eaten && isPoison && <Skull className="h-5 w-5" />}
                    </button>
                  );
                }),
              )}
            </div>
          </div>
        ) : (
          /* Checkers / Draughts / Reversi / TTT / Ultimate TTT / Generic Grid */
          <div
            className={`grid aspect-square w-full max-w-[560px] overflow-hidden rounded-2xl border-2 shadow-2xl ${
              isReversi
                ? 'border-emerald-700/60 bg-emerald-900'
                : 'border-white/[0.12] bg-[#111115]'
            }`}
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
            }}
          >
            {grid.map((rowArr, r) =>
              rowArr.map((val, c) => {
                const isDark = (r + c) % 2 === 1;
                const isSelected = selected?.[0] === r && selected?.[1] === c;
                const isLast = lastCell === `${r},${c}`;
                const isReversiHint = reversiValid.has(`${r},${c}`);

                // Ultimate TTT 3x3 macro border helpers
                const thickRight =
                  variant === 'ultimate_ttt' && (c === 2 || c === 5)
                    ? 'border-r-2 border-r-sky-400/50'
                    : '';
                const thickBottom =
                  variant === 'ultimate_ttt' && (r === 2 || r === 5)
                    ? 'border-b-2 border-b-sky-400/50'
                    : '';

                let bgClass = 'bg-[#151822]';
                if (isCheckers) {
                  bgClass = isDark ? 'bg-[#7C5233]' : 'bg-[#EAD7B7]';
                } else if (isReversi) {
                  bgClass = 'bg-[#0F6E43] border border-emerald-950/60';
                } else {
                  bgClass = 'bg-[#14161F] border border-white/[0.08]';
                }

                return (
                  <button
                    key={`${r}-${c}`}
                    type="button"
                    onClick={() => handleCellAction(r, c)}
                    disabled={!isMyTurn}
                    className={`relative flex items-center justify-center transition-colors ${bgClass} ${thickRight} ${thickBottom} ${
                      isSelected ? 'ring-inset ring-[3px] ring-amber-400' : ''
                    } ${isLast && !isSelected ? 'ring-inset ring-2 ring-amber-300/70' : ''} ${
                      isMyTurn ? 'cursor-pointer hover:brightness-110' : 'cursor-default'
                    }`}
                  >
                    {/* Reversi Valid Move Dot */}
                    {isReversiHint && (
                      <span className="h-3 w-3 rounded-full bg-white/35" />
                    )}

                    {/* Checkers / Draughts Pieces */}
                    {isCheckers && val > 0 && (
                      <span
                        className={`flex h-[76%] w-[76%] items-center justify-center rounded-full border-2 shadow-md ${
                          val === 1 || val === 3
                            ? 'border-sky-200 bg-sky-500 text-white'
                            : 'border-rose-200 bg-rose-600 text-white'
                        }`}
                      >
                        {(val === 3 || val === 4) && <Crown className="h-4 w-4" />}
                      </span>
                    )}

                    {/* Reversi Discs */}
                    {isReversi && val > 0 && (
                      <span
                        className={`h-[78%] w-[78%] rounded-full border-2 shadow-md transition-transform ${
                          val === 1
                            ? 'border-zinc-700 bg-zinc-950'
                            : 'border-zinc-300 bg-zinc-50'
                        }`}
                      />
                    )}

                    {/* Tic-Tac-Toe / Ultimate TTT Marks */}
                    {isTTT && val === 1 && (
                      <span
                        className={`font-black text-sky-400 ${
                          variant === 'ultimate_ttt' ? 'text-xl sm:text-2xl' : 'text-5xl sm:text-6xl'
                        }`}
                      >
                        X
                      </span>
                    )}
                    {isTTT && val === 2 && (
                      <span
                        className={`font-black text-rose-400 ${
                          variant === 'ultimate_ttt' ? 'text-xl sm:text-2xl' : 'text-5xl sm:text-6xl'
                        }`}
                      >
                        O
                      </span>
                    )}

                    {/* Fallback Generic Token */}
                    {!isCheckers && !isReversi && !isTTT && val > 0 && (
                      <span
                        className={`h-[68%] w-[68%] rounded-full ${
                          val === 1 ? 'bg-sky-400' : 'bg-rose-500'
                        }`}
                      />
                    )}
                  </button>
                );
              }),
            )}
          </div>
        )}
      </div>
    </div>
  );
}

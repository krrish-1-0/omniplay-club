import { useEffect, useMemo, useRef, useState } from 'react';
import type { Room } from 'colyseus.js';
import type { GameDefinition } from '@omniplay/shared';
import {
  Crosshair,
  Flag,
  RotateCcw,
  Shield,
  Shuffle,
  Sparkles,
  Target,
  Trophy,
  Bomb,
  CheckCircle2,
  Trash2,
} from 'lucide-react';
import * as sfx from '../services/audio';

interface PlayerEntry {
  sessionId: string;
  nickname: string;
  color: string;
  ready: boolean;
  score: number;
  isBot: boolean;
  seat: number;
}

interface MastermindGuess {
  seat: number;
  guess: string[];
  black: number;
  white: number;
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
          nickname: String(p.nickname ?? 'Commander'),
          color: String(p.color ?? '#38BDF8'),
          ready: Boolean(p.ready),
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
          nickname: String(p.nickname ?? 'Commander'),
          color: String(p.color ?? '#38BDF8'),
          ready: Boolean(p.ready),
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

const COL_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

const MASTERMIND_PALETTE: Array<{ code: string; name: string; bg: string; ring: string }> = [
  { code: 'R', name: 'Crimson', bg: 'bg-rose-500', ring: 'ring-rose-400/60' },
  { code: 'G', name: 'Emerald', bg: 'bg-emerald-500', ring: 'ring-emerald-400/60' },
  { code: 'B', name: 'Cobalt', bg: 'bg-sky-500', ring: 'ring-sky-400/60' },
  { code: 'Y', name: 'Amber', bg: 'bg-amber-400', ring: 'ring-amber-300/60' },
  { code: 'P', name: 'Violet', bg: 'bg-violet-500', ring: 'ring-violet-400/60' },
  { code: 'O', name: 'Tangerine', bg: 'bg-orange-500', ring: 'ring-orange-400/60' },
];

const MINE_NUMBER_COLORS: Record<number, string> = {
  1: 'text-sky-400',
  2: 'text-emerald-400',
  3: 'text-rose-400',
  4: 'text-indigo-400',
  5: 'text-amber-400',
  6: 'text-cyan-400',
  7: 'text-fuchsia-400',
  8: 'text-zinc-200',
};

export default function BattleshipView({ room, state, sessionId, game }: ViewProps) {
  const variant = String(state.variant ?? game.variant ?? 'classic_10x10');
  const phase = String(state.phase ?? 'setup');
  const status = String(state.status ?? 'waiting');
  const turnSeat = Number(state.turnSeat ?? 0);
  const winner = String(state.winner ?? '');
  const p1Hits = Number(state.p1Hits ?? 0);
  const p2Hits = Number(state.p2Hits ?? 0);

  const players = useMemo(() => extractPlayers(state.players), [state.players]);
  const me = useMemo(() => players.find((p) => p.sessionId === sessionId), [players, sessionId]);
  const mySeat = me?.seat ?? 0;
  const oppSeat = 1 - mySeat;
  const opponent = useMemo(() => players.find((p) => p.seat === oppSeat), [players, oppSeat]);
  const isMyTurn = status === 'playing' && turnSeat === mySeat;

  const p1Board = useMemo(() => parseJson<number[][]>(state.p1BoardJson, []), [state.p1BoardJson]);
  const p2Board = useMemo(() => parseJson<number[][]>(state.p2BoardJson, []), [state.p2BoardJson]);
  const secretCode = useMemo(() => parseJson<string[]>(state.secretCodeJson, ['?', '?', '?', '?']), [state.secretCodeJson]);
  const guessHistory = useMemo(() => parseJson<MastermindGuess[]>(state.guessHistoryJson, []), [state.guessHistoryJson]);

  const isMinesweeper = variant === 'minesweeper_vs' || game.id.includes('minesweeper');
  const isMastermind = variant === 'mastermind' || game.id.includes('mastermind');
  const isSalvo = variant === 'salvo_10x10';

  // Local Minesweeper flags & mode
  const [flagged, setFlagged] = useState<Set<string>>(() => new Set<string>());
  const [flagMode, setFlagMode] = useState(false);

  // Local Mastermind draft pegs
  const [draftPegs, setDraftPegs] = useState<string[]>([]);

  // Sound feedback on hits / gameover
  const prevHitsRef = useRef<number>(p1Hits + p2Hits);
  const prevStatusRef = useRef<string>(status);

  useEffect(() => {
    const totalHits = p1Hits + p2Hits;
    if (totalHits > prevHitsRef.current) {
      sfx.playCapture();
    }
    prevHitsRef.current = totalHits;
  }, [p1Hits, p2Hits]);

  useEffect(() => {
    if (status === 'gameover' && prevStatusRef.current !== 'gameover') {
      sfx.playWin();
    }
    if (status === 'playing' && prevStatusRef.current === 'gameover') {
      setFlagged(new Set<string>());
      setDraftPegs([]);
    }
    prevStatusRef.current = status;
  }, [status]);

  const myBoard = mySeat === 0 ? p1Board : p2Board;
  const enemyBoard = mySeat === 0 ? p2Board : p1Board;
  const myHits = mySeat === 0 ? p1Hits : p2Hits;
  const oppHits = mySeat === 0 ? p2Hits : p1Hits;

  const handleFire = (r: number, c: number) => {
    if (!isMyTurn) return;
    const cell = enemyBoard[r]?.[c];
    if (cell === 2 || cell === 3) return;
    sfx.playClick();
    room.send('fire', { row: r, col: c });
  };

  const handleMinesweeperClick = (r: number, c: number, isRightClick = false) => {
    const key = `${r},${c}`;
    const cell = myBoard[r]?.[c];
    if (cell === undefined || cell >= 0) return;
    if (isRightClick || flagMode) {
      sfx.playClick();
      setFlagged((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
      return;
    }
    if (!isMyTurn || flagged.has(key)) return;
    sfx.playMove();
    room.send('reveal', { row: r, col: c });
  };

  const handlePickPeg = (code: string) => {
    if (!isMyTurn || draftPegs.length >= 4) return;
    sfx.playClick();
    setDraftPegs((prev) => [...prev, code]);
  };

  const handleRemovePeg = (idx: number) => {
    sfx.playClick();
    setDraftPegs((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmitMastermind = () => {
    if (!isMyTurn || draftPegs.length !== 4) return;
    sfx.playMove();
    room.send('guess', { guess: draftPegs });
    setDraftPegs([]);
  };

  const renderHeader = () => (
    <div className="w-full max-w-5xl mx-auto mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#111115]/90 px-4 py-3">
      <div className="flex items-center gap-3">
        <div
          className="h-3 w-3 rounded-full ring-4 ring-white/10"
          style={{ backgroundColor: me?.color ?? '#38BDF8' }}
        />
        <div>
          <div className="text-xs uppercase tracking-wider text-zinc-400">
            {me?.nickname ?? 'You'} {isMastermind ? '• Best Exact' : isMinesweeper ? '• Cleared' : '• Hits'}
          </div>
          <div className="text-lg font-bold text-white tabular-nums">
            {myHits}
            <span className="text-xs font-normal text-zinc-500">
              {isMastermind ? ' / 4' : isMinesweeper ? ' / 45' : ' / 17'}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-col items-center">
        {status === 'gameover' ? (
          <div className="flex items-center gap-2 rounded-full bg-amber-500/20 border border-amber-400/40 px-4 py-1 text-sm font-semibold text-amber-300">
            <Trophy className="h-4 w-4" />
            <span>{winner ? `${winner} Wins!` : 'Match Over'}</span>
          </div>
        ) : status === 'waiting' ? (
          <div className="rounded-full bg-zinc-800 border border-white/10 px-4 py-1 text-xs font-medium text-zinc-300">
            Waiting for opponent (or click + Bot)
          </div>
        ) : (
          <div
            className={`flex items-center gap-2 rounded-full border px-4 py-1 text-xs font-semibold tracking-wide ${
              isMyTurn
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                : 'bg-zinc-800/80 border-white/10 text-zinc-400'
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${isMyTurn ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-500'}`} />
            {isMyTurn
              ? isSalvo
                ? 'YOUR TURN — SALVO (3 SHOTS)'
                : 'YOUR TURN'
              : `${opponent?.nickname ?? 'Opponent'}'s Turn`}
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 text-right">
        <div>
          <div className="text-xs uppercase tracking-wider text-zinc-400">
            {opponent?.nickname ?? 'Waiting...'}
          </div>
          <div className="text-lg font-bold text-white tabular-nums">
            {oppHits}
            <span className="text-xs font-normal text-zinc-500">
              {isMastermind ? ' / 4' : isMinesweeper ? ' / 45' : ' / 17'}
            </span>
          </div>
        </div>
        <div
          className="h-3 w-3 rounded-full ring-4 ring-white/10"
          style={{ backgroundColor: opponent?.color ?? '#F43F5E' }}
        />
      </div>
    </div>
  );

  // ==================== MASTERMIND VIEW ====================
  if (isMastermind) {
    const getColorMeta = (code: string) =>
      MASTERMIND_PALETTE.find((c) => c.code === code) ?? {
        code,
        name: 'Unknown',
        bg: 'bg-zinc-700',
        ring: 'ring-zinc-500',
      };

    return (
      <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
        {renderHeader()}

        <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-[#111115]/95 p-5 shadow-2xl">
          {/* Secret Code Bar */}
          <div className="mb-5 flex items-center justify-between rounded-xl border border-white/10 bg-zinc-950/70 px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <Sparkles className="h-4 w-4 text-violet-400" />
              <span>Secret Code</span>
            </div>
            <div className="flex items-center gap-2.5">
              {secretCode.map((c, i) => {
                const revealed = status === 'gameover' && c !== '?';
                const meta = getColorMeta(c);
                return (
                  <div
                    key={i}
                    className={`flex h-9 w-9 items-center justify-center rounded-full border text-sm font-bold transition-all ${
                      revealed
                        ? `${meta.bg} border-white/30 text-white shadow-lg`
                        : 'border-white/15 bg-zinc-900 text-zinc-500'
                    }`}
                  >
                    {revealed ? c : '?'}
                  </div>
                );
              })}
            </div>
            <div className="text-xs text-zinc-400 tabular-nums">
              {guessHistory.length} / 12 tries
            </div>
          </div>

          {/* Guess History */}
          <div className="mb-5 max-h-[340px] space-y-2 overflow-y-auto pr-1">
            {guessHistory.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 py-10 text-center text-sm text-zinc-500">
                Pick 4 color pegs below to crack the secret code.
                <div className="mt-1 text-xs text-zinc-600">
                  Black peg = right color & position • White peg = right color, wrong slot
                </div>
              </div>
            ) : (
              guessHistory.map((row, idx) => {
                const who = players.find((p) => p.seat === row.seat);
                const feedbackPegs: Array<'black' | 'white' | 'empty'> = [
                  ...Array<'black'>(row.black).fill('black'),
                  ...Array<'white'>(row.white).fill('white'),
                  ...Array<'empty'>(Math.max(0, 4 - row.black - row.white)).fill('empty'),
                ];
                return (
                  <div
                    key={idx}
                    className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-zinc-900/70 px-3.5 py-2"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="w-5 text-xs font-mono text-zinc-500">#{idx + 1}</span>
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: who?.color ?? '#38BDF8' }}
                      />
                      <span className="w-24 truncate text-xs font-medium text-zinc-300">
                        {who?.nickname ?? `Seat ${row.seat + 1}`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {row.guess.map((code, ci) => {
                        const meta = getColorMeta(code);
                        return (
                          <div
                            key={ci}
                            className={`flex h-8 w-8 items-center justify-center rounded-full ${meta.bg} text-xs font-bold text-white shadow-inner ring-1 ring-white/25`}
                          >
                            {code}
                          </div>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-zinc-950/90 p-1.5 border border-white/10">
                      {feedbackPegs.map((fb, fi) => (
                        <div
                          key={fi}
                          className={`h-3 w-3 rounded-full ${
                            fb === 'black'
                              ? 'bg-emerald-400 ring-1 ring-emerald-200 shadow-[0_0_6px_rgba(52,211,153,0.8)]'
                              : fb === 'white'
                                ? 'bg-zinc-100 ring-1 ring-white/60'
                                : 'bg-zinc-800 border border-white/10'
                          }`}
                          title={fb === 'black' ? 'Exact match' : fb === 'white' ? 'Right color, wrong spot' : 'No match'}
                        />
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Active Draft Row & Color Picker */}
          {status === 'playing' && (
            <div className="rounded-xl border border-white/10 bg-zinc-950/80 p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {[0, 1, 2, 3].map((slot) => {
                    const code = draftPegs[slot];
                    const meta = code ? getColorMeta(code) : null;
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => code && handleRemovePeg(slot)}
                        disabled={!code}
                        className={`flex h-11 w-11 items-center justify-center rounded-full border-2 text-sm font-bold transition-all ${
                          meta
                            ? `${meta.bg} border-white/40 text-white shadow-md hover:scale-95`
                            : 'border-dashed border-white/20 bg-zinc-900 text-zinc-600'
                        }`}
                      >
                        {code ?? slot + 1}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      sfx.playClick();
                      setDraftPegs([]);
                    }}
                    disabled={draftPegs.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmitMastermind}
                    disabled={!isMyTurn || draftPegs.length !== 4}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 hover:bg-indigo-400 disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Submit Guess
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-6 gap-2">
                {MASTERMIND_PALETTE.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    disabled={!isMyTurn || draftPegs.length >= 4}
                    onClick={() => handlePickPeg(c.code)}
                    className="group flex flex-col items-center gap-1 rounded-xl border border-white/10 bg-zinc-900/70 p-2 hover:border-white/25 hover:bg-zinc-800 disabled:opacity-40 transition-all"
                  >
                    <span
                      className={`flex h-8 w-8 items-center justify-center rounded-full ${c.bg} text-xs font-bold text-white shadow ring-2 ${c.ring} group-hover:scale-110 transition-transform`}
                    >
                      {c.code}
                    </span>
                    <span className="text-[10px] font-medium text-zinc-400">{c.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {status === 'gameover' && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => {
                  sfx.playClick();
                  room.send('rematch');
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-400"
              >
                <RotateCcw className="h-4 w-4" />
                Play Again
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== MINESWEEPER VERSUS VIEW ====================
  if (isMinesweeper) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
        {renderHeader()}

        <div className="mb-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              sfx.playClick();
              setFlagMode((v) => !v);
            }}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-all ${
              flagMode
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-300'
                : 'border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            <Flag className="h-3.5 w-3.5" />
            {flagMode ? 'Flag Mode: ON' : 'Flag Mode: OFF (Right-click to flag)'}
          </button>
          <span className="text-xs text-zinc-400">
            First to clear <strong className="text-white">45</strong> safe sectors wins • Avoid 15 hidden mines!
          </span>
        </div>

        <div className="grid w-full max-w-5xl grid-cols-1 gap-5 lg:grid-cols-2">
          {/* My Interactive Minefield */}
          <div className="rounded-2xl border border-white/10 bg-[#111115]/95 p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Bomb className="h-4 w-4 text-sky-400" />
                Your Sector Grid
              </div>
              <span className="text-xs text-zinc-400">Flags: {flagged.size}</span>
            </div>
            <div className="grid grid-cols-10 gap-1">
              {Array.from({ length: 10 }).map((_, r) =>
                Array.from({ length: 10 }).map((__, c) => {
                  const val = myBoard[r]?.[c] ?? -1;
                  const key = `${r},${c}`;
                  const isFlagged = flagged.has(key);
                  const isRevealed = val >= 0;
                  const isExploded = val === 9;
                  const showMineOnEnd = status === 'gameover' && val === -2;

                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleMinesweeperClick(r, c, false)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        handleMinesweeperClick(r, c, true);
                      }}
                      className={`aspect-square flex items-center justify-center rounded-md text-xs font-bold transition-all ${
                        isExploded
                          ? 'bg-rose-600 text-white ring-2 ring-rose-300'
                          : showMineOnEnd
                            ? 'bg-rose-950/80 border border-rose-500/40 text-rose-300'
                            : isRevealed
                              ? 'bg-zinc-900/90 border border-white/[0.05]'
                              : isFlagged
                                ? 'bg-amber-500/20 border border-amber-400/50 text-amber-300'
                                : isMyTurn
                                  ? 'bg-zinc-800 border border-white/10 hover:bg-sky-500/25 hover:border-sky-400/50 cursor-pointer'
                                  : 'bg-zinc-800/70 border border-white/5 cursor-not-allowed'
                      }`}
                    >
                      {isExploded || showMineOnEnd ? (
                        <Bomb className="h-3.5 w-3.5" />
                      ) : isRevealed ? (
                        val > 0 ? (
                          <span className={MINE_NUMBER_COLORS[val] ?? 'text-white'}>{val}</span>
                        ) : null
                      ) : isFlagged ? (
                        <Flag className="h-3 w-3" />
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Opponent Minefield Progress */}
          <div className="rounded-2xl border border-white/10 bg-[#111115]/95 p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-200">
                <Target className="h-4 w-4 text-rose-400" />
                {opponent?.nickname ?? 'Rival'}&apos;s Sector Grid
              </div>
              <span className="text-xs text-zinc-400">{oppHits} / 45 cleared</span>
            </div>
            <div className="grid grid-cols-10 gap-1 opacity-90">
              {Array.from({ length: 10 }).map((_, r) =>
                Array.from({ length: 10 }).map((__, c) => {
                  const val = enemyBoard[r]?.[c] ?? -1;
                  const isRevealed = val >= 0;
                  const isExploded = val === 9;
                  return (
                    <div
                      key={`${r},${c}`}
                      className={`aspect-square flex items-center justify-center rounded-md text-xs font-bold ${
                        isExploded
                          ? 'bg-rose-600 text-white'
                          : isRevealed
                            ? 'bg-zinc-900/90 border border-white/[0.05]'
                            : 'bg-zinc-800/60 border border-white/[0.04]'
                      }`}
                    >
                      {isExploded ? (
                        <Bomb className="h-3.5 w-3.5" />
                      ) : isRevealed && val > 0 ? (
                        <span className={MINE_NUMBER_COLORS[val] ?? 'text-zinc-300'}>{val}</span>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== BATTLESHIP CLASSIC / SALVO VIEW ====================
  return (
    <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
      {renderHeader()}

      {/* Setup Controls when in setup phase */}
      {phase === 'setup' && (
        <div className="mb-4 flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5">
          <span className="text-xs font-medium text-sky-200">
            Arrange your naval fleet before battle begins:
          </span>
          <button
            type="button"
            onClick={() => {
              sfx.playDice();
              room.send('randomize_fleet');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800"
          >
            <Shuffle className="h-3.5 w-3.5 text-sky-400" />
            Randomize Fleet
          </button>
          <button
            type="button"
            onClick={() => {
              sfx.playNotify();
              room.send('ready_setup');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Ready Setup
          </button>
        </div>
      )}

      {/* Dual 10x10 Tactical Grids */}
      <div className="grid w-full max-w-5xl grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Own Fleet Grid */}
        <div className="rounded-2xl border border-white/10 bg-[#111115]/95 p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-sky-300">
              <Shield className="h-4 w-4" />
              Own Fleet
            </div>
            <div className="flex items-center gap-3 text-[11px] text-zinc-400">
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-sky-500/70" /> Ship
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> Hit
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-500" /> Miss
              </span>
            </div>
          </div>

          <div className="grid grid-cols-11 gap-1 text-center">
            <div />
            {COL_LABELS.map((lbl) => (
              <div key={lbl} className="text-[10px] font-semibold text-zinc-500 pb-0.5">
                {lbl}
              </div>
            ))}
            {Array.from({ length: 10 }).map((_, r) => (
              <div key={r} className="contents">
                <div className="flex items-center justify-center text-[10px] font-semibold text-zinc-500">
                  {r + 1}
                </div>
                {Array.from({ length: 10 }).map((__, c) => {
                  const val = myBoard[r]?.[c] ?? 0;
                  return (
                    <div
                      key={`${r}-${c}`}
                      className={`aspect-square flex items-center justify-center rounded-md border transition-all ${
                        val === 3
                          ? 'bg-rose-500/85 border-rose-300/60 shadow-[0_0_8px_rgba(244,63,94,0.5)]'
                          : val === 2
                            ? 'bg-zinc-900 border-white/[0.06]'
                            : val === 1
                              ? 'bg-sky-500/45 border-sky-400/50'
                              : 'bg-slate-900/70 border-white/[0.05]'
                      }`}
                    >
                      {val === 3 && <span className="text-xs font-black text-white">✕</span>}
                      {val === 2 && <span className="h-2 w-2 rounded-full bg-zinc-500" />}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        {/* Enemy Radar Grid */}
        <div
          className={`rounded-2xl border p-4 transition-all ${
            isMyTurn
              ? 'border-emerald-400/40 bg-[#111115]/95 shadow-[0_0_24px_rgba(16,185,129,0.08)]'
              : 'border-white/10 bg-[#111115]/90'
          }`}
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-rose-300">
              <Crosshair className="h-4 w-4" />
              Enemy Radar {isMyTurn ? '— Click to Fire!' : ''}
            </div>
            <span className="text-xs font-medium text-zinc-400">
              {17 - myHits} enemy cells left
            </span>
          </div>

          <div className="grid grid-cols-11 gap-1 text-center">
            <div />
            {COL_LABELS.map((lbl) => (
              <div key={lbl} className="text-[10px] font-semibold text-zinc-500 pb-0.5">
                {lbl}
              </div>
            ))}
            {Array.from({ length: 10 }).map((_, r) => (
              <div key={r} className="contents">
                <div className="flex items-center justify-center text-[10px] font-semibold text-zinc-500">
                  {r + 1}
                </div>
                {Array.from({ length: 10 }).map((__, c) => {
                  const val = enemyBoard[r]?.[c] ?? 0;
                  const alreadyShot = val === 2 || val === 3;
                  const revealShip = status === 'gameover' && val === 1;
                  return (
                    <button
                      key={`${r}-${c}`}
                      type="button"
                      disabled={!isMyTurn || alreadyShot}
                      onClick={() => handleFire(r, c)}
                      className={`aspect-square flex items-center justify-center rounded-md border transition-all ${
                        val === 3
                          ? 'bg-rose-500 border-rose-300 shadow-[0_0_10px_rgba(244,63,94,0.65)]'
                          : val === 2
                            ? 'bg-zinc-900 border-white/[0.06]'
                            : revealShip
                              ? 'bg-amber-500/35 border-amber-400/50'
                              : isMyTurn
                                ? 'bg-emerald-950/35 border-emerald-500/20 hover:bg-rose-500/30 hover:border-rose-400/70 hover:scale-105 cursor-crosshair'
                                : 'bg-slate-900/60 border-white/[0.05] cursor-not-allowed'
                      }`}
                    >
                      {val === 3 && <span className="text-xs font-black text-white">✕</span>}
                      {val === 2 && <span className="h-2 w-2 rounded-full bg-zinc-400" />}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {status === 'gameover' && (
        <div className="mt-5">
          <button
            type="button"
            onClick={() => {
              sfx.playClick();
              room.send('rematch');
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-400"
          >
            <RotateCcw className="h-4 w-4" />
            Rematch
          </button>
        </div>
      )}
    </div>
  );
}

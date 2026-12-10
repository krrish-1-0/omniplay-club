import { useEffect, useMemo, useRef, useState } from 'react';
import type { Room } from 'colyseus.js';
import type { GameDefinition } from '@omniplay/shared';
import {
  Clock,
  Eraser,
  Eye,
  EyeOff,
  Paintbrush,
  RotateCcw,
  Send,
  Sparkles,
  Trophy,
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

interface DrawStroke {
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

interface CodenamesCard {
  word: string;
  team: 'red' | 'blue' | 'neutral' | 'assassin';
  revealed: boolean;
}

interface WordleRow {
  guess: string;
  marks: Array<'green' | 'yellow' | 'gray'>;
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
  return list.sort((a, b) => b.score - a.score || a.seat - b.seat);
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const BRUSH_COLORS = ['#111827', '#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#ffffff'];
const CHOICE_LETTERS = ['A', 'B', 'C', 'D'];

export default function WordTriviaView({ room, state, sessionId, game }: ViewProps) {
  const variant = String(state.variant ?? game.variant ?? 'wordle_duel');
  const phase = String(state.phase ?? 'playing');
  const status = String(state.status ?? 'waiting');
  const timerSec = Number(state.timerSec ?? 0);
  const roundNumber = Number(state.roundNumber ?? 1);
  const promptText = String(state.promptText ?? '');
  const maskedWord = String(state.maskedWord ?? '');
  const winner = String(state.winner ?? '');

  const players = useMemo(() => extractPlayers(state.players), [state.players]);
  const submissions = useMemo(
    () => parseJson<Record<string, unknown>>(state.submissionsJson, {}),
    [state.submissionsJson]
  );
  const strokes = useMemo(
    () => parseJson<DrawStroke[]>(state.canvasStrokesJson, []),
    [state.canvasStrokesJson]
  );

  // Shared inputs
  const [textInput, setTextInput] = useState('');
  const [typingValue, setTypingValue] = useState('');
  const [drawerWord, setDrawerWord] = useState('');
  const [brushColor, setBrushColor] = useState('#111827');
  const [brushWidth, setBrushWidth] = useState(5);
  const [spymasterView, setSpymasterView] = useState(false);
  const [clueWord, setClueWord] = useState('');
  const [clueCount, setClueCount] = useState(2);

  // Canvas drawing refs
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef<boolean>(false);
  const activeStrokeRef = useRef<Array<{ x: number; y: number }>>([]);

  // Reset inputs on new round
  const prevRoundRef = useRef<number>(roundNumber);
  const prevStatusRef = useRef<string>(status);
  useEffect(() => {
    if (roundNumber !== prevRoundRef.current) {
      setTextInput('');
      setTypingValue('');
      setDrawerWord('');
      sfx.playNotify();
      prevRoundRef.current = roundNumber;
    }
  }, [roundNumber]);

  useEffect(() => {
    if (status === 'finished' && prevStatusRef.current !== 'finished') {
      sfx.playWin();
    }
    prevStatusRef.current = status;
  }, [status]);

  // Listen for private drawer_prompt message
  useEffect(() => {
    const off = room.onMessage('drawer_prompt', (payload: { word?: string }) => {
      if (payload?.word) {
        setDrawerWord(String(payload.word));
        sfx.playNotify();
      }
    });
    return () => {
      if (typeof off === 'function') off();
    };
  }, [room]);

  // Render synced strokes on Draw & Guess canvas
  useEffect(() => {
    if (variant !== 'draw_and_guess') return;
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const s of strokes) {
      if (!s.points || s.points.length === 0) continue;
      ctx.beginPath();
      ctx.strokeStyle = s.color || '#111827';
      ctx.lineWidth = s.width || 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x, s.points[i].y);
      }
      ctx.stroke();
    }
  }, [strokes, variant]);

  const renderTopBar = () => (
    <div className="w-full max-w-4xl mx-auto mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#111115]/90 px-4 py-3">
      <div className="flex items-center gap-3">
        <span className="rounded-lg bg-indigo-500/20 border border-indigo-400/30 px-2.5 py-1 text-xs font-bold text-indigo-300">
          Round {roundNumber}
        </span>
        <span className="text-xs font-medium text-zinc-400">
          {phase === 'results' ? 'Round Results' : 'Live Round'}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <Clock className={`h-4 w-4 ${timerSec <= 10 ? 'text-rose-400 animate-pulse' : 'text-sky-400'}`} />
        <span
          className={`font-mono text-lg font-black tabular-nums ${
            timerSec <= 10 ? 'text-rose-400' : 'text-white'
          }`}
        >
          {timerSec}s
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {players.slice(0, 4).map((p) => (
          <div
            key={p.sessionId}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-900/80 px-2.5 py-1 text-xs"
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
            <span className="max-w-[80px] truncate text-zinc-200">{p.nickname}</span>
            <span className="font-bold text-indigo-300 tabular-nums">{p.score}</span>
          </div>
        ))}
      </div>
    </div>
  );

  const renderWinnerBanner = () =>
    status === 'finished' ? (
      <div className="w-full max-w-4xl mx-auto mb-4 flex items-center justify-between rounded-2xl border border-amber-400/40 bg-amber-500/15 px-5 py-3">
        <div className="flex items-center gap-2.5 text-amber-200 font-bold">
          <Trophy className="h-5 w-5 text-amber-400" />
          <span>{winner ? `${winner} Wins the Match!` : 'Match Finished!'}</span>
        </div>
        <button
          type="button"
          onClick={() => {
            sfx.playClick();
            room.send('rematch');
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-300"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Play Again
        </button>
      </div>
    ) : null;

  // ==================== 1. WORDLE DUEL ====================
  if (variant === 'wordle_duel') {
    const myRows = (submissions[sessionId] as WordleRow[] | undefined) ?? [];

    const submitWordle = () => {
      const clean = textInput.toUpperCase().replace(/[^A-Z]/g, '');
      if (clean.length !== 5 || phase !== 'playing') return;
      sfx.playMove();
      room.send('submit', { guess: clean });
      setTextInput('');
    };

    return (
      <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
        {renderTopBar()}
        {renderWinnerBanner()}

        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111115]/95 p-5 shadow-2xl">
          <div className="mb-4 text-center text-xs font-semibold text-zinc-300">{promptText}</div>

          {phase === 'results' && maskedWord && (
            <div className="mb-4 rounded-xl border border-emerald-400/40 bg-emerald-500/15 py-2 text-center text-sm font-bold text-emerald-300">
              Secret Word: {maskedWord}
            </div>
          )}

          {/* 6x5 Wordle Grid */}
          <div className="mx-auto mb-5 grid max-w-[290px] grid-rows-6 gap-1.5">
            {Array.from({ length: 6 }).map((_, r) => {
              const row = myRows[r];
              const isCurrent = !row && r === myRows.length && phase === 'playing';
              return (
                <div key={r} className="grid grid-cols-5 gap-1.5">
                  {Array.from({ length: 5 }).map((__, c) => {
                    const ch = row ? row.guess[c] : isCurrent ? textInput[c] ?? '' : '';
                    const mark = row?.marks[c];
                    const cls =
                      mark === 'green'
                        ? 'bg-emerald-600 border-emerald-400 text-white'
                        : mark === 'yellow'
                          ? 'bg-amber-500 border-amber-300 text-zinc-950'
                          : mark === 'gray'
                            ? 'bg-zinc-800 border-zinc-700 text-zinc-300'
                            : ch
                              ? 'bg-zinc-900 border-indigo-400/60 text-white'
                              : 'bg-zinc-950/70 border-white/10 text-zinc-600';
                    return (
                      <div
                        key={c}
                        className={`aspect-square flex items-center justify-center rounded-lg border-2 text-xl font-black uppercase transition-all ${cls}`}
                      >
                        {ch}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>

          {/* Guess Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitWordle();
            }}
            className="flex gap-2"
          >
            <input
              value={textInput}
              maxLength={5}
              disabled={phase !== 'playing' || myRows.length >= 6}
              onChange={(e) => setTextInput(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
              placeholder="Type 5-letter word..."
              className="flex-1 rounded-xl border border-white/15 bg-zinc-900 px-3.5 py-2.5 text-center font-mono text-sm font-bold tracking-[0.25em] uppercase text-white placeholder:tracking-normal focus:border-indigo-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={phase !== 'playing' || textInput.length !== 5}
              className="rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-400 disabled:opacity-40"
            >
              Enter
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ==================== 2. HANGMAN ====================
  if (variant === 'hangman') {
    const guessed = (submissions.guessed as string[] | undefined) ?? [];
    const wrong = Number(submissions.wrong ?? 0);

    return (
      <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
        {renderTopBar()}
        {renderWinnerBanner()}

        <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-[#111115]/95 p-6 shadow-2xl space-y-5">
          <div className="text-center text-sm font-medium text-amber-300">{promptText}</div>

          <div className="flex flex-col items-center gap-5 sm:flex-row sm:justify-around">
            {/* SVG Gallows */}
            <svg viewBox="0 0 180 180" className="h-40 w-40 shrink-0">
              <line x1="20" y1="165" x2="140" y2="165" stroke="#52525b" strokeWidth="5" strokeLinecap="round" />
              <line x1="50" y1="165" x2="50" y2="20" stroke="#52525b" strokeWidth="5" strokeLinecap="round" />
              <line x1="50" y1="20" x2="115" y2="20" stroke="#52525b" strokeWidth="5" strokeLinecap="round" />
              <line x1="115" y1="20" x2="115" y2="42" stroke="#71717a" strokeWidth="3" />
              {wrong >= 1 && <circle cx="115" cy="56" r="14" stroke="#f43f5e" strokeWidth="3.5" fill="none" />}
              {wrong >= 2 && <line x1="115" y1="70" x2="115" y2="112" stroke="#f43f5e" strokeWidth="3.5" />}
              {wrong >= 3 && <line x1="115" y1="82" x2="95" y2="100" stroke="#f43f5e" strokeWidth="3.5" />}
              {wrong >= 4 && <line x1="115" y1="82" x2="135" y2="100" stroke="#f43f5e" strokeWidth="3.5" />}
              {wrong >= 5 && <line x1="115" y1="112" x2="98" y2="142" stroke="#f43f5e" strokeWidth="3.5" />}
              {wrong >= 6 && <line x1="115" y1="112" x2="132" y2="142" stroke="#f43f5e" strokeWidth="3.5" />}
            </svg>

            <div className="flex flex-col items-center gap-3">
              <div className="font-mono text-3xl sm:text-4xl font-black tracking-[0.2em] text-white">
                {maskedWord || '_ _ _ _ _'}
              </div>
              <div className="text-xs text-zinc-400">
                Mistakes: <strong className={wrong >= 4 ? 'text-rose-400' : 'text-zinc-200'}>{wrong} / 6</strong>
              </div>
            </div>
          </div>

          {/* A-Z Letter Buttons */}
          <div className="grid grid-cols-7 sm:grid-cols-9 gap-1.5">
            {ALPHABET.map((letter) => {
              const used = guessed.includes(letter);
              return (
                <button
                  key={letter}
                  type="button"
                  disabled={used || phase !== 'playing'}
                  onClick={() => {
                    sfx.playClick();
                    room.send('submit', { letter });
                  }}
                  className={`rounded-xl border py-2 text-sm font-bold transition-all ${
                    used
                      ? 'border-white/5 bg-zinc-900/40 text-zinc-600'
                      : 'border-white/15 bg-zinc-900 text-white hover:border-indigo-400 hover:bg-indigo-500/20'
                  }`}
                >
                  {letter}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ==================== 3. DRAW & GUESS ====================
  if (variant === 'draw_and_guess') {
    const drawerId = String(submissions.drawerSessionId ?? '');
    const isDrawer = drawerId === sessionId;

    const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = drawCanvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / rect.width) * canvas.width,
        y: ((e.clientY - rect.top) / rect.height) * canvas.height,
      };
    };

    const drawLocalSegment = (pts: Array<{ x: number; y: number }>) => {
      const canvas = drawCanvasRef.current;
      if (!canvas || pts.length < 2) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const a = pts[pts.length - 2];
      const b = pts[pts.length - 1];
      ctx.beginPath();
      ctx.strokeStyle = brushColor;
      ctx.lineWidth = brushWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    };

    return (
      <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
        {renderTopBar()}
        {renderWinnerBanner()}

        <div className="w-full max-w-3xl rounded-2xl border border-white/10 bg-[#111115]/95 p-4 shadow-2xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold text-zinc-200">
              {isDrawer ? (
                <span className="text-emerald-300">
                  You are drawing: <strong className="text-white uppercase">{drawerWord || 'Secret Word'}</strong>
                </span>
              ) : (
                <span>{promptText}</span>
              )}
            </div>
            <div className="font-mono text-sm font-bold tracking-[0.2em] text-amber-300">
              {maskedWord}
            </div>
          </div>

          <canvas
            ref={drawCanvasRef}
            width={640}
            height={380}
            onPointerDown={(e) => {
              if (!isDrawer || phase !== 'playing') return;
              isDrawingRef.current = true;
              const pt = getCanvasPoint(e);
              activeStrokeRef.current = [pt];
            }}
            onPointerMove={(e) => {
              if (!isDrawingRef.current || !isDrawer || phase !== 'playing') return;
              const pt = getCanvasPoint(e);
              activeStrokeRef.current.push(pt);
              drawLocalSegment(activeStrokeRef.current);
            }}
            onPointerUp={() => {
              if (!isDrawingRef.current) return;
              isDrawingRef.current = false;
              if (activeStrokeRef.current.length > 0) {
                room.send('stroke', {
                  color: brushColor,
                  width: brushWidth,
                  points: activeStrokeRef.current,
                });
              }
              activeStrokeRef.current = [];
            }}
            onPointerLeave={() => {
              if (isDrawingRef.current && activeStrokeRef.current.length > 0) {
                isDrawingRef.current = false;
                room.send('stroke', {
                  color: brushColor,
                  width: brushWidth,
                  points: activeStrokeRef.current,
                });
                activeStrokeRef.current = [];
              }
            }}
            className={`w-full rounded-xl border border-white/15 bg-white touch-none ${
              isDrawer ? 'cursor-crosshair' : 'cursor-default'
            }`}
          />

          {isDrawer ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-zinc-900/80 px-3 py-2">
              <div className="flex items-center gap-1.5">
                <Paintbrush className="h-4 w-4 text-zinc-400 mr-1" />
                {BRUSH_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => {
                      sfx.playClick();
                      setBrushColor(col);
                    }}
                    className={`h-6 w-6 rounded-full border-2 transition-transform ${
                      brushColor === col ? 'border-indigo-400 scale-115' : 'border-zinc-600'
                    }`}
                    style={{ backgroundColor: col }}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                {[3, 6, 12].map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setBrushWidth(w)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      brushWidth === w ? 'bg-indigo-500 text-white' : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {w}px
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    sfx.playClick();
                    room.send('clear_canvas');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-500/20 border border-rose-500/40 px-3 py-1 text-xs font-semibold text-rose-300 hover:bg-rose-500/30"
                >
                  <Eraser className="h-3.5 w-3.5" />
                  Clear
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!textInput.trim()) return;
                sfx.playClick();
                room.send('submit', { guess: textInput.trim() });
                room.send('chat', { text: textInput.trim() });
                setTextInput('');
              }}
              className="flex gap-2"
            >
              <input
                value={textInput}
                disabled={phase !== 'playing'}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Type your guess..."
                className="flex-1 rounded-xl border border-white/15 bg-zinc-900 px-3.5 py-2.5 text-sm text-white focus:border-indigo-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={phase !== 'playing' || !textInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
                Guess
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // ==================== 4. TRIVIA / GEOGRAPHY ====================
  if (variant === 'trivia_general' || variant === 'trivia_geography') {
    const choices = parseJson<string[]>(state.choicesJson, []);
    const mySub = submissions[sessionId] as { choiceIndex?: number; correct?: boolean; pts?: number } | undefined;
    const revealIdx = submissions.reveal !== undefined ? Number(submissions.reveal) : -1;

    return (
      <div className="flex h-full w-full flex-col items-center justify-center overflow-y-auto p-4">
        {renderTopBar()}
        {renderWinnerBanner()}

        <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-[#111115]/95 p-6 shadow-2xl space-y-5">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-sky-400 transition-all duration-500"
              style={{ width: `${Math.min(100, (timerSec / 18) * 100)}%` }}
            />
          </div>

          <h2 className="text-center text-lg sm:text-xl font-bold text-white leading-snug">
            {promptText}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {choices.map((choice, idx) => {
              const isPicked = mySub?.choiceIndex === idx;
              const isCorrectReveal = phase === 'results' && revealIdx === idx;
              const isWrongPick = phase === 'results' && isPicked && revealIdx !== idx;

              return (
                <button
                  key={idx}
                  type="button"
                  disabled={phase !== 'playing' || mySub !== undefined}
                  onClick={() => {
                    sfx.playClick();
                    room.send('submit', { choiceIndex: idx });
                  }}
                  className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition-all ${
                    isCorrectReveal
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                      : isWrongPick
                        ? 'border-rose-400 bg-rose-500/20 text-rose-100'
                        : isPicked
                          ? 'border-indigo-400 bg-indigo-500/25 text-white'
                          : 'border-white/10 bg-zinc-900/80 text-zinc-100 hover:border-indigo-400/60 hover:bg-zinc-800'
                  }`}
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-xs font-black">
                    {CHOICE_LETTERS[idx] ?? idx + 1}
                  </span>
                  <span className="text-sm font-semibold">{choice}</span>
                </button>
              );
            })}
          </div>

          {phase === 'results' && maskedWord && (
            <div className="text-center text-sm font-semibold text-emerald-300">{maskedWord}</div>
          )}
        </div>
      </div>
    );
  }

  // ==================== 5. MATH BLITZ ====================
  if (variant === 'math_blitz') {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center overflow-y-auto p-4">
        {renderTopBar()}
        {renderWinnerBanner()}

        <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#111115]/95 p-6 text-center shadow-2xl space-y-5">
          <div className="text-3xl sm:text-4xl font-black text-white tracking-tight">{promptText}</div>
          {phase === 'results' && maskedWord && (
            <div className="text-sm font-bold text-emerald-300">Answer: {maskedWord}</div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!textInput.trim()) return;
              sfx.playMove();
              room.send('submit', { answer: textInput.trim() });
              setTextInput('');
            }}
            className="flex gap-2"
          >
            <input
              type="number"
              value={textInput}
              disabled={phase !== 'playing'}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Enter answer..."
              className="flex-1 rounded-xl border border-white/15 bg-zinc-900 px-4 py-3 text-center font-mono text-xl font-bold text-white focus:border-indigo-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={phase !== 'playing' || !textInput.trim()}
              className="rounded-xl bg-indigo-500 px-5 py-3 text-sm font-bold text-white hover:bg-indigo-400 disabled:opacity-40"
            >
              Submit
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ==================== 6. FIB FINDER ====================
  if (variant === 'fib_finder') {
    const stage = String(submissions.stage ?? 'write');
    const submittedIds = (submissions.submittedIds as string[] | undefined) ?? [];
    const votes = (submissions.votes as Record<string, string> | undefined) ?? {};
    const options = parseJson<Array<{ id: string; text: string }>>(state.choicesJson, []);
    const alreadySubmitted = submittedIds.includes(sessionId);
    const alreadyVoted = Boolean(votes[sessionId]);

    return (
      <div className="flex h-full w-full flex-col items-center justify-center overflow-y-auto p-4">
        {renderTopBar()}
        {renderWinnerBanner()}

        <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-[#111115]/95 p-6 shadow-2xl space-y-5">
          <div className="flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-wider text-violet-300">
            <Sparkles className="h-4 w-4" />
            {stage === 'write' ? 'Write a Convincing Lie!' : 'Spot the Real Truth!'}
          </div>
          <h2 className="text-center text-xl font-bold text-white">{promptText}</h2>

          {stage === 'write' ? (
            alreadySubmitted ? (
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 py-4 text-center text-sm text-emerald-300">
                Your bluff is locked in! Waiting for voting...
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!textInput.trim()) return;
                  sfx.playMove();
                  room.send('submit', { fib: textInput.trim() });
                  setTextInput('');
                }}
                className="flex gap-2"
              >
                <input
                  value={textInput}
                  maxLength={60}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Type a believable fake answer..."
                  className="flex-1 rounded-xl border border-white/15 bg-zinc-900 px-4 py-2.5 text-sm text-white focus:border-violet-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!textInput.trim()}
                  className="rounded-xl bg-violet-500 px-5 py-2.5 text-sm font-bold text-white hover:bg-violet-400 disabled:opacity-40"
                >
                  Lock Bluff
                </button>
              </form>
            )
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {options.map((opt) => {
                const picked = votes[sessionId] === opt.id;
                const isTruthReveal = phase === 'results' && opt.id === 'truth';
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={phase !== 'playing' || alreadyVoted}
                    onClick={() => {
                      sfx.playClick();
                      room.send('submit', { optionId: opt.id });
                    }}
                    className={`rounded-2xl border p-4 text-left text-sm font-semibold transition-all ${
                      isTruthReveal
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                        : picked
                          ? 'border-indigo-400 bg-indigo-500/25 text-white'
                          : 'border-white/10 bg-zinc-900 text-zinc-200 hover:border-indigo-400/60'
                    }`}
                  >
                    {opt.text}
                  </button>
                );
              })}
            </div>
          )}

          {phase === 'results' && maskedWord && (
            <div className="text-center text-sm font-bold text-emerald-300">Truth: {maskedWord}</div>
          )}
        </div>
      </div>
    );
  }

  // ==================== 7. CODENAMES (5x5 SPY GRID) ====================
  if (variant === 'codenames') {
    const cards = parseJson<CodenamesCard[]>(state.choicesJson, []);
    const turnTeam = String(submissions.turn ?? 'red');

    const teamStyle = (team: CodenamesCard['team'], revealed: boolean) => {
      if (revealed) {
        if (team === 'red') return 'bg-rose-600 border-rose-300 text-white';
        if (team === 'blue') return 'bg-sky-600 border-sky-300 text-white';
        if (team === 'assassin') return 'bg-zinc-950 border-amber-400 text-amber-300 ring-2 ring-amber-400';
        return 'bg-amber-900/50 border-amber-700/60 text-amber-200';
      }
      if (spymasterView) {
        if (team === 'red') return 'bg-rose-950/60 border-rose-500/60 text-rose-200';
        if (team === 'blue') return 'bg-sky-950/60 border-sky-500/60 text-sky-200';
        if (team === 'assassin') return 'bg-zinc-950 border-rose-500 text-rose-400';
        return 'bg-zinc-900 border-zinc-700 text-zinc-300';
      }
      return 'bg-zinc-900 border-white/15 text-zinc-100 hover:border-indigo-400/70 hover:bg-zinc-800';
    };

    return (
      <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
        {renderTopBar()}
        {renderWinnerBanner()}

        <div className="w-full max-w-4xl rounded-2xl border border-white/10 bg-[#111115]/95 p-4 shadow-2xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold uppercase ${
                  turnTeam === 'red' ? 'bg-rose-500/20 text-rose-300' : 'bg-sky-500/20 text-sky-300'
                }`}
              >
                {promptText}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  sfx.playClick();
                  setSpymasterView((v) => !v);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                  spymasterView
                    ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                    : 'border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                {spymasterView ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {spymasterView ? 'Hide Key' : 'Spymaster Key'}
              </button>
              <button
                type="button"
                disabled={status !== 'playing'}
                onClick={() => {
                  sfx.playClick();
                  room.send('submit', { type: 'pass' });
                }}
                className="rounded-xl border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
              >
                End Turn
              </button>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {cards.map((card, idx) => (
              <button
                key={idx}
                type="button"
                disabled={card.revealed || status !== 'playing'}
                onClick={() => {
                  sfx.playCard();
                  room.send('submit', { cardIndex: idx });
                }}
                className={`flex h-16 sm:h-20 items-center justify-center rounded-xl border-2 px-1.5 text-center text-xs sm:text-sm font-black uppercase tracking-wide transition-all ${teamStyle(
                  card.team,
                  card.revealed
                )}`}
              >
                {card.word}
              </button>
            ))}
          </div>

          {/* Spymaster Clue Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!clueWord.trim()) return;
              sfx.playNotify();
              room.send('submit', { type: 'clue', clue: clueWord.trim(), count: clueCount });
              setClueWord('');
            }}
            className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3"
          >
            <input
              value={clueWord}
              onChange={(e) => setClueWord(e.target.value)}
              placeholder="Spymaster 1-word clue..."
              className="flex-1 min-w-[160px] rounded-xl border border-white/15 bg-zinc-900 px-3 py-2 text-xs text-white"
            />
            <input
              type="number"
              min={1}
              max={9}
              value={clueCount}
              onChange={(e) => setClueCount(Number(e.target.value))}
              className="w-16 rounded-xl border border-white/15 bg-zinc-900 px-2.5 py-2 text-center text-xs font-bold text-white"
            />
            <button
              type="submit"
              disabled={!clueWord.trim()}
              className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-400 disabled:opacity-40"
            >
              Give Clue
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ==================== 8. TYPING RACE ====================
  if (variant === 'typing_race') {
    return (
      <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
        {renderTopBar()}
        {renderWinnerBanner()}

        <div className="w-full max-w-3xl rounded-2xl border border-white/10 bg-[#111115]/95 p-6 shadow-2xl space-y-5">
          {/* Prompt with per-character coloring */}
          <div className="rounded-xl border border-white/10 bg-zinc-950/80 p-4 font-mono text-base sm:text-lg leading-relaxed">
            {promptText.split('').map((ch, idx) => {
              const typedCh = typingValue[idx];
              const cls =
                typedCh === undefined
                  ? idx === typingValue.length
                    ? 'bg-indigo-500/40 text-white'
                    : 'text-zinc-500'
                  : typedCh === ch
                    ? 'text-emerald-400'
                    : 'bg-rose-500/30 text-rose-300';
              return (
                <span key={idx} className={cls}>
                  {ch}
                </span>
              );
            })}
          </div>

          <input
            value={typingValue}
            disabled={phase !== 'playing'}
            onChange={(e) => {
              const val = e.target.value;
              setTypingValue(val);
              room.send('submit', { typed: val });
            }}
            placeholder="Start typing the sentence above..."
            className="w-full rounded-xl border border-white/15 bg-zinc-900 px-4 py-3 font-mono text-sm text-white focus:border-indigo-400 focus:outline-none"
          />

          {/* Live Leaderboard Progress */}
          <div className="space-y-2.5">
            {players.map((p) => {
              const sub = submissions[p.sessionId] as { pct?: number; wpm?: number } | undefined;
              const pct = sub?.pct ?? 0;
              const wpm = sub?.wpm ?? 0;
              return (
                <div key={p.sessionId} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-zinc-200">{p.nickname}</span>
                    <span className="font-mono text-zinc-400">
                      {wpm} WPM • {pct}%
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full transition-all duration-150"
                      style={{ width: `${pct}%`, backgroundColor: p.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ==================== 9. BOGGLE / ANAGRAM / WORD CHAIN / SPELLING BEE ====================
  const boggleOrBeeLetters = parseJson<string[]>(state.choicesJson, []);
  const myWords = (submissions[sessionId] as string[] | undefined) ?? [];
  const chainWords = (submissions.chain as string[] | undefined) ?? [];

  return (
    <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
      {renderTopBar()}
      {renderWinnerBanner()}

      <div className="grid w-full max-w-4xl grid-cols-1 gap-5 lg:grid-cols-[1fr_280px]">
        <div className="rounded-2xl border border-white/10 bg-[#111115]/95 p-5 shadow-2xl space-y-5">
          <div className="text-center text-sm font-semibold text-amber-300">{promptText}</div>

          {variant === 'boggle' && boggleOrBeeLetters.length === 16 && (
            <div className="mx-auto grid max-w-[280px] grid-cols-4 gap-2">
              {boggleOrBeeLetters.map((letter, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={phase !== 'playing'}
                  onClick={() => {
                    sfx.playClick();
                    setTextInput((prev) => prev + letter);
                  }}
                  className="aspect-square flex items-center justify-center rounded-xl border-2 border-white/15 bg-zinc-900 text-2xl font-black text-white shadow hover:border-indigo-400 hover:bg-indigo-500/20"
                >
                  {letter}
                </button>
              ))}
            </div>
          )}

          {variant === 'spelling_bee' && boggleOrBeeLetters.length > 0 && (
            <div className="flex flex-wrap justify-center gap-2">
              {boggleOrBeeLetters.map((letter, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={phase !== 'playing'}
                  onClick={() => {
                    sfx.playClick();
                    setTextInput((prev) => prev + letter);
                  }}
                  className={`flex h-12 w-12 items-center justify-center rounded-2xl border-2 text-lg font-black ${
                    idx === 0
                      ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                      : 'border-white/15 bg-zinc-900 text-white hover:border-indigo-400'
                  }`}
                >
                  {letter}
                </button>
              ))}
            </div>
          )}

          {variant === 'anagram_sprint' && maskedWord && (
            <div className="flex flex-wrap justify-center gap-2">
              {maskedWord.split(' ').map((ch, idx) => (
                <div
                  key={idx}
                  className="flex h-12 w-12 items-center justify-center rounded-xl border-2 border-indigo-400/40 bg-indigo-500/15 text-xl font-black text-white"
                >
                  {ch}
                </div>
              ))}
            </div>
          )}

          {variant === 'word_chain' && chainWords.length > 0 && (
            <div className="flex flex-wrap gap-1.5 rounded-xl bg-zinc-950/70 p-3 border border-white/10">
              {chainWords.map((w, i) => (
                <span key={i} className="rounded-lg bg-zinc-800 px-2.5 py-1 text-xs font-bold text-indigo-300">
                  {w}
                </span>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = textInput.trim();
              if (!clean) return;
              sfx.playMove();
              room.send('submit', { word: clean, guess: clean, text: clean });
              setTextInput('');
            }}
            className="flex gap-2"
          >
            <input
              value={textInput}
              disabled={phase !== 'playing'}
              onChange={(e) => setTextInput(e.target.value.toUpperCase())}
              placeholder="Type your word..."
              className="flex-1 rounded-xl border border-white/15 bg-zinc-900 px-4 py-2.5 font-mono text-sm font-bold uppercase text-white focus:border-indigo-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={phase !== 'playing' || !textInput.trim()}
              className="rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-bold text-white hover:bg-indigo-400 disabled:opacity-40"
            >
              Submit
            </button>
          </form>

          {myWords.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {myWords.map((w) => (
                <span
                  key={w}
                  className="rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-300"
                >
                  {w}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Live Leaderboard */}
        <div className="rounded-2xl border border-white/10 bg-[#111115]/95 p-4 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-zinc-400">Leaderboard</div>
          {players.map((p, idx) => (
            <div
              key={p.sessionId}
              className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-zinc-900/70 px-3 py-2"
            >
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-zinc-500">#{idx + 1}</span>
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: p.color }} />
                <span className="text-xs font-semibold text-zinc-200 truncate max-w-[120px]">
                  {p.nickname}
                </span>
              </div>
              <span className="text-sm font-black text-indigo-300 tabular-nums">{p.score}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

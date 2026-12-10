import { useEffect, useMemo, useRef, useState } from 'react';
import type { Room } from 'colyseus.js';
import type { GameDefinition } from '@omniplay/shared';
import { Clock, Crosshair, Gamepad2, RotateCcw, Trophy, Zap } from 'lucide-react';
import * as sfx from '../services/audio';

interface PlayerEntry {
  sessionId: string;
  nickname: string;
  color: string;
  score: number;
  isBot: boolean;
  seat: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface PoolBall {
  id: number;
  kind: 'cue' | 'solid' | 'stripe' | 'eight' | 'white' | 'black' | 'queen';
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  pocketed: boolean;
}

interface Brick {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  color: string;
}

interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ownerSeat: number;
  bounces: number;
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
          color: String(p.color ?? '#38bdf8'),
          score: Number(p.score ?? 0),
          isBot: Boolean(p.isBot),
          seat: Number(p.seat ?? 0),
          x: Number(p.x ?? 0),
          y: Number(p.y ?? 0),
          vx: Number(p.vx ?? 0),
          vy: Number(p.vy ?? 0),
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
          color: String(p.color ?? '#38bdf8'),
          score: Number(p.score ?? 0),
          isBot: Boolean(p.isBot),
          seat: Number(p.seat ?? 0),
          x: Number(p.x ?? 0),
          y: Number(p.y ?? 0),
          vx: Number(p.vx ?? 0),
          vy: Number(p.vy ?? 0),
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

const POOL_COLORS = [
  '#ffffff', '#facc15', '#2563eb', '#dc2626', '#7c3aed', '#f97316', '#16a34a', '#991b1b',
  '#111827', '#facc15', '#2563eb', '#dc2626', '#7c3aed', '#f97316', '#16a34a', '#991b1b',
];

const RPSLS_OPTIONS = [
  { id: 'rock', label: 'Rock', emoji: '✊' },
  { id: 'paper', label: 'Paper', emoji: '✋' },
  { id: 'scissors', label: 'Scissors', emoji: '✌️' },
  { id: 'lizard', label: 'Lizard', emoji: '🦎' },
  { id: 'spock', label: 'Spock', emoji: '🖖' },
];

export default function Arcade2DView({ room, state, sessionId, game }: ViewProps) {
  const variant = String(state.variant ?? game.variant ?? 'air_hockey');
  const width = Number(state.width ?? 800);
  const height = Number(state.height ?? 500);
  const timerSec = Number(state.timerSec ?? 120);
  const phase = String(state.phase ?? 'playing');
  const status = String(state.status ?? 'waiting');
  const scoreLeft = Number(state.scoreLeft ?? 0);
  const scoreRight = Number(state.scoreRight ?? 0);
  const winner = String(state.winner ?? '');

  const players = useMemo(() => extractPlayers(state.players), [state.players]);
  const me = useMemo(() => players.find((p) => p.sessionId === sessionId), [players, sessionId]);
  const mySeat = me?.seat ?? 0;
  const pLeft = useMemo(() => players.find((p) => p.seat === 0), [players]);
  const pRight = useMemo(() => players.find((p) => p.seat === 1), [players]);
  const entities = useMemo(
    () => parseJson<Record<string, unknown>>(state.entitiesJson, {}),
    [state.entitiesJson]
  );

  // Refs for 60 FPS canvas rendering without tearing down RAF loop
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveRef = useRef({
    variant,
    width,
    height,
    phase,
    status,
    ballX: Number(state.ballX ?? 400),
    ballY: Number(state.ballY ?? 250),
    players,
    entities,
    mySeat,
  });

  liveRef.current = {
    variant,
    width,
    height,
    phase,
    status,
    ballX: Number(state.ballX ?? 400),
    ballY: Number(state.ballY ?? 250),
    players,
    entities,
    mySeat,
  };

  // Drag-aim state for Pool 8-Ball & Carrom 2D
  const dragAimRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 400,
    y: 250,
  });
  const keysRef = useRef<{ up: boolean; down: boolean; left: boolean; right: boolean }>({
    up: false,
    down: false,
    left: false,
    right: false,
  });
  const lastInputSentRef = useRef<number>(0);

  // Local RPSLS picked indicator
  const [rpsPicked, setRpsPicked] = useState<string>('');

  // Sound cues on score / win
  const prevScoreRef = useRef<number>(scoreLeft + scoreRight);
  const prevStatusRef = useRef<string>(status);
  useEffect(() => {
    const total = scoreLeft + scoreRight;
    if (total > prevScoreRef.current) {
      sfx.playCapture();
      setRpsPicked('');
    }
    prevScoreRef.current = total;
  }, [scoreLeft, scoreRight]);

  useEffect(() => {
    if (status === 'finished' && prevStatusRef.current !== 'finished') {
      sfx.playWin();
    }
    prevStatusRef.current = status;
  }, [status]);

  // Keyboard controls (WASD / Arrows / Space)
  useEffect(() => {
    const sendKeys = () => {
      const k = keysRef.current;
      room.send('input', { up: k.up, down: k.down, left: k.left, right: k.right });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (liveRef.current.status !== 'playing') return;
      const v = liveRef.current.variant;

      if (v === 'snake_battle' || v === 'light_cycles') {
        const dirMap: Record<string, 'up' | 'down' | 'left' | 'right'> = {
          ArrowUp: 'up',
          KeyW: 'up',
          ArrowDown: 'down',
          KeyS: 'down',
          ArrowLeft: 'left',
          KeyA: 'left',
          ArrowRight: 'right',
          KeyD: 'right',
        };
        const dir = dirMap[e.code];
        if (dir) {
          e.preventDefault();
          room.send('input', { dir });
        }
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (v === 'tank_duel') {
          sfx.playClick();
          room.send('action', {});
        } else if (v === 'sumo_push') {
          sfx.playMove();
          room.send('action', { type: 'dash' });
        } else if (v === 'reaction_duel') {
          sfx.playClick();
          room.send('action', { type: 'react' });
        }
        return;
      }

      let changed = false;
      if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (!keysRef.current.up) { keysRef.current.up = true; changed = true; }
      }
      if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        if (!keysRef.current.down) { keysRef.current.down = true; changed = true; }
      }
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        if (!keysRef.current.left) { keysRef.current.left = true; changed = true; }
      }
      if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        if (!keysRef.current.right) { keysRef.current.right = true; changed = true; }
      }
      if (changed) sendKeys();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      let changed = false;
      if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        if (keysRef.current.up) { keysRef.current.up = false; changed = true; }
      }
      if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        if (keysRef.current.down) { keysRef.current.down = false; changed = true; }
      }
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        if (keysRef.current.left) { keysRef.current.left = false; changed = true; }
      }
      if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        if (keysRef.current.right) { keysRef.current.right = false; changed = true; }
      }
      if (changed) sendKeys();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [room]);

  // 60 FPS Canvas Render Loop
  useEffect(() => {
    let rafId = 0;

    const renderFrame = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const cur = liveRef.current;
          const W = cur.width;
          const H = cur.height;
          const ent = cur.entities;

          // Base dark neon arena background
          ctx.fillStyle = '#09090f';
          ctx.fillRect(0, 0, W, H);

          // Subtle tactical grid
          ctx.strokeStyle = 'rgba(255,255,255,0.035)';
          ctx.lineWidth = 1;
          for (let gx = 40; gx < W; gx += 40) {
            ctx.beginPath();
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, H);
            ctx.stroke();
          }
          for (let gy = 40; gy < H; gy += 40) {
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.lineTo(W, gy);
            ctx.stroke();
          }

          const p0 = cur.players.find((p) => p.seat === 0);
          const p1 = cur.players.find((p) => p.seat === 1);

          // ---- PADDLE / AIR HOCKEY / PONG / TENNIS / SOCCER / BRICK BREAKER ----
          if (
            cur.variant === 'air_hockey' ||
            cur.variant === 'neon_pong' ||
            cur.variant === 'table_tennis' ||
            cur.variant === 'air_soccer' ||
            cur.variant === 'brick_breaker_vs'
          ) {
            if (cur.variant === 'air_soccer') {
              ctx.fillStyle = '#0c291c';
              ctx.fillRect(0, 0, W, H);
            } else if (cur.variant === 'table_tennis') {
              ctx.fillStyle = '#0c1f3a';
              ctx.fillRect(0, 0, W, H);
            }

            // Center line & circle
            ctx.save();
            ctx.setLineDash([10, 10]);
            ctx.strokeStyle = 'rgba(255,255,255,0.18)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(W / 2, 0);
            ctx.lineTo(W / 2, H);
            ctx.stroke();
            ctx.restore();

            ctx.beginPath();
            ctx.arc(W / 2, H / 2, 64, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(255,255,255,0.15)';
            ctx.lineWidth = 2;
            ctx.stroke();

            // Goal posts for air_hockey & air_soccer
            if (cur.variant === 'air_hockey' || cur.variant === 'air_soccer') {
              ctx.fillStyle = 'rgba(56,189,248,0.22)';
              ctx.fillRect(0, 165, 10, 170);
              ctx.fillStyle = 'rgba(244,63,94,0.22)';
              ctx.fillRect(W - 10, 165, 10, 170);
            }

            // Bricks for brick_breaker_vs
            if (cur.variant === 'brick_breaker_vs') {
              const bricks = (ent.bricks as Brick[] | undefined) ?? [];
              for (const br of bricks) {
                ctx.fillStyle = br.color;
                ctx.beginPath();
                ctx.roundRect(br.x, br.y, br.w, br.h, 6);
                ctx.fill();
                ctx.strokeStyle = 'rgba(255,255,255,0.3)';
                ctx.lineWidth = 1.5;
                ctx.stroke();
              }
            }

            // Players (mallets vs paddles)
            const isMallet = cur.variant === 'air_hockey' || cur.variant === 'air_soccer';
            for (const p of [p0, p1]) {
              if (!p) continue;
              ctx.save();
              ctx.shadowColor = p.color;
              ctx.shadowBlur = 18;
              ctx.fillStyle = p.color;
              if (isMallet) {
                ctx.beginPath();
                ctx.arc(p.x, p.y, 26, 0, Math.PI * 2);
                ctx.fill();
                ctx.beginPath();
                ctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
                ctx.fillStyle = '#09090b';
                ctx.fill();
              } else {
                ctx.beginPath();
                ctx.roundRect(p.x - 8, p.y - 48, 16, 96, 8);
                ctx.fill();
              }
              ctx.restore();
            }

            // Puck / Ball
            ctx.save();
            ctx.shadowColor = '#f8fafc';
            ctx.shadowBlur = 16;
            ctx.beginPath();
            ctx.arc(cur.ballX, cur.ballY, 12, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            ctx.restore();
          }

          // ---- POOL 8-BALL & CARROM 2D ----
          else if (cur.variant === 'pool_8ball' || cur.variant === 'carrom_2d') {
            const isCarrom = cur.variant === 'carrom_2d';
            ctx.fillStyle = isCarrom ? '#4a2c18' : '#14532d';
            ctx.fillRect(0, 0, W, H);
            ctx.fillStyle = isCarrom ? '#e8cfa6' : '#166534';
            ctx.fillRect(isCarrom ? 170 : 24, 24, isCarrom ? 460 : W - 48, H - 48);

            const pockets = (ent.pockets as Array<{ x: number; y: number }> | undefined) ?? [];
            for (const pk of pockets) {
              ctx.beginPath();
              ctx.arc(pk.x, pk.y, 20, 0, Math.PI * 2);
              ctx.fillStyle = '#09090b';
              ctx.fill();
            }

            const balls = (ent.balls as PoolBall[] | undefined) ?? [];
            for (const b of balls) {
              if (b.pocketed) continue;
              ctx.beginPath();
              ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
              if (b.kind === 'cue') ctx.fillStyle = '#f8fafc';
              else if (b.kind === 'queen') ctx.fillStyle = '#e11d48';
              else if (b.kind === 'white') ctx.fillStyle = '#fef3c7';
              else if (b.kind === 'black' || b.kind === 'eight') ctx.fillStyle = '#18181b';
              else ctx.fillStyle = POOL_COLORS[b.id % POOL_COLORS.length];
              ctx.fill();
              ctx.strokeStyle = b.kind === 'stripe' ? '#ffffff' : 'rgba(0,0,0,0.4)';
              ctx.lineWidth = b.kind === 'stripe' ? 3 : 1.5;
              ctx.stroke();
            }

            // Aim line when dragging
            const cue = balls.find((b) => b.kind === 'cue' && !b.pocketed);
            if (cue && dragAimRef.current.active && !ent.moving && Number(ent.turnSeat ?? 0) === cur.mySeat) {
              const dx = cue.x - dragAimRef.current.x;
              const dy = cue.y - dragAimRef.current.y;
              const ang = Math.atan2(dy, dx);
              const dist = Math.min(180, Math.hypot(dx, dy));
              ctx.save();
              ctx.setLineDash([8, 6]);
              ctx.strokeStyle = '#38bdf8';
              ctx.lineWidth = 3;
              ctx.beginPath();
              ctx.moveTo(cue.x, cue.y);
              ctx.lineTo(cue.x + Math.cos(ang) * (dist * 1.4), cue.y + Math.sin(ang) * (dist * 1.4));
              ctx.stroke();
              ctx.restore();
            }
          }

          // ---- SNAKE BATTLE & LIGHT CYCLES ----
          else if (cur.variant === 'snake_battle' || cur.variant === 'light_cycles') {
            const cols = Number(ent.cols ?? 40);
            const rows = Number(ent.rows ?? 25);
            const cw = W / cols;
            const ch = H / rows;
            const snakes =
              (ent.snakes as Array<{ seat: number; body: Array<{ x: number; y: number }> }> | undefined) ?? [];
            const food = ent.food as { x: number; y: number } | null | undefined;

            if (food) {
              ctx.save();
              ctx.shadowColor = '#f59e0b';
              ctx.shadowBlur = 14;
              ctx.fillStyle = '#fbbf24';
              ctx.beginPath();
              ctx.arc(food.x * cw + cw / 2, food.y * ch + ch / 2, Math.min(cw, ch) * 0.42, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }

            for (const s of snakes) {
              const col = s.seat === 0 ? '#38bdf8' : '#f43f5e';
              s.body.forEach((seg, idx) => {
                ctx.fillStyle = idx === 0 ? '#ffffff' : col;
                ctx.fillRect(seg.x * cw + 1.5, seg.y * ch + 1.5, cw - 3, ch - 3);
              });
            }
          }

          // ---- TANK DUEL ----
          else if (cur.variant === 'tank_duel') {
            const walls = (ent.walls as Array<{ x: number; y: number; w: number; h: number }> | undefined) ?? [];
            const angles = (ent.angles as Record<string, number> | undefined) ?? {};
            const bullets = (ent.bullets as Bullet[] | undefined) ?? [];

            ctx.fillStyle = '#3f3f46';
            for (const w of walls) {
              ctx.beginPath();
              ctx.roundRect(w.x, w.y, w.w, w.h, 6);
              ctx.fill();
            }

            for (const p of [p0, p1]) {
              if (!p) continue;
              const ang = angles[String(p.seat)] ?? 0;
              ctx.save();
              ctx.translate(p.x, p.y);
              ctx.rotate(ang);
              ctx.fillStyle = p.color;
              ctx.beginPath();
              ctx.roundRect(-20, -16, 40, 32, 6);
              ctx.fill();
              ctx.fillStyle = '#e4e4e7';
              ctx.fillRect(6, -4, 24, 8);
              ctx.restore();
            }

            ctx.fillStyle = '#fbbf24';
            for (const b of bullets) {
              ctx.beginPath();
              ctx.arc(b.x, b.y, 5, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // ---- SUMO PUSH ----
          else if (cur.variant === 'sumo_push') {
            const rx = Number(ent.ringX ?? 400);
            const ry = Number(ent.ringY ?? 250);
            const rr = Number(ent.ringR ?? 210);
            ctx.beginPath();
            ctx.arc(rx, ry, rr, 0, Math.PI * 2);
            ctx.fillStyle = '#292524';
            ctx.fill();
            ctx.lineWidth = 8;
            ctx.strokeStyle = '#f59e0b';
            ctx.stroke();

            for (const p of [p0, p1]) {
              if (!p) continue;
              ctx.save();
              ctx.shadowColor = p.color;
              ctx.shadowBlur = 14;
              ctx.beginPath();
              ctx.arc(p.x, p.y, 26, 0, Math.PI * 2);
              ctx.fillStyle = p.color;
              ctx.fill();
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 3;
              ctx.stroke();
              ctx.restore();
            }
          }

          // ---- REACTION DUEL ----
          else if (cur.variant === 'reaction_duel') {
            const isGo = cur.phase === 'go';
            ctx.fillStyle = isGo ? '#059669' : '#7f1d1d';
            ctx.fillRect(0, 0, W, H);
            ctx.fillStyle = '#ffffff';
            ctx.font = '900 72px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(isGo ? 'CLICK / SPACE NOW!' : 'WAIT FOR GREEN...', W / 2, H / 2);
            ctx.font = '600 20px system-ui, sans-serif';
            ctx.fillStyle = 'rgba(255,255,255,0.85)';
            ctx.fillText(String(ent.lastResult ?? ''), W / 2, H / 2 + 64);
          }

          // ---- PENALTY SHOOTOUT ----
          else if (cur.variant === 'penalty_shootout') {
            ctx.fillStyle = '#14532d';
            ctx.fillRect(0, 0, W, H);
            // Goal frame
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 6;
            ctx.strokeRect(200, 60, 400, 120);
            // 5 Target Zones
            for (let z = 0; z < 5; z++) {
              ctx.strokeStyle = 'rgba(255,255,255,0.22)';
              ctx.lineWidth = 1.5;
              ctx.strokeRect(200 + z * 80, 60, 80, 120);
              ctx.fillStyle = 'rgba(255,255,255,0.45)';
              ctx.font = '700 18px system-ui, sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText(String(z + 1), 240 + z * 80, 126);
            }
            // Goalkeeper
            const kx = Number(ent.keeperX ?? 400);
            ctx.fillStyle = '#f43f5e';
            ctx.beginPath();
            ctx.roundRect(kx - 26, 98, 52, 64, 12);
            ctx.fill();
            // Soccer Ball
            ctx.beginPath();
            ctx.arc(cur.ballX, cur.ballY, 16, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            ctx.strokeStyle = '#18181b';
            ctx.lineWidth = 2;
            ctx.stroke();
          }

          // ---- RPSLS ----
          else if (cur.variant === 'rpsls') {
            const revealed = (ent.revealed as Record<string, string> | undefined) ?? {};
            ctx.fillStyle = '#ffffff';
            ctx.font = '800 32px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(String(ent.outcome ?? 'Choose your throw!'), W / 2, 160);
            ctx.font = '700 22px system-ui, sans-serif';
            ctx.fillStyle = '#38bdf8';
            ctx.fillText(`P1: ${(revealed['0'] ?? '—').toUpperCase()}`, W * 0.3, 280);
            ctx.fillStyle = '#f43f5e';
            ctx.fillText(`P2: ${(revealed['1'] ?? '—').toUpperCase()}`, W * 0.7, 280);
          }
        }
      }
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const toCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: width / 2, y: height / 2 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * width,
      y: ((e.clientY - rect.top) / rect.height) * height,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (status !== 'playing') return;
    const pt = toCanvasCoords(e);

    if (variant === 'pool_8ball' || variant === 'carrom_2d') {
      if (dragAimRef.current.active) {
        dragAimRef.current.x = pt.x;
        dragAimRef.current.y = pt.y;
      }
      return;
    }

    const now = performance.now();
    if (now - lastInputSentRef.current < 28) return;
    lastInputSentRef.current = now;

    if (
      variant === 'air_hockey' ||
      variant === 'neon_pong' ||
      variant === 'table_tennis' ||
      variant === 'air_soccer' ||
      variant === 'brick_breaker_vs'
    ) {
      room.send('input', { targetX: pt.x, targetY: pt.y });
    } else if (variant === 'tank_duel' && me) {
      const ang = Math.atan2(pt.y - me.y, pt.x - me.x);
      room.send('input', { angle: ang });
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (status !== 'playing') return;
    const pt = toCanvasCoords(e);

    if (variant === 'pool_8ball' || variant === 'carrom_2d') {
      dragAimRef.current = { active: true, x: pt.x, y: pt.y };
    } else if (variant === 'tank_duel' && me) {
      const ang = Math.atan2(pt.y - me.y, pt.x - me.x);
      sfx.playClick();
      room.send('action', { angle: ang });
    } else if (variant === 'sumo_push') {
      sfx.playMove();
      room.send('action', { type: 'dash' });
    } else if (variant === 'reaction_duel') {
      sfx.playClick();
      room.send('action', { type: 'react' });
    } else if (variant === 'penalty_shootout' && pt.y <= 210 && pt.x >= 200 && pt.x <= 600) {
      const zone = Math.max(0, Math.min(4, Math.floor((pt.x - 200) / 80)));
      sfx.playMove();
      room.send('action', { zone });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragAimRef.current.active) return;
    dragAimRef.current.active = false;
    if (variant !== 'pool_8ball' && variant !== 'carrom_2d') return;
    const pt = toCanvasCoords(e);
    const balls = (entities.balls as PoolBall[] | undefined) ?? [];
    const cue = balls.find((b) => b.kind === 'cue');
    if (!cue) return;
    const dx = cue.x - pt.x;
    const dy = cue.y - pt.y;
    const angle = Math.atan2(dy, dx);
    const power = Math.max(160, Math.min(820, Math.hypot(dx, dy) * 4.5));
    sfx.playCapture();
    room.send('action', { angle, power });
  };

  const controlsHint = useMemo(() => {
    if (variant === 'pool_8ball' || variant === 'carrom_2d') return 'Drag back from cue ball & release to shoot!';
    if (variant === 'snake_battle' || variant === 'light_cycles') return 'Steer with WASD or Arrow keys';
    if (variant === 'tank_duel') return 'Move: WASD/Arrows • Aim: Mouse • Fire: Click or Space';
    if (variant === 'sumo_push') return 'Move: WASD/Arrows • Dash Push: Space or Click';
    if (variant === 'reaction_duel') return 'Wait for GREEN signal, then Click or press Space!';
    if (variant === 'penalty_shootout') return 'Click a goal zone (1–5) to shoot or dive!';
    if (variant === 'rpsls') return 'Pick Rock, Paper, Scissors, Lizard, or Spock below!';
    return 'Move with Mouse/Touch or WASD/Arrow keys';
  }, [variant]);

  return (
    <div className="flex h-full w-full flex-col items-center justify-start overflow-y-auto p-4">
      {/* Live Scoreboard */}
      <div className="w-full max-w-4xl mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#111115]/95 px-5 py-3 shadow-lg">
        <div className="flex items-center gap-3">
          <span className="h-3.5 w-3.5 rounded-full bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.8)]" />
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              {pLeft?.nickname ?? 'Player 1'} {mySeat === 0 ? '(You)' : ''}
            </div>
            <div className="text-2xl font-black text-white tabular-nums">{scoreLeft}</div>
          </div>
        </div>

        <div className="flex flex-col items-center">
          <div className="flex items-center gap-1.5 font-mono text-lg font-black text-amber-300 tabular-nums">
            <Clock className="h-4 w-4" />
            {Math.floor(timerSec / 60)}:{String(timerSec % 60).padStart(2, '0')}
          </div>
          <span className="text-[11px] text-zinc-400 flex items-center gap-1">
            <Gamepad2 className="h-3 w-3 text-indigo-400" />
            {controlsHint}
          </span>
        </div>

        <div className="flex items-center gap-3 text-right">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              {pRight?.nickname ?? 'Arcade AI'} {mySeat === 1 ? '(You)' : ''}
            </div>
            <div className="text-2xl font-black text-white tabular-nums">{scoreRight}</div>
          </div>
          <span className="h-3.5 w-3.5 rounded-full bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.8)]" />
        </div>
      </div>

      {/* Arena Canvas */}
      <div className="relative w-full max-w-4xl overflow-hidden rounded-3xl border-2 border-white/15 bg-black shadow-2xl">
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          onPointerMove={handlePointerMove}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          className="block w-full h-auto aspect-[8/5] cursor-crosshair touch-none select-none"
        />

        {status === 'finished' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/75 backdrop-blur-sm gap-4">
            <div className="flex items-center gap-2.5 text-2xl font-black text-amber-300">
              <Trophy className="h-7 w-7" />
              <span>{winner ? `${winner} Wins!` : 'Match Finished!'}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                sfx.playClick();
                room.send('rematch');
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-6 py-2.5 text-sm font-bold text-white shadow-lg hover:bg-indigo-400"
            >
              <RotateCcw className="h-4 w-4" />
              Play Again
            </button>
          </div>
        )}
      </div>

      {/* Mode-specific interactive action bars */}
      {variant === 'penalty_shootout' && status === 'playing' && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <span className="text-xs text-zinc-400 mr-1">{String(entities.message ?? 'Pick a zone:')}</span>
          {[0, 1, 2, 3, 4].map((z) => (
            <button
              key={z}
              type="button"
              onClick={() => {
                sfx.playMove();
                room.send('action', { zone: z });
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-zinc-900 px-3.5 py-2 text-xs font-bold text-white hover:border-emerald-400 hover:bg-emerald-500/20"
            >
              <Crosshair className="h-3.5 w-3.5 text-emerald-400" />
              Zone {z + 1}
            </button>
          ))}
        </div>
      )}

      {variant === 'rpsls' && status === 'playing' && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {RPSLS_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                sfx.playClick();
                setRpsPicked(opt.id);
                room.send('action', { choice: opt.id });
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-sm font-bold transition-all ${
                rpsPicked === opt.id
                  ? 'border-indigo-400 bg-indigo-500/25 text-white'
                  : 'border-white/15 bg-zinc-900 text-zinc-200 hover:border-indigo-400/60'
              }`}
            >
              <span>{opt.emoji}</span>
              <span>{opt.label}</span>
            </button>
          ))}
        </div>
      )}

      {(variant === 'snake_battle' || variant === 'light_cycles') && status === 'playing' && (
        <div className="mt-3 flex items-center gap-2">
          {(['left', 'up', 'down', 'right'] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              onClick={() => room.send('input', { dir })}
              className="rounded-xl border border-white/15 bg-zinc-900 px-3.5 py-1.5 text-xs font-bold uppercase text-zinc-200 hover:border-sky-400"
            >
              {dir}
            </button>
          ))}
        </div>
      )}

      {(variant === 'sumo_push' || variant === 'reaction_duel') && status === 'playing' && (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => {
              sfx.playClick();
              room.send('action', { type: variant === 'sumo_push' ? 'dash' : 'react' });
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-6 py-2.5 text-sm font-black text-zinc-950 shadow-lg hover:bg-amber-300"
          >
            <Zap className="h-4 w-4" />
            {variant === 'sumo_push' ? 'DASH PUSH (SPACE)' : 'REACT NOW (SPACE)'}
          </button>
        </div>
      )}
    </div>
  );
}

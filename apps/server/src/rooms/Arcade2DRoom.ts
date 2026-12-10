import colyseus from 'colyseus';
import type { Client } from 'colyseus';
const { Room } = colyseus;
import {
  Arcade2DState,
  ArcadePlayerSchema,
  ArcadeChatSchema,
} from '../schemas/ClubArcadeState.js';

interface JoinOptions {
  nickname?: string;
  color?: string;
  roomCode?: string;
  gameId?: string;
  variant?: string;
}

interface InputState {
  targetX?: number;
  targetY?: number;
  up?: boolean;
  down?: boolean;
  left?: boolean;
  right?: boolean;
  angle?: number;
  dir?: 'up' | 'down' | 'left' | 'right';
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

const RPSLS_BEATS: Record<string, string[]> = {
  rock: ['scissors', 'lizard'],
  paper: ['rock', 'spock'],
  scissors: ['paper', 'lizard'],
  lizard: ['spock', 'paper'],
  spock: ['scissors', 'rock'],
};

export class Arcade2DRoom extends Room<Arcade2DState> {
  maxClients = 2;
  private inputs: Record<number, InputState> = { 0: {}, 1: {} };
  private entities: Record<string, unknown> = {};
  private accumulatorMs: number = 0;
  private secAccumulatorMs: number = 0;
  private snakeStepMs: number = 0;
  private lastHitterSeat: number = 0;
  private botCooldownMs: number = 0;
  private reactionDelayMs: number = 0;
  private reactionStartAt: number = 0;
  private winTarget: number = 7;

  onCreate(options: JoinOptions) {
    this.setState(new Arcade2DState());
    this.state.roomCode = (options.roomCode || 'CLUB').toUpperCase();
    this.state.gameId = options.gameId || 'air-hockey';
    this.state.variant = this.normalizeVariant(options.variant || options.gameId || 'air_hockey');
    this.state.width = 800;
    this.state.height = 500;
    this.state.timerSec = 120;
    this.state.status = 'waiting';
    this.state.phase = 'playing';

    this.registerMessages();
    this.setSimulationInterval((dt) => this.updateSimulation(dt), 1000 / 60);
  }

  private normalizeVariant(raw: string): string {
    const v = raw.toLowerCase().replace(/-/g, '_');
    if (v.includes('hockey')) return 'air_hockey';
    if (v.includes('pong')) return 'neon_pong';
    if (v.includes('tennis')) return 'table_tennis';
    if (v.includes('soccer')) return 'air_soccer';
    if (v.includes('pool') || v.includes('8ball')) return 'pool_8ball';
    if (v.includes('carrom')) return 'carrom_2d';
    if (v.includes('snake')) return 'snake_battle';
    if (v.includes('light') || v.includes('cycle') || v.includes('tron')) return 'light_cycles';
    if (v.includes('brick')) return 'brick_breaker_vs';
    if (v.includes('tank')) return 'tank_duel';
    if (v.includes('sumo')) return 'sumo_push';
    if (v.includes('reaction')) return 'reaction_duel';
    if (v.includes('penalty')) return 'penalty_shootout';
    if (v.includes('rps')) return 'rpsls';
    return 'air_hockey';
  }

  onJoin(client: Client, options: JoinOptions) {
    // If a bot is holding seat 1, replace it with the joining human!
    const existingBot = this.findBot();
    let seat = this.nextFreeSeat();
    if (seat >= 2 && existingBot) {
      seat = existingBot.seat;
      this.state.players.delete(existingBot.sessionId);
    }

    const player = new ArcadePlayerSchema();
    player.sessionId = client.sessionId;
    player.nickname = (options.nickname || `Player ${seat + 1}`).slice(0, 20);
    player.color = options.color || (seat === 0 ? '#38bdf8' : '#f43f5e');
    player.seat = seat;
    player.ready = true;
    player.score = 0;
    player.isBot = false;
    player.x = seat === 0 ? 120 : this.state.width - 120;
    player.y = this.state.height / 2;

    this.state.players.set(client.sessionId, player);
    this.addChat('System', `${player.nickname} entered the arena.`);

    // Auto-add AI opponent if solo so the player can play immediately
    if (this.state.players.size === 1) {
      this.spawnBot();
    }

    if (this.state.status === 'waiting') {
      this.startMatch();
    }
  }

  onLeave(client: Client) {
    const p = this.state.players.get(client.sessionId);
    if (p) {
      this.addChat('System', `${p.nickname} left the arena.`);
      this.state.players.delete(client.sessionId);
    }
    const humans = Array.from(this.state.players.values()).filter((pl) => !pl.isBot);
    if (humans.length === 0) {
      this.state.status = 'waiting';
    } else if (this.state.players.size === 1) {
      this.spawnBot();
    }
  }

  private findBot(): ArcadePlayerSchema | undefined {
    let bot: ArcadePlayerSchema | undefined;
    this.state.players.forEach((p) => {
      if (p.isBot) bot = p;
    });
    return bot;
  }

  private nextFreeSeat(): number {
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.seat));
    if (!used.has(0)) return 0;
    if (!used.has(1)) return 1;
    return 2;
  }

  private getPlayerBySeat(seat: number): ArcadePlayerSchema | undefined {
    let found: ArcadePlayerSchema | undefined;
    this.state.players.forEach((p) => {
      if (p.seat === seat) found = p;
    });
    return found;
  }

  private spawnBot() {
    if (this.state.players.size >= 2) return;
    const seat = this.nextFreeSeat();
    const botId = `bot_${seat}_${Date.now().toString(36)}`;
    const bot = new ArcadePlayerSchema();
    bot.sessionId = botId;
    bot.nickname = 'Arcade AI';
    bot.color = seat === 0 ? '#38bdf8' : '#f43f5e';
    bot.seat = seat;
    bot.ready = true;
    bot.score = 0;
    bot.isBot = true;
    bot.x = seat === 0 ? 120 : this.state.width - 120;
    bot.y = this.state.height / 2;
    this.state.players.set(botId, bot);
    this.addChat('System', 'Arcade AI joined as your opponent.');
  }

  private addChat(sender: string, text: string) {
    const clean = text.trim().slice(0, 240);
    if (!clean) return;
    const msg = new ArcadeChatSchema();
    msg.id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    msg.sender = sender;
    msg.text = clean;
    msg.timestamp = Date.now();
    this.state.chat.push(msg);
    while (this.state.chat.length > 60) this.state.chat.shift();
  }

  private registerMessages() {
    this.onMessage('chat', (client, payload: { text?: string }) => {
      const p = this.state.players.get(client.sessionId);
      if (p && payload?.text) this.addChat(p.nickname, String(payload.text));
    });

    this.onMessage('add_bot', () => {
      this.spawnBot();
      if (this.state.status === 'waiting') this.startMatch();
    });

    this.onMessage('rematch', () => {
      this.startMatch();
      this.addChat('System', 'Rematch started!');
    });

    this.onMessage('switch_game', (client, payload: { gameId?: string; variant?: string }) => {
      const p = this.state.players.get(client.sessionId);
      if (!payload?.gameId) return;
      this.broadcast('switch_game', {
        gameId: payload.gameId,
        variant: payload.variant || payload.gameId,
        roomCode: this.state.roomCode,
        requestedBy: p?.nickname || 'Host',
      });
    });

    this.onMessage('input', (client, payload: InputState) => {
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      this.inputs[p.seat] = { ...this.inputs[p.seat], ...(payload || {}) };
    });

    this.onMessage('action', (client, payload: Record<string, unknown>) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.status !== 'playing') return;
      this.handleAction(p.seat, payload || {});
    });
  }

  private startMatch() {
    this.state.status = 'playing';
    this.state.phase = 'playing';
    this.state.winner = '';
    this.state.scoreLeft = 0;
    this.state.scoreRight = 0;
    this.state.timerSec = 120;
    this.inputs = { 0: {}, 1: {} };
    this.state.players.forEach((p) => {
      p.score = 0;
    });

    switch (this.state.variant) {
      case 'air_hockey':
      case 'neon_pong':
      case 'table_tennis':
        this.winTarget = 7;
        this.resetBall(Math.random() < 0.5 ? 1 : -1);
        this.resetPaddles();
        this.entities = { mode: this.state.variant, paddleH: 96, paddleW: 16 };
        break;
      case 'air_soccer':
        this.winTarget = 5;
        this.resetBall(0);
        this.resetPaddles();
        this.entities = { mode: 'air_soccer', goalTop: 175, goalBottom: 325 };
        break;
      case 'pool_8ball':
        this.winTarget = 8;
        this.initPoolBalls();
        break;
      case 'carrom_2d':
        this.winTarget = 9;
        this.initCarromEntities();
        break;
      case 'snake_battle':
      case 'light_cycles':
        this.winTarget = 5;
        this.initSnakeRound();
        break;
      case 'brick_breaker_vs':
        this.winTarget = 200;
        this.initBrickBreaker();
        break;
      case 'tank_duel':
        this.winTarget = 5;
        this.initTankRound();
        break;
      case 'sumo_push':
        this.winTarget = 5;
        this.initSumoRound();
        break;
      case 'reaction_duel':
        this.winTarget = 5;
        this.initReactionRound();
        break;
      case 'penalty_shootout':
        this.winTarget = 5;
        this.initPenaltyRound(0);
        break;
      case 'rpsls':
        this.winTarget = 3;
        this.entities = {
          mode: 'rpsls',
          round: 1,
          choices: {},
          revealed: {},
          outcome: 'Choose your throw!',
        };
        break;
    }

    this.syncEntities();
  }

  private resetPaddles() {
    const p0 = this.getPlayerBySeat(0);
    const p1 = this.getPlayerBySeat(1);
    if (p0) {
      p0.x = this.state.variant === 'air_hockey' || this.state.variant === 'air_soccer' ? 140 : 36;
      p0.y = this.state.height / 2;
      p0.vx = 0;
      p0.vy = 0;
    }
    if (p1) {
      p1.x = this.state.variant === 'air_hockey' || this.state.variant === 'air_soccer'
        ? this.state.width - 140
        : this.state.width - 36;
      p1.y = this.state.height / 2;
      p1.vx = 0;
      p1.vy = 0;
    }
  }

  private resetBall(dirX: number) {
    this.state.ballX = this.state.width / 2;
    this.state.ballY = this.state.height / 2;
    if (dirX === 0) {
      this.state.ballVx = 0;
      this.state.ballVy = 0;
    } else {
      const speed = this.state.variant === 'table_tennis' ? 420 : 360;
      const angle = (Math.random() * 0.7 - 0.35);
      this.state.ballVx = Math.cos(angle) * speed * dirX;
      this.state.ballVy = Math.sin(angle) * speed;
    }
  }

  private initPoolBalls() {
    const balls: PoolBall[] = [];
    balls.push({ id: 0, kind: 'cue', x: 210, y: 250, vx: 0, vy: 0, r: 11, pocketed: false });
    const startX = 540;
    const startY = 250;
    let id = 1;
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col <= row; col++) {
        const bx = startX + row * 21;
        const by = startY + (col - row / 2) * 23;
        const kind = id === 8 ? 'eight' : id < 8 ? 'solid' : 'stripe';
        balls.push({ id, kind, x: bx, y: by, vx: 0, vy: 0, r: 11, pocketed: false });
        id++;
      }
    }
    this.entities = {
      mode: 'pool_8ball',
      turnSeat: 0,
      moving: false,
      balls,
      pockets: [
        { x: 24, y: 24 }, { x: 400, y: 20 }, { x: 776, y: 24 },
        { x: 24, y: 476 }, { x: 400, y: 480 }, { x: 776, y: 476 },
      ],
      message: 'Seat 1 to break!',
    };
    this.state.ballX = 210;
    this.state.ballY = 250;
  }

  private initCarromEntities() {
    const balls: PoolBall[] = [];
    const cx = 400;
    const cy = 250;
    balls.push({ id: 0, kind: 'cue', x: cx, y: 420, vx: 0, vy: 0, r: 14, pocketed: false });
    balls.push({ id: 99, kind: 'queen', x: cx, y: cy, vx: 0, vy: 0, r: 11, pocketed: false });
    let id = 1;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      balls.push({
        id: id++,
        kind: i % 2 === 0 ? 'white' : 'black',
        x: cx + Math.cos(a) * 24,
        y: cy + Math.sin(a) * 24,
        vx: 0, vy: 0, r: 11, pocketed: false,
      });
    }
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      balls.push({
        id: id++,
        kind: i % 2 === 0 ? 'white' : 'black',
        x: cx + Math.cos(a) * 48,
        y: cy + Math.sin(a) * 48,
        vx: 0, vy: 0, r: 11, pocketed: false,
      });
    }
    this.entities = {
      mode: 'carrom_2d',
      turnSeat: 0,
      moving: false,
      balls,
      pockets: [
        { x: 170, y: 30 }, { x: 630, y: 30 },
        { x: 170, y: 470 }, { x: 630, y: 470 },
      ],
      message: 'Seat 1 to strike!',
    };
  }

  private initSnakeRound() {
    const isCycles = this.state.variant === 'light_cycles';
    this.entities = {
      mode: this.state.variant,
      cols: 40,
      rows: 25,
      snakes: [
        { seat: 0, dir: 'right', body: [{ x: 6, y: 12 }, { x: 5, y: 12 }, { x: 4, y: 12 }] },
        { seat: 1, dir: 'left', body: [{ x: 33, y: 12 }, { x: 34, y: 12 }, { x: 35, y: 12 }] },
      ],
      food: isCycles ? null : { x: 20, y: 12 },
    };
    this.inputs[0].dir = 'right';
    this.inputs[1].dir = 'left';
  }

  private initBrickBreaker() {
    const bricks: Brick[] = [];
    const colors = ['#f43f5e', '#f59e0b', '#10b981', '#38bdf8', '#a855f7'];
    let id = 1;
    for (let c = 0; c < 5; c++) {
      for (let r = 0; r < 7; r++) {
        bricks.push({
          id: id++,
          x: 290 + c * 46,
          y: 45 + r * 60,
          w: 38,
          h: 48,
          hp: 1,
          color: colors[c % colors.length],
        });
      }
    }
    this.resetPaddles();
    this.resetBall(Math.random() < 0.5 ? 1 : -1);
    this.entities = { mode: 'brick_breaker_vs', bricks, paddleH: 100, paddleW: 16 };
  }

  private initTankRound() {
    const p0 = this.getPlayerBySeat(0);
    const p1 = this.getPlayerBySeat(1);
    if (p0) { p0.x = 110; p0.y = 250; }
    if (p1) { p1.x = 690; p1.y = 250; }
    this.entities = {
      mode: 'tank_duel',
      angles: { '0': 0, '1': Math.PI },
      cooldowns: { '0': 0, '1': 0 },
      bullets: [] as Bullet[],
      walls: [
        { x: 385, y: 120, w: 30, h: 100 },
        { x: 385, y: 280, w: 30, h: 100 },
      ],
    };
  }

  private initSumoRound() {
    const p0 = this.getPlayerBySeat(0);
    const p1 = this.getPlayerBySeat(1);
    if (p0) { p0.x = 320; p0.y = 250; p0.vx = 0; p0.vy = 0; }
    if (p1) { p1.x = 480; p1.y = 250; p1.vx = 0; p1.vy = 0; }
    this.entities = {
      mode: 'sumo_push',
      ringX: 400,
      ringY: 250,
      ringR: 210,
      radius: 26,
      dashCooldown: { '0': 0, '1': 0 },
    };
  }

  private initReactionRound() {
    this.state.phase = 'wait';
    this.reactionDelayMs = 1800 + Math.random() * 2800;
    this.reactionStartAt = 0;
    this.entities = {
      mode: 'reaction_duel',
      signal: 'WAIT',
      lastResult: 'Wait for GREEN, then click/press!',
    };
  }

  private initPenaltyRound(kickerSeat: number) {
    this.state.phase = 'aim';
    this.state.ballX = 400;
    this.state.ballY = 410;
    this.state.ballVx = 0;
    this.state.ballVy = 0;
    this.entities = {
      mode: 'penalty_shootout',
      kickerSeat,
      kickZone: null as number | null,
      keeperZone: null as number | null,
      keeperX: 400,
      round: ((this.entities.round as number) || 0) + 1,
      message: `Seat ${kickerSeat + 1} kicks! Pick a target zone (0–4).`,
    };
  }

  // ==================== ACTIONS ====================
  private handleAction(seat: number, payload: Record<string, unknown>) {
    switch (this.state.variant) {
      case 'pool_8ball':
      case 'carrom_2d': {
        if (this.entities.moving || this.entities.turnSeat !== seat) return;
        const balls = this.entities.balls as PoolBall[];
        const cue = balls.find((b) => b.kind === 'cue');
        if (!cue) return;
        cue.pocketed = false;
        const angle = Number(payload.angle ?? 0);
        const power = Math.max(120, Math.min(820, Number(payload.power ?? 500)));
        cue.vx = Math.cos(angle) * power;
        cue.vy = Math.sin(angle) * power;
        this.entities.moving = true;
        this.entities.pocketedThisShot = [];
        break;
      }

      case 'tank_duel': {
        const cds = this.entities.cooldowns as Record<string, number>;
        if ((cds[String(seat)] || 0) > 0) return;
        const p = this.getPlayerBySeat(seat);
        if (!p) return;
        const angles = this.entities.angles as Record<string, number>;
        const ang = Number(payload.angle ?? angles[String(seat)] ?? 0);
        angles[String(seat)] = ang;
        const bullets = this.entities.bullets as Bullet[];
        bullets.push({
          x: p.x + Math.cos(ang) * 26,
          y: p.y + Math.sin(ang) * 26,
          vx: Math.cos(ang) * 440,
          vy: Math.sin(ang) * 440,
          ownerSeat: seat,
          bounces: 0,
        });
        cds[String(seat)] = 420;
        break;
      }

      case 'sumo_push': {
        const cds = this.entities.dashCooldown as Record<string, number>;
        if ((cds[String(seat)] || 0) > 0) return;
        const p = this.getPlayerBySeat(seat);
        const opp = this.getPlayerBySeat(1 - seat);
        if (!p || !opp) return;
        const ang = Math.atan2(opp.y - p.y, opp.x - p.x);
        p.vx += Math.cos(ang) * 380;
        p.vy += Math.sin(ang) * 380;
        cds[String(seat)] = 1100;
        break;
      }

      case 'reaction_duel': {
        if (this.state.phase === 'wait') {
          // False start -> opponent gets point
          this.awardPoint(1 - seat);
          this.entities.lastResult = `Seat ${seat + 1} false-started! Point to Seat ${2 - seat}.`;
          if (this.state.status === 'playing') this.initReactionRound();
        } else if (this.state.phase === 'go') {
          const ms = Math.max(1, Date.now() - this.reactionStartAt);
          this.awardPoint(seat);
          this.entities.lastResult = `Seat ${seat + 1} reacted in ${ms}ms!`;
          if (this.state.status === 'playing') this.initReactionRound();
        }
        break;
      }

      case 'penalty_shootout': {
        if (this.state.phase !== 'aim') return;
        const zone = Math.max(0, Math.min(4, Number(payload.zone ?? 2)));
        const kickerSeat = Number(this.entities.kickerSeat ?? 0);
        if (seat === kickerSeat) this.entities.kickZone = zone;
        else this.entities.keeperZone = zone;

        // Bot picks immediately if bot is playing
        const bot = this.findBot();
        if (bot) {
          if (bot.seat === kickerSeat && this.entities.kickZone === null) {
            this.entities.kickZone = Math.floor(Math.random() * 5);
          } else if (bot.seat !== kickerSeat && this.entities.keeperZone === null) {
            this.entities.keeperZone = Math.floor(Math.random() * 5);
          }
        }

        if (this.entities.kickZone !== null && this.entities.keeperZone !== null) {
          const kz = Number(this.entities.kickZone);
          const targetX = 240 + kz * 80;
          const targetY = 110;
          const dx = targetX - this.state.ballX;
          const dy = targetY - this.state.ballY;
          const dist = Math.hypot(dx, dy) || 1;
          this.state.ballVx = (dx / dist) * 620;
          this.state.ballVy = (dy / dist) * 620;
          this.state.phase = 'flight';
        }
        break;
      }

      case 'rpsls': {
        const choice = String(payload.choice || '').toLowerCase();
        if (!RPSLS_BEATS[choice]) return;
        const choices = (this.entities.choices as Record<string, string>) || {};
        choices[String(seat)] = choice;
        const bot = this.findBot();
        if (bot && !choices[String(bot.seat)]) {
          const opts = Object.keys(RPSLS_BEATS);
          choices[String(bot.seat)] = opts[Math.floor(Math.random() * opts.length)];
        }
        this.entities.choices = choices;
        if (choices['0'] && choices['1']) {
          const c0 = choices['0'];
          const c1 = choices['1'];
          this.entities.revealed = { '0': c0, '1': c1 };
          if (c0 === c1) {
            this.entities.outcome = `Tie! Both chose ${c0}.`;
          } else if (RPSLS_BEATS[c0].includes(c1)) {
            this.awardPoint(0);
            this.entities.outcome = `${c0} beats ${c1}!`;
          } else {
            this.awardPoint(1);
            this.entities.outcome = `${c1} beats ${c0}!`;
          }
          this.entities.choices = {};
          this.entities.round = Number(this.entities.round || 1) + 1;
        }
        break;
      }
    }
    this.syncEntities();
  }

  // ==================== 60 FPS SIMULATION ====================
  private updateSimulation(dtMs: number) {
    if (this.state.status !== 'playing') return;
    const dt = Math.min(0.05, dtMs / 1000);

    // Match timer countdown
    this.secAccumulatorMs += dtMs;
    if (this.secAccumulatorMs >= 1000) {
      this.secAccumulatorMs -= 1000;
      if (this.state.timerSec > 0) this.state.timerSec -= 1;
      if (this.state.timerSec <= 0) {
        this.finishByScore();
        return;
      }
    }

    switch (this.state.variant) {
      case 'air_hockey':
      case 'neon_pong':
      case 'table_tennis':
      case 'air_soccer':
        this.stepPaddleBall(dt);
        break;
      case 'pool_8ball':
      case 'carrom_2d':
        this.stepPoolPhysics(dt, dtMs);
        break;
      case 'snake_battle':
      case 'light_cycles':
        this.stepSnake(dtMs);
        break;
      case 'brick_breaker_vs':
        this.stepBrickBreaker(dt);
        break;
      case 'tank_duel':
        this.stepTanks(dt, dtMs);
        break;
      case 'sumo_push':
        this.stepSumo(dt, dtMs);
        break;
      case 'reaction_duel':
        this.stepReaction(dtMs);
        break;
      case 'penalty_shootout':
        this.stepPenalty(dt);
        break;
    }

    this.accumulatorMs += dtMs;
    if (this.accumulatorMs >= 50) {
      this.accumulatorMs = 0;
      this.syncEntities();
    }
  }

  private stepPaddleBall(dt: number) {
    const W = this.state.width;
    const H = this.state.height;
    const is2D = this.state.variant === 'air_hockey' || this.state.variant === 'air_soccer';
    const p0 = this.getPlayerBySeat(0);
    const p1 = this.getPlayerBySeat(1);

    const movePlayer = (p: ArcadePlayerSchema | undefined, seat: number) => {
      if (!p) return;
      const prevX = p.x;
      const prevY = p.y;
      if (p.isBot) {
        const speed = 310;
        const targetY = this.state.ballY;
        const dy = targetY - p.y;
        p.y += Math.sign(dy) * Math.min(Math.abs(dy), speed * dt);
        if (is2D) {
          const desiredX = this.state.ballX > W / 2 ? Math.min(W - 60, Math.max(W / 2 + 40, this.state.ballX + 20)) : W - 120;
          const dx = desiredX - p.x;
          p.x += Math.sign(dx) * Math.min(Math.abs(dx), speed * 0.85 * dt);
        }
      } else {
        const inp = this.inputs[seat] || {};
        const speed = 440;
        if (inp.targetY !== undefined) {
          const dy = inp.targetY - p.y;
          p.y += Math.sign(dy) * Math.min(Math.abs(dy), speed * 1.4 * dt);
        } else {
          if (inp.up) p.y -= speed * dt;
          if (inp.down) p.y += speed * dt;
        }
        if (is2D) {
          if (inp.targetX !== undefined) {
            const dx = inp.targetX - p.x;
            p.x += Math.sign(dx) * Math.min(Math.abs(dx), speed * 1.4 * dt);
          } else {
            if (inp.left) p.x -= speed * dt;
            if (inp.right) p.x += speed * dt;
          }
        }
      }

      p.y = Math.max(48, Math.min(H - 48, p.y));
      if (this.state.variant === 'air_hockey') {
        p.x = seat === 0
          ? Math.max(36, Math.min(W / 2 - 28, p.x))
          : Math.max(W / 2 + 28, Math.min(W - 36, p.x));
      } else if (this.state.variant === 'air_soccer') {
        p.x = Math.max(36, Math.min(W - 36, p.x));
      }
      p.vx = (p.x - prevX) / Math.max(0.001, dt);
      p.vy = (p.y - prevY) / Math.max(0.001, dt);
    };

    movePlayer(p0, 0);
    movePlayer(p1, 1);

    // Ball integration
    this.state.ballX += this.state.ballVx * dt;
    this.state.ballY += this.state.ballVy * dt;
    if (this.state.variant === 'air_soccer') {
      this.state.ballVx *= 0.992;
      this.state.ballVy *= 0.992;
    }

    const r = 12;
    if (this.state.ballY - r < 0) {
      this.state.ballY = r;
      this.state.ballVy = Math.abs(this.state.ballVy);
    } else if (this.state.ballY + r > H) {
      this.state.ballY = H - r;
      this.state.ballVy = -Math.abs(this.state.ballVy);
    }

    // Paddle / Mallet collisions
    for (const p of [p0, p1]) {
      if (!p) continue;
      if (is2D) {
        const dx = this.state.ballX - p.x;
        const dy = this.state.ballY - p.y;
        const dist = Math.hypot(dx, dy);
        const minDist = 26 + r;
        if (dist > 0 && dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          this.state.ballX = p.x + nx * minDist;
          this.state.ballY = p.y + ny * minDist;
          const speed = Math.min(680, Math.max(320, Math.hypot(this.state.ballVx, this.state.ballVy) * 1.04));
          this.state.ballVx = nx * speed + p.vx * 0.35;
          this.state.ballVy = ny * speed + p.vy * 0.35;
        }
      } else {
        const halfH = 48;
        const halfW = 10;
        if (
          Math.abs(this.state.ballX - p.x) < halfW + r &&
          Math.abs(this.state.ballY - p.y) < halfH + r
        ) {
          const relY = (this.state.ballY - p.y) / halfH;
          const speed = Math.min(720, Math.hypot(this.state.ballVx, this.state.ballVy) * 1.05);
          const bounceAng = relY * 1.05;
          const dir = p.seat === 0 ? 1 : -1;
          this.state.ballX = p.x + dir * (halfW + r + 1);
          this.state.ballVx = Math.cos(bounceAng) * speed * dir;
          this.state.ballVy = Math.sin(bounceAng) * speed;
        }
      }
    }

    // Goal checks
    const inGoalY = !is2D || (this.state.ballY >= 165 && this.state.ballY <= 335);
    if (this.state.ballX - r < 0) {
      if (inGoalY) {
        this.awardPoint(1);
        this.resetBall(1);
      } else {
        this.state.ballX = r;
        this.state.ballVx = Math.abs(this.state.ballVx);
      }
    } else if (this.state.ballX + r > W) {
      if (inGoalY) {
        this.awardPoint(0);
        this.resetBall(-1);
      } else {
        this.state.ballX = W - r;
        this.state.ballVx = -Math.abs(this.state.ballVx);
      }
    }
  }

  private stepPoolPhysics(dt: number, dtMs: number) {
    const balls = this.entities.balls as PoolBall[];
    const pockets = this.entities.pockets as Array<{ x: number; y: number }>;
    if (!balls) return;

    const minX = this.state.variant === 'carrom_2d' ? 170 : 24;
    const maxX = this.state.variant === 'carrom_2d' ? 630 : 776;
    const minY = 24;
    const maxY = 476;

    if (!this.entities.moving) {
      const turnSeat = Number(this.entities.turnSeat ?? 0);
      const p = this.getPlayerBySeat(turnSeat);
      if (p?.isBot) {
        this.botCooldownMs += dtMs;
        if (this.botCooldownMs >= 900) {
          this.botCooldownMs = 0;
          const cue = balls.find((b) => b.kind === 'cue');
          const target = balls.find((b) => !b.pocketed && b.kind !== 'cue');
          if (cue && target) {
            const ang = Math.atan2(target.y - cue.y, target.x - cue.x) + (Math.random() * 0.14 - 0.07);
            this.handleAction(turnSeat, { angle: ang, power: 540 });
          }
        }
      }
      return;
    }

    let anyMoving = false;
    const alive = balls.filter((b) => !b.pocketed);

    for (const b of alive) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vx *= Math.pow(0.28, dt);
      b.vy *= Math.pow(0.28, dt);
      if (Math.hypot(b.vx, b.vy) < 6) {
        b.vx = 0;
        b.vy = 0;
      } else {
        anyMoving = true;
      }

      if (b.x - b.r < minX) { b.x = minX + b.r; b.vx = Math.abs(b.vx) * 0.85; }
      if (b.x + b.r > maxX) { b.x = maxX - b.r; b.vx = -Math.abs(b.vx) * 0.85; }
      if (b.y - b.r < minY) { b.y = minY + b.r; b.vy = Math.abs(b.vy) * 0.85; }
      if (b.y + b.r > maxY) { b.y = maxY - b.r; b.vy = -Math.abs(b.vy) * 0.85; }

      for (const pk of pockets) {
        if (Math.hypot(b.x - pk.x, b.y - pk.y) < 22) {
          b.pocketed = true;
          b.vx = 0;
          b.vy = 0;
          const list = (this.entities.pocketedThisShot as string[]) || [];
          list.push(b.kind);
          this.entities.pocketedThisShot = list;
          break;
        }
      }
    }

    // Ball-ball elastic collisions
    for (let i = 0; i < alive.length; i++) {
      for (let j = i + 1; j < alive.length; j++) {
        const a = alive[i];
        const b = alive[j];
        if (a.pocketed || b.pocketed) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = a.r + b.r;
        if (dist > 0 && dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) / 2;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;
          const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
          if (rel > 0) {
            const imp = rel * 0.94;
            a.vx -= imp * nx;
            a.vy -= imp * ny;
            b.vx += imp * nx;
            b.vy += imp * ny;
          }
        }
      }
    }

    const cue = balls.find((b) => b.kind === 'cue');
    if (cue) {
      this.state.ballX = cue.x;
      this.state.ballY = cue.y;
    }

    if (!anyMoving) {
      this.entities.moving = false;
      const turnSeat = Number(this.entities.turnSeat ?? 0);
      const pocketed = (this.entities.pocketedThisShot as string[]) || [];
      const scratch = pocketed.includes('cue');
      if (cue && cue.pocketed) {
        cue.pocketed = false;
        cue.x = this.state.variant === 'carrom_2d' ? 400 : 210;
        cue.y = this.state.variant === 'carrom_2d' ? (turnSeat === 0 ? 420 : 80) : 250;
      }
      const scored = pocketed.filter((k) => k !== 'cue').length;
      if (scored > 0 && !scratch) {
        for (let i = 0; i < scored; i++) this.awardPoint(turnSeat);
        this.entities.message = `Seat ${turnSeat + 1} pocketed ${scored}! Shoot again.`;
      } else {
        this.entities.turnSeat = 1 - turnSeat;
        this.entities.message = scratch
          ? `Scratch! Seat ${2 - turnSeat}'s turn.`
          : `Seat ${2 - turnSeat}'s turn.`;
      }
    }
  }

  private stepSnake(dtMs: number) {
    this.snakeStepMs += dtMs;
    if (this.snakeStepMs < 95) return;
    this.snakeStepMs = 0;

    const isCycles = this.state.variant === 'light_cycles';
    const cols = Number(this.entities.cols || 40);
    const rows = Number(this.entities.rows || 25);
    const snakes = this.entities.snakes as Array<{ seat: number; dir: string; body: Array<{ x: number; y: number }> }>;
    const food = this.entities.food as { x: number; y: number } | null;

    const opposite: Record<string, string> = { up: 'down', down: 'up', left: 'right', right: 'left' };
    const deltas: Record<string, { dx: number; dy: number }> = {
      up: { dx: 0, dy: -1 }, down: { dx: 0, dy: 1 }, left: { dx: -1, dy: 0 }, right: { dx: 1, dy: 0 },
    };

    const occupied = new Set<string>();
    for (const s of snakes) {
      for (const seg of s.body) occupied.add(`${seg.x},${seg.y}`);
    }

    const crashed: number[] = [];
    for (const s of snakes) {
      const p = this.getPlayerBySeat(s.seat);
      if (p?.isBot) {
        // Smart bot: avoid wall & occupied cells, steer toward food if snake
        const head = s.body[0];
        const choices = ['up', 'down', 'left', 'right'].filter((d) => d !== opposite[s.dir]);
        const safe = choices.filter((d) => {
          const nx = head.x + deltas[d].dx;
          const ny = head.y + deltas[d].dy;
          return nx >= 0 && nx < cols && ny >= 0 && ny < rows && !occupied.has(`${nx},${ny}`);
        });
        if (safe.length > 0) {
          if (food) {
            safe.sort((a, b) => {
              const da = Math.abs(head.x + deltas[a].dx - food.x) + Math.abs(head.y + deltas[a].dy - food.y);
              const db = Math.abs(head.x + deltas[b].dx - food.x) + Math.abs(head.y + deltas[b].dy - food.y);
              return da - db;
            });
          }
          s.dir = safe[0];
        }
      } else {
        const req = this.inputs[s.seat]?.dir;
        if (req && req !== opposite[s.dir]) s.dir = req;
      }

      const head = s.body[0];
      const next = { x: head.x + deltas[s.dir].dx, y: head.y + deltas[s.dir].dy };
      if (next.x < 0 || next.x >= cols || next.y < 0 || next.y >= rows || occupied.has(`${next.x},${next.y}`)) {
        crashed.push(s.seat);
      } else {
        s.body.unshift(next);
        occupied.add(`${next.x},${next.y}`);
        if (!isCycles) {
          if (food && next.x === food.x && next.y === food.y) {
            this.awardPoint(s.seat);
            this.entities.food = {
              x: Math.floor(Math.random() * cols),
              y: Math.floor(Math.random() * rows),
            };
          } else {
            s.body.pop();
          }
        }
      }
    }

    if (crashed.length > 0) {
      if (crashed.length === 1) {
        this.awardPoint(1 - crashed[0]);
      }
      if (this.state.status === 'playing') this.initSnakeRound();
    }
  }

  private stepBrickBreaker(dt: number) {
    this.stepPaddleBall(dt);
    const bricks = this.entities.bricks as Brick[];
    if (!bricks) return;
    const r = 12;
    const bx = this.state.ballX;
    const by = this.state.ballY;

    if (this.state.ballVx > 0 && bx < 100) this.lastHitterSeat = 0;
    if (this.state.ballVx < 0 && bx > 700) this.lastHitterSeat = 1;

    for (let i = bricks.length - 1; i >= 0; i--) {
      const br = bricks[i];
      if (bx + r > br.x && bx - r < br.x + br.w && by + r > br.y && by - r < br.y + br.h) {
        this.state.ballVx = -this.state.ballVx;
        bricks.splice(i, 1);
        this.awardPoint(this.lastHitterSeat, 10);
        break;
      }
    }
    if (bricks.length === 0) this.finishByScore();
  }

  private stepTanks(dt: number, dtMs: number) {
    const W = this.state.width;
    const H = this.state.height;
    const angles = this.entities.angles as Record<string, number>;
    const cds = this.entities.cooldowns as Record<string, number>;
    const bullets = this.entities.bullets as Bullet[];
    const p0 = this.getPlayerBySeat(0);
    const p1 = this.getPlayerBySeat(1);

    for (const s of [0, 1]) {
      cds[String(s)] = Math.max(0, (cds[String(s)] || 0) - dtMs);
      const p = s === 0 ? p0 : p1;
      const opp = s === 0 ? p1 : p0;
      if (!p || !opp) continue;

      if (p.isBot) {
        const ang = Math.atan2(opp.y - p.y, opp.x - p.x);
        angles[String(s)] = ang;
        p.y += Math.sin(Date.now() / 600) * 140 * dt;
        if (cds[String(s)] <= 0) this.handleAction(s, { angle: ang });
      } else {
        const inp = this.inputs[s] || {};
        const spd = 220;
        if (inp.up) p.y -= spd * dt;
        if (inp.down) p.y += spd * dt;
        if (inp.left) p.x -= spd * dt;
        if (inp.right) p.x += spd * dt;
        if (inp.angle !== undefined) angles[String(s)] = inp.angle;
      }
      p.x = Math.max(30, Math.min(W - 30, p.x));
      p.y = Math.max(30, Math.min(H - 30, p.y));
    }

    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x < 6 || b.x > W - 6) { b.vx = -b.vx; b.bounces++; }
      if (b.y < 6 || b.y > H - 6) { b.vy = -b.vy; b.bounces++; }
      if (b.bounces > 2) {
        bullets.splice(i, 1);
        continue;
      }
      for (const target of [p0, p1]) {
        if (!target) continue;
        if (Math.hypot(b.x - target.x, b.y - target.y) < 22 && (b.ownerSeat !== target.seat || b.bounces > 0)) {
          this.awardPoint(1 - target.seat);
          if (this.state.status === 'playing') this.initTankRound();
          return;
        }
      }
    }
  }

  private stepSumo(dt: number, dtMs: number) {
    const p0 = this.getPlayerBySeat(0);
    const p1 = this.getPlayerBySeat(1);
    const cds = this.entities.dashCooldown as Record<string, number>;
    if (!p0 || !p1) return;

    for (const [p, opp] of [[p0, p1], [p1, p0]]) {
      cds[String(p.seat)] = Math.max(0, (cds[String(p.seat)] || 0) - dtMs);
      if (p.isBot) {
        const ang = Math.atan2(opp.y - p.y, opp.x - p.x);
        p.vx += Math.cos(ang) * 420 * dt;
        p.vy += Math.sin(ang) * 420 * dt;
        if (cds[String(p.seat)] <= 0 && Math.hypot(opp.x - p.x, opp.y - p.y) < 140) {
          this.handleAction(p.seat, { type: 'dash' });
        }
      } else {
        const inp = this.inputs[p.seat] || {};
        const acc = 520;
        if (inp.up) p.vy -= acc * dt;
        if (inp.down) p.vy += acc * dt;
        if (inp.left) p.vx -= acc * dt;
        if (inp.right) p.vx += acc * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.pow(0.18, dt);
      p.vy *= Math.pow(0.18, dt);
    }

    // Wrestler collision
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const dist = Math.hypot(dx, dy);
    const minDist = 52;
    if (dist > 0 && dist < minDist) {
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = (minDist - dist) / 2;
      p0.x -= nx * overlap;
      p0.y -= ny * overlap;
      p1.x += nx * overlap;
      p1.y += ny * overlap;
      const rel = (p0.vx - p1.vx) * nx + (p0.vy - p1.vy) * ny;
      const imp = Math.max(120, rel * 1.25);
      p0.vx -= imp * nx;
      p0.vy -= imp * ny;
      p1.vx += imp * nx;
      p1.vy += imp * ny;
    }

    // Ring-out check
    const r0 = Math.hypot(p0.x - 400, p0.y - 250);
    const r1 = Math.hypot(p1.x - 400, p1.y - 250);
    if (r0 > 210) {
      this.awardPoint(1);
      if (this.state.status === 'playing') this.initSumoRound();
    } else if (r1 > 210) {
      this.awardPoint(0);
      if (this.state.status === 'playing') this.initSumoRound();
    }
  }

  private stepReaction(dtMs: number) {
    if (this.state.phase === 'wait') {
      this.reactionDelayMs -= dtMs;
      if (this.reactionDelayMs <= 0) {
        this.state.phase = 'go';
        this.reactionStartAt = Date.now();
        this.entities.signal = 'GO';
        this.botCooldownMs = 260 + Math.random() * 240;
      }
    } else if (this.state.phase === 'go') {
      const bot = this.findBot();
      if (bot) {
        this.botCooldownMs -= dtMs;
        if (this.botCooldownMs <= 0) {
          this.handleAction(bot.seat, { type: 'react' });
        }
      }
    }
  }

  private stepPenalty(dt: number) {
    if (this.state.phase !== 'flight') return;
    this.state.ballX += this.state.ballVx * dt;
    this.state.ballY += this.state.ballVy * dt;
    const keeperTargetX = 240 + Number(this.entities.keeperZone ?? 2) * 80;
    const curKeeperX = Number(this.entities.keeperX ?? 400);
    this.entities.keeperX = curKeeperX + (keeperTargetX - curKeeperX) * Math.min(1, dt * 10);

    if (this.state.ballY <= 115) {
      const kickerSeat = Number(this.entities.kickerSeat ?? 0);
      const saved = this.entities.kickZone === this.entities.keeperZone;
      if (saved) {
        this.entities.message = 'SAVED by the goalkeeper!';
      } else {
        this.awardPoint(kickerSeat);
        this.entities.message = `GOAL for Seat ${kickerSeat + 1}!`;
      }
      if (this.state.status === 'playing') {
        this.initPenaltyRound(1 - kickerSeat);
      }
    }
  }

  private awardPoint(seat: number, amount = 1) {
    if (seat === 0) this.state.scoreLeft += amount;
    else this.state.scoreRight += amount;
    const p = this.getPlayerBySeat(seat);
    if (p) p.score = seat === 0 ? this.state.scoreLeft : this.state.scoreRight;

    if (this.state.scoreLeft >= this.winTarget) {
      this.declareWinner(0);
    } else if (this.state.scoreRight >= this.winTarget) {
      this.declareWinner(1);
    }
  }

  private declareWinner(seat: number) {
    const p = this.getPlayerBySeat(seat);
    this.state.status = 'finished';
    this.state.phase = 'results';
    this.state.winner = p ? p.nickname : `Seat ${seat + 1}`;
    this.addChat('System', `${this.state.winner} wins the match!`);
  }

  private finishByScore() {
    if (this.state.scoreLeft > this.state.scoreRight) this.declareWinner(0);
    else if (this.state.scoreRight > this.state.scoreLeft) this.declareWinner(1);
    else {
      this.state.status = 'finished';
      this.state.phase = 'results';
      this.state.winner = 'Draw';
      this.addChat('System', 'Match ended in a draw!');
    }
  }

  private syncEntities() {
    this.state.entitiesJson = JSON.stringify(this.entities);
  }
}

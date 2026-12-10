import colyseus from 'colyseus';
import type { Client } from 'colyseus';
const { Room } = colyseus;
import {
  PuzzleRaceState,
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

const SEAT_COLORS = ['#6366f1', '#ec4899', '#10b981', '#f59e0b', '#06b6d4', '#8b5cf6'];

function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Base valid solved Sudoku template; transformed with seeded permutations
const BASE_SUDOKU: number[][] = [
  [5, 3, 4, 6, 7, 8, 9, 1, 2],
  [6, 7, 2, 1, 9, 5, 3, 4, 8],
  [1, 9, 8, 3, 4, 2, 5, 6, 7],
  [8, 5, 9, 7, 6, 1, 4, 2, 3],
  [4, 2, 6, 8, 5, 3, 7, 9, 1],
  [7, 1, 3, 9, 2, 4, 8, 5, 6],
  [9, 6, 1, 5, 3, 7, 2, 8, 4],
  [2, 8, 7, 4, 1, 9, 6, 3, 5],
  [3, 4, 5, 2, 8, 6, 1, 7, 9],
];

interface PlayerProgress {
  pct: number;
  moves: number;
  score: number;
  solved: boolean;
  errors?: number;
}

export class PuzzleRaceRoom extends Room<PuzzleRaceState> {
  maxClients = 6;
  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private boards: Record<string, unknown> = {};
  private progress: Record<string, PlayerProgress> = {};
  private sharedTemplate: unknown = null;
  private sudokuSolution: number[][] = [];
  private mastermindSecret: number[] = [];
  private simonSequence: number[] = [];
  private nonogramSolution: number[][] = [];
  private minesweeperMines: boolean[][] = [];

  onCreate(options: JoinOptions) {
    this.setState(new PuzzleRaceState());
    this.state.roomCode = (options.roomCode || 'CLUB').toUpperCase();
    this.state.gameId = options.gameId || '2048-battle';
    this.state.variant = this.normalizeVariant(options.variant || options.gameId || 'battle_2048');
    this.state.status = 'waiting';
    this.state.phase = 'playing';
    this.state.seed = Math.floor(Math.random() * 1_000_000) + 1;

    this.registerMessages();
    this.tickHandle = setInterval(() => this.onTick(), 1000);
  }

  private normalizeVariant(raw: string): string {
    const v = raw.toLowerCase().replace(/-/g, '_');
    if (v.includes('2048')) return 'battle_2048';
    if (v.includes('sudoku')) return 'sudoku_duel';
    if (v.includes('15') || v.includes('fifteen')) return 'fifteen_puzzle';
    if (v.includes('lights')) return 'lights_out';
    if (v.includes('simon')) return 'simon_sequence';
    if (v.includes('flood')) return 'color_flood';
    if (v.includes('hanoi')) return 'tower_of_hanoi';
    if (v.includes('mastermind')) return 'mastermind';
    if (v.includes('memory')) return 'memory_pairs';
    if (v.includes('minesweeper')) return 'minesweeper_vs';
    if (v.includes('nonogram')) return 'nonogram';
    return 'battle_2048';
  }

  onJoin(client: Client, options: JoinOptions) {
    const seat = this.nextFreeSeat();
    const player = new ArcadePlayerSchema();
    player.sessionId = client.sessionId;
    player.nickname = (options.nickname || `Player ${seat + 1}`).slice(0, 20);
    player.color = options.color || SEAT_COLORS[seat % SEAT_COLORS.length];
    player.seat = seat;
    player.ready = true;
    player.score = 0;
    player.isBot = false;

    this.state.players.set(client.sessionId, player);
    this.addChat('System', `${player.nickname} joined the puzzle race.`);

    if (this.state.status === 'waiting') {
      this.startMatch();
    } else {
      this.initPlayerBoard(client.sessionId);
      this.syncState();
    }
  }

  onLeave(client: Client) {
    const p = this.state.players.get(client.sessionId);
    if (p) {
      this.addChat('System', `${p.nickname} left.`);
      this.state.players.delete(client.sessionId);
      delete this.boards[client.sessionId];
      delete this.progress[client.sessionId];
    }
    if (this.state.players.size === 0) {
      this.state.status = 'waiting';
    }
    this.syncState();
  }

  onDispose() {
    if (this.tickHandle) clearInterval(this.tickHandle);
  }

  private nextFreeSeat(): number {
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.seat));
    for (let i = 0; i < this.maxClients; i++) {
      if (!used.has(i)) return i;
    }
    return this.state.players.size;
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
      if (this.state.players.size >= this.maxClients) return;
      const seat = this.nextFreeSeat();
      const botId = `bot_${seat}_${Date.now().toString(36)}`;
      const bot = new ArcadePlayerSchema();
      bot.sessionId = botId;
      bot.nickname = `Puzzle Bot ${seat + 1}`;
      bot.color = SEAT_COLORS[seat % SEAT_COLORS.length];
      bot.seat = seat;
      bot.ready = true;
      bot.score = 0;
      bot.isBot = true;
      this.state.players.set(botId, bot);
      this.initPlayerBoard(botId);
      this.addChat('System', `${bot.nickname} entered the race.`);
      this.syncState();
    });

    this.onMessage('rematch', () => {
      this.startMatch();
      this.addChat('System', 'New synchronized puzzle seed started!');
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

    const onAction = (client: Client, payload: Record<string, unknown>) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.status !== 'playing') return;
      this.handlePuzzleAction(p, payload || {});
    };

    this.onMessage('action', onAction);
    this.onMessage('move', onAction);
  }

  private startMatch() {
    this.state.seed = Math.floor(Math.random() * 1_000_000) + 1;
    this.state.status = 'playing';
    this.state.phase = 'playing';
    this.state.winner = '';
    this.state.timerSec = this.state.variant === 'sudoku_duel' ? 300 : 180;
    this.boards = {};
    this.progress = {};

    this.generateSharedTemplate(this.state.seed);
    this.state.players.forEach((p) => {
      p.score = 0;
      this.initPlayerBoard(p.sessionId);
    });
    this.syncState();
  }

  private generateSharedTemplate(seed: number) {
    const rng = createRng(seed);
    switch (this.state.variant) {
      case 'battle_2048': {
        const grid = Array.from({ length: 4 }, () => Array(4).fill(0));
        this.spawn2048Tile(grid, rng);
        this.spawn2048Tile(grid, rng);
        this.sharedTemplate = { grid };
        break;
      }
      case 'sudoku_duel': {
        // Permute digits 1..9 with seeded RNG
        const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
        for (let i = digits.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [digits[i], digits[j]] = [digits[j], digits[i]];
        }
        this.sudokuSolution = BASE_SUDOKU.map((row) => row.map((v) => digits[v - 1]));
        const puzzle = this.sudokuSolution.map((row) =>
          row.map((v) => (rng() < 0.48 ? 0 : v))
        );
        const given = puzzle.map((row) => row.map((v) => v !== 0));
        this.sharedTemplate = { grid: puzzle, given };
        break;
      }
      case 'fifteen_puzzle': {
        const tiles = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0];
        let zeroIdx = 15;
        let lastZero = -1;
        for (let step = 0; step < 64; step++) {
          const r = Math.floor(zeroIdx / 4);
          const c = zeroIdx % 4;
          const neighbors: number[] = [];
          if (r > 0) neighbors.push((r - 1) * 4 + c);
          if (r < 3) neighbors.push((r + 1) * 4 + c);
          if (c > 0) neighbors.push(r * 4 + (c - 1));
          if (c < 3) neighbors.push(r * 4 + (c + 1));
          const filtered = neighbors.filter((n) => n !== lastZero);
          const pick = filtered[Math.floor(rng() * filtered.length)];
          [tiles[zeroIdx], tiles[pick]] = [tiles[pick], tiles[zeroIdx]];
          lastZero = zeroIdx;
          zeroIdx = pick;
        }
        this.sharedTemplate = { tiles };
        break;
      }
      case 'lights_out': {
        const grid = Array.from({ length: 5 }, () => Array(5).fill(false));
        for (let k = 0; k < 10; k++) {
          const r = Math.floor(rng() * 5);
          const c = Math.floor(rng() * 5);
          this.toggleLightsOut(grid, r, c);
        }
        // Ensure at least one light is on
        if (!grid.flat().some(Boolean)) this.toggleLightsOut(grid, 2, 2);
        this.sharedTemplate = { grid };
        break;
      }
      case 'simon_sequence': {
        this.simonSequence = Array.from({ length: 24 }, () => Math.floor(rng() * 4));
        this.sharedTemplate = { sequence: this.simonSequence.slice(0, 3) };
        break;
      }
      case 'color_flood': {
        const grid = Array.from({ length: 10 }, () =>
          Array.from({ length: 10 }, () => Math.floor(rng() * 6))
        );
        this.sharedTemplate = { grid };
        break;
      }
      case 'tower_of_hanoi': {
        this.sharedTemplate = { pegs: [[4, 3, 2, 1], [], []], diskCount: 4 };
        break;
      }
      case 'mastermind': {
        this.mastermindSecret = Array.from({ length: 4 }, () => Math.floor(rng() * 6));
        this.sharedTemplate = { guesses: [], maxGuesses: 10 };
        break;
      }
      case 'memory_pairs': {
        const vals = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7];
        for (let i = vals.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [vals[i], vals[j]] = [vals[j], vals[i]];
        }
        this.sharedTemplate = { cards: vals, matched: Array(16).fill(false), flipped: [] };
        break;
      }
      case 'minesweeper_vs': {
        const size = 8;
        this.minesweeperMines = Array.from({ length: size }, () => Array(size).fill(false));
        let placed = 0;
        while (placed < 10) {
          const r = Math.floor(rng() * size);
          const c = Math.floor(rng() * size);
          if (!this.minesweeperMines[r][c]) {
            this.minesweeperMines[r][c] = true;
            placed++;
          }
        }
        const visible = Array.from({ length: size }, () => Array(size).fill(-2)); // -2 hidden, -1 flag, 0..8 count
        this.sharedTemplate = { visible, size, mineCount: 10 };
        break;
      }
      case 'nonogram': {
        const size = 5;
        this.nonogramSolution = Array.from({ length: size }, () =>
          Array.from({ length: size }, () => (rng() < 0.55 ? 1 : 0))
        );
        const rowClues = this.nonogramSolution.map((row) => this.computeLineClues(row));
        const colClues = Array.from({ length: size }, (_, c) =>
          this.computeLineClues(this.nonogramSolution.map((row) => row[c]))
        );
        const grid = Array.from({ length: size }, () => Array(size).fill(0));
        this.sharedTemplate = { grid, rowClues, colClues };
        break;
      }
    }
  }

  private initPlayerBoard(sessionId: string) {
    this.boards[sessionId] = JSON.parse(JSON.stringify(this.sharedTemplate));
    if (this.state.variant === 'simon_sequence') {
      this.boards[sessionId] = {
        level: 3,
        step: 0,
        sequence: this.simonSequence.slice(0, 3),
      };
    }
    this.progress[sessionId] = { pct: 0, moves: 0, score: 0, solved: false, errors: 0 };
  }

  private handlePuzzleAction(player: ArcadePlayerSchema, payload: Record<string, unknown>) {
    const sid = player.sessionId;
    const board = this.boards[sid] as Record<string, unknown> | undefined;
    const prog = this.progress[sid];
    if (!board || !prog || prog.solved) return;

    switch (this.state.variant) {
      case 'battle_2048': {
        const dir = String(payload.dir || '');
        if (!['up', 'down', 'left', 'right'].includes(dir)) return;
        const grid = board.grid as number[][];
        const { moved, gained } = this.slide2048(grid, dir as 'up' | 'down' | 'left' | 'right');
        if (!moved) return;
        prog.moves += 1;
        prog.score += gained;
        player.score = prog.score;
        const rng = createRng(this.state.seed + prog.moves * 31);
        this.spawn2048Tile(grid, rng);
        const maxTile = Math.max(...grid.flat());
        prog.pct = Math.min(100, Math.round((Math.log2(Math.max(2, maxTile)) / 11) * 100));
        if (maxTile >= 2048) {
          prog.solved = true;
          this.declareWinner(player);
        }
        break;
      }

      case 'sudoku_duel': {
        const r = Number(payload.row);
        const c = Number(payload.col);
        const val = Number(payload.value);
        if (r < 0 || r > 8 || c < 0 || c > 8 || val < 0 || val > 9) return;
        const given = board.given as boolean[][];
        const grid = board.grid as number[][];
        if (given[r][c]) return;
        prog.moves += 1;
        grid[r][c] = val;
        if (val !== 0 && val !== this.sudokuSolution[r][c]) {
          prog.errors = (prog.errors || 0) + 1;
        }
        let correct = 0;
        let totalEditable = 0;
        for (let i = 0; i < 9; i++) {
          for (let j = 0; j < 9; j++) {
            if (!given[i][j]) {
              totalEditable++;
              if (grid[i][j] === this.sudokuSolution[i][j]) correct++;
            }
          }
        }
        prog.pct = Math.round((correct / Math.max(1, totalEditable)) * 100);
        prog.score = correct * 10 - (prog.errors || 0) * 5;
        player.score = Math.max(0, prog.score);
        if (correct === totalEditable) {
          prog.solved = true;
          this.declareWinner(player);
        }
        break;
      }

      case 'fifteen_puzzle': {
        const tiles = board.tiles as number[];
        const zeroIdx = tiles.indexOf(0);
        let tileIdx = Number(payload.index);
        if (!Number.isInteger(tileIdx)) {
          const dir = String(payload.dir || '');
          const zr = Math.floor(zeroIdx / 4);
          const zc = zeroIdx % 4;
          if (dir === 'up' && zr < 3) tileIdx = (zr + 1) * 4 + zc;
          else if (dir === 'down' && zr > 0) tileIdx = (zr - 1) * 4 + zc;
          else if (dir === 'left' && zc < 3) tileIdx = zr * 4 + (zc + 1);
          else if (dir === 'right' && zc > 0) tileIdx = zr * 4 + (zc - 1);
        }
        if (tileIdx < 0 || tileIdx > 15) return;
        const tr = Math.floor(tileIdx / 4);
        const tc = tileIdx % 4;
        const zr = Math.floor(zeroIdx / 4);
        const zc = zeroIdx % 4;
        if (Math.abs(tr - zr) + Math.abs(tc - zc) !== 1) return;
        [tiles[zeroIdx], tiles[tileIdx]] = [tiles[tileIdx], tiles[zeroIdx]];
        prog.moves += 1;
        let inPlace = 0;
        for (let i = 0; i < 15; i++) {
          if (tiles[i] === i + 1) inPlace++;
        }
        prog.pct = Math.round((inPlace / 15) * 100);
        prog.score = inPlace * 10;
        player.score = prog.score;
        if (inPlace === 15) {
          prog.solved = true;
          player.score += 100;
          this.declareWinner(player);
        }
        break;
      }

      case 'lights_out': {
        const r = Number(payload.row);
        const c = Number(payload.col);
        if (r < 0 || r > 4 || c < 0 || c > 4) return;
        const grid = board.grid as boolean[][];
        this.toggleLightsOut(grid, r, c);
        prog.moves += 1;
        const offCount = grid.flat().filter((v) => !v).length;
        prog.pct = Math.round((offCount / 25) * 100);
        prog.score = offCount * 4;
        player.score = prog.score;
        if (offCount === 25) {
          prog.solved = true;
          player.score += 100;
          this.declareWinner(player);
        }
        break;
      }

      case 'simon_sequence': {
        const color = Number(payload.color);
        if (color < 0 || color > 3) return;
        const level = Number(board.level || 3);
        const step = Number(board.step || 0);
        prog.moves += 1;
        if (color === this.simonSequence[step]) {
          if (step + 1 >= level) {
            const nextLevel = level + 1;
            board.level = nextLevel;
            board.step = 0;
            board.sequence = this.simonSequence.slice(0, nextLevel);
            prog.score += level * 15;
            player.score = prog.score;
            prog.pct = Math.min(100, Math.round((nextLevel / 12) * 100));
            if (nextLevel >= 12) {
              prog.solved = true;
              this.declareWinner(player);
            }
          } else {
            board.step = step + 1;
          }
        } else {
          board.step = 0;
          prog.errors = (prog.errors || 0) + 1;
        }
        break;
      }

      case 'color_flood': {
        const newColor = Number(payload.color);
        if (newColor < 0 || newColor > 5) return;
        const grid = board.grid as number[][];
        const oldColor = grid[0][0];
        if (oldColor === newColor) return;
        this.floodFill(grid, 0, 0, oldColor, newColor);
        prog.moves += 1;
        const flooded = this.countConnectedRegion(grid, 0, 0);
        prog.pct = flooded;
        prog.score = flooded;
        player.score = flooded;
        if (flooded === 100) {
          prog.solved = true;
          player.score += Math.max(0, 100 - prog.moves * 2);
          this.declareWinner(player);
        }
        break;
      }

      case 'tower_of_hanoi': {
        const from = Number(payload.from);
        const to = Number(payload.to);
        if (from < 0 || from > 2 || to < 0 || to > 2 || from === to) return;
        const pegs = board.pegs as number[][];
        const src = pegs[from];
        const dst = pegs[to];
        if (src.length === 0) return;
        const disk = src[src.length - 1];
        if (dst.length > 0 && dst[dst.length - 1] < disk) return;
        src.pop();
        dst.push(disk);
        prog.moves += 1;
        const diskCount = Number(board.diskCount || 4);
        prog.pct = Math.round((pegs[2].length / diskCount) * 100);
        prog.score = pegs[2].length * 25;
        player.score = prog.score;
        if (pegs[2].length === diskCount) {
          prog.solved = true;
          player.score += 100;
          this.declareWinner(player);
        }
        break;
      }

      case 'mastermind': {
        const code = payload.code as number[];
        if (!Array.isArray(code) || code.length !== 4) return;
        const guesses = board.guesses as Array<{ code: number[]; exact: number; misplaced: number }>;
        if (guesses.length >= 10) return;
        let exact = 0;
        const secRem: number[] = [];
        const guessRem: number[] = [];
        for (let i = 0; i < 4; i++) {
          if (code[i] === this.mastermindSecret[i]) exact++;
          else {
            secRem.push(this.mastermindSecret[i]);
            guessRem.push(code[i]);
          }
        }
        let misplaced = 0;
        for (const g of guessRem) {
          const idx = secRem.indexOf(g);
          if (idx !== -1) {
            misplaced++;
            secRem.splice(idx, 1);
          }
        }
        guesses.push({ code, exact, misplaced });
        prog.moves = guesses.length;
        prog.pct = Math.round((exact / 4) * 100);
        prog.score = exact * 25 + misplaced * 10;
        player.score = prog.score;
        if (exact === 4) {
          prog.solved = true;
          player.score += 100;
          this.declareWinner(player);
        }
        break;
      }

      case 'memory_pairs': {
        const idx = Number(payload.index);
        const cards = board.cards as number[];
        const matched = board.matched as boolean[];
        const flipped = board.flipped as number[];
        if (idx < 0 || idx >= cards.length || matched[idx] || flipped.includes(idx)) return;
        if (flipped.length >= 2) flipped.length = 0;
        flipped.push(idx);
        prog.moves += 1;
        if (flipped.length === 2) {
          if (cards[flipped[0]] === cards[flipped[1]]) {
            matched[flipped[0]] = true;
            matched[flipped[1]] = true;
            flipped.length = 0;
            const pairs = matched.filter(Boolean).length / 2;
            prog.pct = Math.round((pairs / 8) * 100);
            prog.score = pairs * 20;
            player.score = prog.score;
            if (pairs === 8) {
              prog.solved = true;
              this.declareWinner(player);
            }
          }
        }
        break;
      }

      case 'minesweeper_vs': {
        const r = Number(payload.row);
        const c = Number(payload.col);
        const visible = board.visible as number[][];
        const size = Number(board.size || 8);
        if (r < 0 || r >= size || c < 0 || c >= size) return;
        if (payload.flag) {
          visible[r][c] = visible[r][c] === -1 ? -2 : -1;
          break;
        }
        if (this.minesweeperMines[r][c]) {
          prog.errors = (prog.errors || 0) + 1;
          visible[r][c] = -1;
        } else {
          this.revealMinesweeper(visible, r, c, size);
        }
        const safeCells = size * size - 10;
        const opened = visible.flat().filter((v) => v >= 0).length;
        prog.pct = Math.round((opened / safeCells) * 100);
        prog.score = opened * 2;
        player.score = prog.score;
        if (opened >= safeCells) {
          prog.solved = true;
          this.declareWinner(player);
        }
        break;
      }

      case 'nonogram': {
        const r = Number(payload.row);
        const c = Number(payload.col);
        const grid = board.grid as number[][];
        if (r < 0 || r > 4 || c < 0 || c > 4) return;
        grid[r][c] = grid[r][c] === 1 ? 0 : 1;
        prog.moves += 1;
        let matches = 0;
        for (let i = 0; i < 5; i++) {
          for (let j = 0; j < 5; j++) {
            if (grid[i][j] === this.nonogramSolution[i][j]) matches++;
          }
        }
        prog.pct = Math.round((matches / 25) * 100);
        prog.score = matches * 4;
        player.score = prog.score;
        if (matches === 25) {
          prog.solved = true;
          this.declareWinner(player);
        }
        break;
      }
    }

    this.syncState();
  }

  private onTick() {
    if (this.state.status !== 'playing') return;
    if (this.state.timerSec > 0) this.state.timerSec -= 1;

    // Advance bot players realistically each second
    this.state.players.forEach((p) => {
      if (!p.isBot) return;
      const prog = this.progress[p.sessionId];
      if (!prog || prog.solved) return;
      if (Math.random() < 0.45) {
        prog.moves += 1;
        prog.pct = Math.min(99, prog.pct + Math.floor(Math.random() * 4) + 1);
        prog.score += Math.floor(Math.random() * 12) + 4;
        p.score = prog.score;
      }
    });

    if (this.state.timerSec <= 0) {
      let best: ArcadePlayerSchema | null = null;
      this.state.players.forEach((p) => {
        if (!best || p.score > best.score) best = p;
      });
      this.state.status = 'finished';
      this.state.phase = 'results';
      this.state.winner = best ? (best as ArcadePlayerSchema).nickname : 'Draw';
      this.addChat('System', `Time's up! Winner: ${this.state.winner}`);
    }

    this.syncState();
  }

  private declareWinner(player: ArcadePlayerSchema) {
    this.state.status = 'finished';
    this.state.phase = 'results';
    this.state.winner = player.nickname;
    this.addChat('System', `${player.nickname} solved the puzzle first and wins!`);
  }

  // ---------- Helpers ----------
  private spawn2048Tile(grid: number[][], rng: () => number) {
    const empty: Array<[number, number]> = [];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        if (grid[r][c] === 0) empty.push([r, c]);
      }
    }
    if (empty.length === 0) return;
    const [r, c] = empty[Math.floor(rng() * empty.length)];
    grid[r][c] = rng() < 0.9 ? 2 : 4;
  }

  private slide2048(grid: number[][], dir: 'up' | 'down' | 'left' | 'right'): { moved: boolean; gained: number } {
    let moved = false;
    let gained = 0;
    const compress = (line: number[]) => {
      const nonZero = line.filter((v) => v !== 0);
      const out: number[] = [];
      for (let i = 0; i < nonZero.length; i++) {
        if (i + 1 < nonZero.length && nonZero[i] === nonZero[i + 1]) {
          const merged = nonZero[i] * 2;
          out.push(merged);
          gained += merged;
          i++;
        } else {
          out.push(nonZero[i]);
        }
      }
      while (out.length < 4) out.push(0);
      return out;
    };

    for (let i = 0; i < 4; i++) {
      let line: number[];
      if (dir === 'left') line = [...grid[i]];
      else if (dir === 'right') line = [...grid[i]].reverse();
      else if (dir === 'up') line = [grid[0][i], grid[1][i], grid[2][i], grid[3][i]];
      else line = [grid[3][i], grid[2][i], grid[1][i], grid[0][i]];

      const res = compress(line);
      for (let j = 0; j < 4; j++) {
        if (res[j] !== line[j]) moved = true;
      }

      if (dir === 'left') grid[i] = res;
      else if (dir === 'right') grid[i] = res.reverse();
      else if (dir === 'up') {
        for (let r = 0; r < 4; r++) grid[r][i] = res[r];
      } else {
        for (let r = 0; r < 4; r++) grid[3 - r][i] = res[r];
      }
    }
    return { moved, gained };
  }

  private toggleLightsOut(grid: boolean[][], r: number, c: number) {
    const coords = [[r, c], [r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]];
    for (const [nr, nc] of coords) {
      if (nr >= 0 && nr < 5 && nc >= 0 && nc < 5) grid[nr][nc] = !grid[nr][nc];
    }
  }

  private floodFill(grid: number[][], r: number, c: number, fromColor: number, toColor: number) {
    const stack: Array<[number, number]> = [[r, c]];
    while (stack.length > 0) {
      const [cr, cc] = stack.pop()!;
      if (cr < 0 || cr >= 10 || cc < 0 || cc >= 10 || grid[cr][cc] !== fromColor) continue;
      grid[cr][cc] = toColor;
      stack.push([cr - 1, cc], [cr + 1, cc], [cr, cc - 1], [cr, cc + 1]);
    }
  }

  private countConnectedRegion(grid: number[][], r: number, c: number): number {
    const target = grid[r][c];
    const visited = new Set<string>();
    const stack: Array<[number, number]> = [[r, c]];
    while (stack.length > 0) {
      const [cr, cc] = stack.pop()!;
      const key = `${cr},${cc}`;
      if (cr < 0 || cr >= 10 || cc < 0 || cc >= 10 || visited.has(key) || grid[cr][cc] !== target) continue;
      visited.add(key);
      stack.push([cr - 1, cc], [cr + 1, cc], [cr, cc - 1], [cr, cc + 1]);
    }
    return visited.size;
  }

  private revealMinesweeper(visible: number[][], r: number, c: number, size: number) {
    const stack: Array<[number, number]> = [[r, c]];
    while (stack.length > 0) {
      const [cr, cc] = stack.pop()!;
      if (cr < 0 || cr >= size || cc < 0 || cc >= size || visible[cr][cc] >= 0) continue;
      let count = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = cr + dr;
          const nc = cc + dc;
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && this.minesweeperMines[nr][nc]) count++;
        }
      }
      visible[cr][cc] = count;
      if (count === 0) {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr !== 0 || dc !== 0) stack.push([cr + dr, cc + dc]);
          }
        }
      }
    }
  }

  private computeLineClues(line: number[]): number[] {
    const clues: number[] = [];
    let run = 0;
    for (const v of line) {
      if (v === 1) run++;
      else if (run > 0) {
        clues.push(run);
        run = 0;
      }
    }
    if (run > 0) clues.push(run);
    return clues.length > 0 ? clues : [0];
  }

  private syncState() {
    this.state.boardsJson = JSON.stringify(this.boards);
    this.state.progressJson = JSON.stringify(this.progress);
  }
}

import colyseus from 'colyseus';
import type { Client } from 'colyseus';
const { Room } = colyseus;
import {
  TabletopClassicState,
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

// ---------- Mancala ----------
interface MancalaBoard {
  kind: 'mancala';
  pits: number[]; // 0..5 seat 0, 6 store 0, 7..12 seat 1, 13 store 1
  lastMove?: { seat: number; pit: number; extraTurn: boolean; captured: number };
}

// ---------- Dots & Boxes ----------
interface DotsBoxesBoard {
  kind: 'dots_and_boxes';
  rows: number;
  cols: number;
  hEdges: number[][]; // (rows+1) x cols: -1 unclaimed, else seat
  vEdges: number[][]; // rows x (cols+1)
  boxes: number[][];  // rows x cols: -1 unclaimed, else seat
  lastEdge?: { orientation: 'h' | 'v'; r: number; c: number; seat: number };
}

// ---------- Backgammon ----------
interface BackgammonBoard {
  kind: 'backgammon';
  points: number[]; // length 24: >0 seat 0 checkers, <0 seat 1 checkers
  bar: [number, number];
  borneOff: [number, number];
  dice: number[];
  remainingDice: number[];
  rolled: boolean;
  lastMove?: string;
}

// ---------- Chinese Checkers ----------
interface HexCoord {
  q: number;
  r: number;
}
interface ChineseCheckersBoard {
  kind: 'chinese_checkers';
  cells: Record<string, number>; // "q,r" -> -1 empty, 0..N seat
  targets: Record<string, string[]>; // seat -> array of "q,r" target keys
  lastMove?: { from: string; to: string; seat: number };
}

// ---------- Carrom 2D ----------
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
  queenPendingSeat: number; // -1 none, else seat needing cover
  queenOwner: number;
  lastEvent: string;
}

// ---------- Yacht Dice ----------
interface YachtBoard {
  kind: 'yacht_dice';
  dice: number[];
  held: boolean[];
  rollsLeft: number;
  scorecards: Record<string, Record<string, number | null>>;
}

// ---------- Block Dominoes ----------
interface DominoTile {
  a: number;
  b: number;
}
interface DominoBoard {
  kind: 'dominoes_block';
  chain: DominoTile[];
  leftEnd: number | null;
  rightEnd: number | null;
  hands: Record<string, DominoTile[]>;
  boneyardCount: number;
  passesInRow: number;
}

// ---------- Farkle ----------
interface FarkleBoard {
  kind: 'farkle';
  dice: number[];
  turnScore: number;
  canRoll: boolean;
  targetScore: number;
  lastEvent: string;
}

// ---------- RPSLS ----------
interface RpslsBoard {
  kind: 'rpsls';
  round: number;
  targetWins: number;
  choices: Record<string, string>;
  revealed: Record<string, string>;
  lastOutcome: string;
}

// ---------- Spectrum Guess ----------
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

const SPECTRUM_PAIRS: Array<[string, string]> = [
  ['Freezing', 'Scorching'],
  ['Underrated', 'Overrated'],
  ['Quiet', 'Deafening'],
  ['Ancient', 'Futuristic'],
  ['Tiny', 'Colossal'],
  ['Boring', 'Thrilling'],
  ['Sweet', 'Savory'],
  ['Easy to Learn', 'Impossible to Master'],
];

const YACHT_CATEGORIES = [
  'ones', 'twos', 'threes', 'fours', 'fives', 'sixes',
  'choice', 'four_of_a_kind', 'full_house', 'small_straight', 'large_straight', 'yacht',
];

const RPSLS_BEATS: Record<string, string[]> = {
  rock: ['scissors', 'lizard'],
  paper: ['rock', 'spock'],
  scissors: ['paper', 'lizard'],
  lizard: ['spock', 'paper'],
  spock: ['scissors', 'rock'],
};

const HEX_DIRS: HexCoord[] = [
  { q: 1, r: 0 }, { q: -1, r: 0 },
  { q: 0, r: 1 }, { q: 0, r: -1 },
  { q: 1, r: -1 }, { q: -1, r: 1 },
];

export class TabletopClassicRoom extends Room<TabletopClassicState> {
  maxClients = 6;
  private board!: AnyTabletopBoard;
  private scores: Record<string, number> = {};
  private dominoBoneyard: DominoTile[] = [];
  private botTimer: ReturnType<typeof setTimeout> | null = null;

  onCreate(options: JoinOptions) {
    this.setState(new TabletopClassicState());
    this.state.roomCode = (options.roomCode || 'CLUB').toUpperCase();
    this.state.gameId = options.gameId || 'mancala';
    this.state.variant = this.normalizeVariant(options.variant || options.gameId || 'mancala');
    this.maxClients = this.state.variant === 'chinese_checkers' ? 6 : 2;
    this.state.status = 'waiting';
    this.state.turnSeat = 0;

    this.initBoard();
    this.registerMessages();
  }

  private normalizeVariant(raw: string): string {
    const v = raw.toLowerCase().replace(/-/g, '_');
    if (v.includes('dots')) return 'dots_and_boxes';
    if (v.includes('backgammon')) return 'backgammon';
    if (v.includes('chinese')) return 'chinese_checkers';
    if (v.includes('carrom')) return 'carrom_2d';
    if (v.includes('yacht')) return 'yacht_dice';
    if (v.includes('domino')) return 'dominoes_block';
    if (v.includes('farkle')) return 'farkle';
    if (v.includes('rps')) return 'rpsls';
    if (v.includes('spectrum')) return 'spectrum_guess';
    return 'mancala';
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
    this.scores[String(seat)] = 0;
    this.addChat('System', `${player.nickname} joined the table.`);

    if (this.state.players.size >= 2 && this.state.status === 'waiting') {
      this.startMatch();
    } else {
      this.syncState();
    }
  }

  onLeave(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (player) {
      this.addChat('System', `${player.nickname} left the table.`);
      this.state.players.delete(client.sessionId);
    }
    if (this.state.players.size < 2 && this.state.status === 'playing') {
      this.state.status = 'waiting';
    }
    this.syncState();
  }

  onDispose() {
    if (this.botTimer) clearTimeout(this.botTimer);
  }

  private nextFreeSeat(): number {
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.seat));
    for (let i = 0; i < this.maxClients; i++) {
      if (!used.has(i)) return i;
    }
    return this.state.players.size;
  }

  private getPlayerBySeat(seat: number): ArcadePlayerSchema | undefined {
    let found: ArcadePlayerSchema | undefined;
    this.state.players.forEach((p) => {
      if (p.seat === seat) found = p;
    });
    return found;
  }

  private getActiveSeats(): number[] {
    const seats: number[] = [];
    this.state.players.forEach((p) => seats.push(p.seat));
    return seats.sort((a, b) => a - b);
  }

  private advanceTurnSeat(): number {
    const seats = this.getActiveSeats();
    if (seats.length === 0) return 0;
    const idx = seats.indexOf(this.state.turnSeat);
    const next = seats[(idx + 1) % seats.length];
    this.state.turnSeat = next;
    return next;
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
    while (this.state.chat.length > 60) {
      this.state.chat.shift();
    }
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
      bot.nickname = `Club Bot ${seat + 1}`;
      bot.color = SEAT_COLORS[seat % SEAT_COLORS.length];
      bot.seat = seat;
      bot.ready = true;
      bot.score = 0;
      bot.isBot = true;
      this.state.players.set(botId, bot);
      this.scores[String(seat)] = 0;
      this.addChat('System', `${bot.nickname} took a seat.`);
      if (this.state.players.size >= 2 && this.state.status === 'waiting') {
        this.startMatch();
      } else {
        this.syncState();
      }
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

    const handleMove = (client: Client, payload: Record<string, unknown>) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || this.state.status !== 'playing') return;
      this.processAction(player.seat, payload || {});
    };

    this.onMessage('move', handleMove);
    this.onMessage('action', handleMove);
    this.onMessage('roll', (client, payload: Record<string, unknown>) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || this.state.status !== 'playing') return;
      this.processAction(player.seat, { ...(payload || {}), type: 'roll' });
    });
    this.onMessage('strike', (client, payload: Record<string, unknown>) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || this.state.status !== 'playing') return;
      this.processAction(player.seat, { ...(payload || {}), type: 'strike' });
    });
  }

  private startMatch() {
    this.state.status = 'playing';
    this.state.winner = '';
    const seats = this.getActiveSeats();
    this.state.turnSeat = seats[0] ?? 0;
    this.scores = {};
    this.state.players.forEach((p) => {
      p.score = 0;
      this.scores[String(p.seat)] = 0;
    });
    this.initBoard();
    this.syncState();
    this.scheduleBotIfNeeded();
  }

  private initBoard() {
    switch (this.state.variant) {
      case 'mancala':
        this.board = {
          kind: 'mancala',
          pits: [4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0],
        };
        break;
      case 'dots_and_boxes': {
        const rows = 4;
        const cols = 4;
        this.board = {
          kind: 'dots_and_boxes',
          rows,
          cols,
          hEdges: Array.from({ length: rows + 1 }, () => Array(cols).fill(-1)),
          vEdges: Array.from({ length: rows }, () => Array(cols + 1).fill(-1)),
          boxes: Array.from({ length: rows }, () => Array(cols).fill(-1)),
        };
        break;
      }
      case 'backgammon': {
        const points = Array(24).fill(0);
        // Standard Backgammon setup: seat 0 moves 0->23, seat 1 moves 23->0
        points[0] = 2;
        points[11] = 5;
        points[16] = 3;
        points[18] = 5;
        points[23] = -2;
        points[12] = -5;
        points[7] = -3;
        points[5] = -5;
        this.board = {
          kind: 'backgammon',
          points,
          bar: [0, 0],
          borneOff: [0, 0],
          dice: [],
          remainingDice: [],
          rolled: false,
        };
        break;
      }
      case 'chinese_checkers':
        this.board = this.createChineseCheckersBoard();
        break;
      case 'carrom_2d':
        this.board = this.createCarromBoard();
        break;
      case 'yacht_dice': {
        const scorecards: Record<string, Record<string, number | null>> = {};
        for (const s of [0, 1]) {
          scorecards[String(s)] = {};
          for (const cat of YACHT_CATEGORIES) scorecards[String(s)][cat] = null;
        }
        this.board = {
          kind: 'yacht_dice',
          dice: [1, 2, 3, 4, 5],
          held: [false, false, false, false, false],
          rollsLeft: 3,
          scorecards,
        };
        break;
      }
      case 'dominoes_block': {
        const deck: DominoTile[] = [];
        for (let a = 0; a <= 6; a++) {
          for (let b = a; b <= 6; b++) deck.push({ a, b });
        }
        for (let i = deck.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [deck[i], deck[j]] = [deck[j], deck[i]];
        }
        const hands: Record<string, DominoTile[]> = {
          '0': deck.splice(0, 7),
          '1': deck.splice(0, 7),
        };
        this.dominoBoneyard = deck;
        this.board = {
          kind: 'dominoes_block',
          chain: [],
          leftEnd: null,
          rightEnd: null,
          hands,
          boneyardCount: deck.length,
          passesInRow: 0,
        };
        break;
      }
      case 'farkle':
        this.board = {
          kind: 'farkle',
          dice: [],
          turnScore: 0,
          canRoll: true,
          targetScore: 3000,
          lastEvent: 'Roll to start your turn!',
        };
        break;
      case 'rpsls':
        this.board = {
          kind: 'rpsls',
          round: 1,
          targetWins: 3,
          choices: {},
          revealed: {},
          lastOutcome: 'Pick Rock, Paper, Scissors, Lizard, or Spock!',
        };
        break;
      case 'spectrum_guess': {
        const pair = SPECTRUM_PAIRS[Math.floor(Math.random() * SPECTRUM_PAIRS.length)];
        this.board = {
          kind: 'spectrum_guess',
          round: 1,
          maxRounds: 5,
          leftLabel: pair[0],
          rightLabel: pair[1],
          targetValue: Math.floor(Math.random() * 101),
          clue: '',
          clueGiverSeat: 0,
          guesses: {},
          phase: 'clue',
        };
        break;
      }
    }
  }

  private createChineseCheckersBoard(): ChineseCheckersBoard {
    const cells: Record<string, number> = {};
    // Build classic diamond + top/bottom triangles (compact 61-cell hex star for 2 players)
    const southTriangle: string[] = [];
    const northTriangle: string[] = [];
    for (let r = -4; r <= 4; r++) {
      const qMin = Math.max(-4, -r - 4);
      const qMax = Math.min(4, -r + 4);
      for (let q = qMin; q <= qMax; q++) {
        cells[`${q},${r}`] = -1;
      }
    }
    // North triangle (seat 0 start, seat 1 target): r = -5..-8
    for (let row = 1; row <= 4; row++) {
      const r = -4 - row;
      for (let i = 0; i < 5 - row; i++) {
        const q = row + i;
        const key = `${q},${r}`;
        cells[key] = 0;
        northTriangle.push(key);
      }
    }
    // South triangle (seat 1 start, seat 0 target): r = 5..8
    for (let row = 1; row <= 4; row++) {
      const r = 4 + row;
      for (let i = 0; i < 5 - row; i++) {
        const q = -4 + i;
        const key = `${q},${r}`;
        cells[key] = 1;
        southTriangle.push(key);
      }
    }
    return {
      kind: 'chinese_checkers',
      cells,
      targets: { '0': southTriangle, '1': northTriangle },
    };
  }

  private createCarromBoard(): CarromBoard {
    const size = 600;
    const cx = size / 2;
    const cy = size / 2;
    const coins: CarromCoin[] = [];
    coins.push({ id: 'queen', type: 'queen', x: cx, y: cy, vx: 0, vy: 0, r: 12, pocketed: false });

    // Inner ring of 6 alternating white/black
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3;
      coins.push({
        id: `inner_${i}`,
        type: i % 2 === 0 ? 'white' : 'black',
        x: cx + Math.cos(ang) * 26,
        y: cy + Math.sin(ang) * 26,
        vx: 0,
        vy: 0,
        r: 12,
        pocketed: false,
      });
    }
    // Outer ring of 12
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI) / 6;
      coins.push({
        id: `outer_${i}`,
        type: i % 2 === 0 ? 'white' : 'black',
        x: cx + Math.cos(ang) * 52,
        y: cy + Math.sin(ang) * 52,
        vx: 0,
        vy: 0,
        r: 12,
        pocketed: false,
      });
    }
    coins.push({
      id: 'striker',
      type: 'striker',
      x: cx,
      y: size - 90,
      vx: 0,
      vy: 0,
      r: 16,
      pocketed: false,
    });
    return {
      kind: 'carrom_2d',
      size,
      coins,
      queenPendingSeat: -1,
      queenOwner: -1,
      lastEvent: 'Seat 1 to break!',
    };
  }

  private processAction(seat: number, payload: Record<string, unknown>) {
    switch (this.board.kind) {
      case 'mancala':
        this.handleMancala(seat, payload);
        break;
      case 'dots_and_boxes':
        this.handleDotsBoxes(seat, payload);
        break;
      case 'backgammon':
        this.handleBackgammon(seat, payload);
        break;
      case 'chinese_checkers':
        this.handleChineseCheckers(seat, payload);
        break;
      case 'carrom_2d':
        this.handleCarrom(seat, payload);
        break;
      case 'yacht_dice':
        this.handleYacht(seat, payload);
        break;
      case 'dominoes_block':
        this.handleDominoes(seat, payload);
        break;
      case 'farkle':
        this.handleFarkle(seat, payload);
        break;
      case 'rpsls':
        this.handleRpsls(seat, payload);
        break;
      case 'spectrum_guess':
        this.handleSpectrum(seat, payload);
        break;
    }
    this.syncState();
    this.scheduleBotIfNeeded();
  }

  // ==================== MANCALA ====================
  private handleMancala(seat: number, payload: Record<string, unknown>) {
    if (this.board.kind !== 'mancala' || seat !== this.state.turnSeat) return;
    const pit = Number(payload.pit);
    if (!Number.isInteger(pit)) return;
    if (seat === 0 && (pit < 0 || pit > 5)) return;
    if (seat === 1 && (pit < 7 || pit > 12)) return;
    if (this.board.pits[pit] <= 0) return;

    let stones = this.board.pits[pit];
    this.board.pits[pit] = 0;
    const ownStore = seat === 0 ? 6 : 13;
    const oppStore = seat === 0 ? 13 : 6;
    let idx = pit;

    while (stones > 0) {
      idx = (idx + 1) % 14;
      if (idx === oppStore) continue;
      this.board.pits[idx] += 1;
      stones -= 1;
    }

    let captured = 0;
    const onOwnSide = seat === 0 ? idx >= 0 && idx <= 5 : idx >= 7 && idx <= 12;
    if (onOwnSide && this.board.pits[idx] === 1) {
      const oppIdx = 12 - idx;
      if (this.board.pits[oppIdx] > 0) {
        captured = this.board.pits[oppIdx] + 1;
        this.board.pits[ownStore] += captured;
        this.board.pits[idx] = 0;
        this.board.pits[oppIdx] = 0;
      }
    }

    const extraTurn = idx === ownStore;
    this.board.lastMove = { seat, pit, extraTurn, captured };

    // Check side empty
    const side0Sum = this.board.pits.slice(0, 6).reduce((a, b) => a + b, 0);
    const side1Sum = this.board.pits.slice(7, 13).reduce((a, b) => a + b, 0);
    if (side0Sum === 0 || side1Sum === 0) {
      for (let i = 0; i < 6; i++) {
        this.board.pits[6] += this.board.pits[i];
        this.board.pits[i] = 0;
      }
      for (let i = 7; i < 13; i++) {
        this.board.pits[13] += this.board.pits[i];
        this.board.pits[i] = 0;
      }
      this.setScore(0, this.board.pits[6]);
      this.setScore(1, this.board.pits[13]);
      this.finishByScore();
      return;
    }

    this.setScore(0, this.board.pits[6]);
    this.setScore(1, this.board.pits[13]);
    if (!extraTurn) {
      this.advanceTurnSeat();
    }
  }

  // ==================== DOTS & BOXES ====================
  private handleDotsBoxes(seat: number, payload: Record<string, unknown>) {
    if (this.board.kind !== 'dots_and_boxes' || seat !== this.state.turnSeat) return;
    const orientation = payload.orientation === 'v' ? 'v' : 'h';
    const r = Number(payload.r);
    const c = Number(payload.c);
    const { rows, cols, hEdges, vEdges, boxes } = this.board;

    if (orientation === 'h') {
      if (r < 0 || r > rows || c < 0 || c >= cols || hEdges[r][c] !== -1) return;
      hEdges[r][c] = seat;
    } else {
      if (r < 0 || r >= rows || c < 0 || c > cols || vEdges[r][c] !== -1) return;
      vEdges[r][c] = seat;
    }

    let completed = 0;
    for (let br = 0; br < rows; br++) {
      for (let bc = 0; bc < cols; bc++) {
        if (boxes[br][bc] !== -1) continue;
        if (
          hEdges[br][bc] !== -1 &&
          hEdges[br + 1][bc] !== -1 &&
          vEdges[br][bc] !== -1 &&
          vEdges[br][bc + 1] !== -1
        ) {
          boxes[br][bc] = seat;
          completed += 1;
        }
      }
    }

    this.board.lastEdge = { orientation, r, c, seat };
    if (completed > 0) {
      this.setScore(seat, (this.scores[String(seat)] || 0) + completed);
    } else {
      this.advanceTurnSeat();
    }

    const totalClaimed = boxes.flat().filter((v) => v !== -1).length;
    if (totalClaimed === rows * cols) {
      this.finishByScore();
    }
  }

  // ==================== BACKGAMMON ====================
  private getBackgammonLegalMoves(seat: number): Array<{ from: number | 'bar'; to: number | 'off'; die: number }> {
    if (this.board.kind !== 'backgammon') return [];
    const { points, bar, remainingDice } = this.board;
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

  private handleBackgammon(seat: number, payload: Record<string, unknown>) {
    if (this.board.kind !== 'backgammon' || seat !== this.state.turnSeat) return;

    if (payload.type === 'roll' || !this.board.rolled) {
      const d1 = 1 + Math.floor(Math.random() * 6);
      const d2 = 1 + Math.floor(Math.random() * 6);
      this.board.dice = [d1, d2];
      this.board.remainingDice = d1 === d2 ? [d1, d1, d1, d1] : [d1, d2];
      this.board.rolled = true;
      this.board.lastMove = `Seat ${seat + 1} rolled ${d1} & ${d2}`;
      if (this.getBackgammonLegalMoves(seat).length === 0) {
        this.board.lastMove += ' (no legal moves)';
        this.board.rolled = false;
        this.board.remainingDice = [];
        this.advanceTurnSeat();
      }
      return;
    }

    const legal = this.getBackgammonLegalMoves(seat);
    const fromVal = payload.from === 'bar' || payload.from === -1 ? 'bar' : Number(payload.from);
    const toVal = payload.to === 'off' ? 'off' : Number(payload.to);
    const chosen = legal.find(
      (m) => m.from === fromVal && (payload.to === undefined ? m.die === Number(payload.die) : m.to === toVal)
    );
    if (!chosen) return;

    // Remove from source
    if (chosen.from === 'bar') {
      this.board.bar[seat] -= 1;
    } else {
      this.board.points[chosen.from] += seat === 0 ? -1 : 1;
    }

    // Place on destination
    if (chosen.to === 'off') {
      this.board.borneOff[seat] += 1;
      this.setScore(seat, this.board.borneOff[seat]);
    } else {
      const opp = 1 - seat;
      const destVal = this.board.points[chosen.to];
      if ((seat === 0 && destVal === -1) || (seat === 1 && destVal === 1)) {
        this.board.points[chosen.to] = 0;
        this.board.bar[opp] += 1;
      }
      this.board.points[chosen.to] += seat === 0 ? 1 : -1;
    }

    const dieIdx = this.board.remainingDice.indexOf(chosen.die);
    if (dieIdx !== -1) this.board.remainingDice.splice(dieIdx, 1);
    this.board.lastMove = `Seat ${seat + 1}: ${chosen.from} → ${chosen.to}`;

    if (this.board.borneOff[seat] >= 15) {
      this.declareWinner(seat);
      return;
    }

    if (this.board.remainingDice.length === 0 || this.getBackgammonLegalMoves(seat).length === 0) {
      this.board.rolled = false;
      this.board.remainingDice = [];
      this.advanceTurnSeat();
    }
  }

  // ==================== CHINESE CHECKERS ====================
  private getChineseCheckersReachable(fromKey: string): Set<string> {
    const reachable = new Set<string>();
    if (this.board.kind !== 'chinese_checkers') return reachable;
    const [fq, fr] = fromKey.split(',').map(Number);

    // Adjacent 1-step moves
    for (const d of HEX_DIRS) {
      const nk = `${fq + d.q},${fr + d.r}`;
      if (this.board.cells[nk] === -1) reachable.add(nk);
    }

    // BFS multi-hop jumps
    const visited = new Set<string>([fromKey]);
    const queue: HexCoord[] = [{ q: fq, r: fr }];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const d of HEX_DIRS) {
        const midKey = `${cur.q + d.q},${cur.r + d.r}`;
        const landQ = cur.q + d.q * 2;
        const landR = cur.r + d.r * 2;
        const landKey = `${landQ},${landR}`;
        if (
          this.board.cells[midKey] !== undefined &&
          this.board.cells[midKey] !== -1 &&
          this.board.cells[landKey] === -1 &&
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

  private handleChineseCheckers(seat: number, payload: Record<string, unknown>) {
    if (this.board.kind !== 'chinese_checkers' || seat !== this.state.turnSeat) return;
    const fromKey = String(payload.from || '');
    const toKey = String(payload.to || '');
    if (this.board.cells[fromKey] !== seat || this.board.cells[toKey] !== -1) return;

    const reachable = this.getChineseCheckersReachable(fromKey);
    if (!reachable.has(toKey)) return;

    this.board.cells[fromKey] = -1;
    this.board.cells[toKey] = seat;
    this.board.lastMove = { from: fromKey, to: toKey, seat };

    const targets = this.board.targets[String(seat)] || [];
    const inTarget = targets.filter((k) => this.board.cells[k] === seat).length;
    this.setScore(seat, inTarget);
    if (inTarget === targets.length && targets.length > 0) {
      this.declareWinner(seat);
      return;
    }
    this.advanceTurnSeat();
  }

  // ==================== CARROM 2D ====================
  private handleCarrom(seat: number, payload: Record<string, unknown>) {
    if (this.board.kind !== 'carrom_2d' || seat !== this.state.turnSeat) return;
    const striker = this.board.coins.find((c) => c.type === 'striker');
    if (!striker) return;

    const size = this.board.size;
    const baselineY = seat === 0 ? size - 90 : 90;
    const sx = Math.max(110, Math.min(size - 110, Number(payload.strikerX ?? size / 2)));
    const angle = Number(payload.angle ?? (seat === 0 ? -Math.PI / 2 : Math.PI / 2));
    const power = Math.max(4, Math.min(26, Number(payload.power ?? 16)));

    striker.pocketed = false;
    striker.x = sx;
    striker.y = baselineY;
    striker.vx = Math.cos(angle) * power;
    striker.vy = Math.sin(angle) * power;

    const pockets = [
      { x: 28, y: 28 },
      { x: size - 28, y: 28 },
      { x: 28, y: size - 28 },
      { x: size - 28, y: size - 28 },
    ];

    const pocketedThisTurn: CarromCoin[] = [];
    const activeCoins = () => this.board.kind === 'carrom_2d' ? this.board.coins.filter((c) => !c.pocketed) : [];

    for (let step = 0; step < 260; step++) {
      const list = activeCoins();
      let moving = false;

      for (const c of list) {
        c.x += c.vx;
        c.y += c.vy;
        c.vx *= 0.982;
        c.vy *= 0.982;
        if (Math.abs(c.vx) < 0.06) c.vx = 0;
        if (Math.abs(c.vy) < 0.06) c.vy = 0;
        if (c.vx !== 0 || c.vy !== 0) moving = true;

        // Wall bounce
        if (c.x - c.r < 18) { c.x = 18 + c.r; c.vx = Math.abs(c.vx) * 0.85; }
        if (c.x + c.r > size - 18) { c.x = size - 18 - c.r; c.vx = -Math.abs(c.vx) * 0.85; }
        if (c.y - c.r < 18) { c.y = 18 + c.r; c.vy = Math.abs(c.vy) * 0.85; }
        if (c.y + c.r > size - 18) { c.y = size - 18 - c.r; c.vy = -Math.abs(c.vy) * 0.85; }

        // Pocket check
        for (const pk of pockets) {
          if (Math.hypot(c.x - pk.x, c.y - pk.y) < 24) {
            c.pocketed = true;
            c.vx = 0;
            c.vy = 0;
            pocketedThisTurn.push(c);
            break;
          }
        }
      }

      // Elastic disc-disc collisions
      const alive = activeCoins();
      for (let i = 0; i < alive.length; i++) {
        for (let j = i + 1; j < alive.length; j++) {
          const a = alive[i];
          const b = alive[j];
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

            const dvx = a.vx - b.vx;
            const dvy = a.vy - b.vy;
            const rel = dvx * nx + dvy * ny;
            if (rel > 0) {
              const imp = rel * 0.92;
              a.vx -= imp * nx;
              a.vy -= imp * ny;
              b.vx += imp * nx;
              b.vy += imp * ny;
            }
          }
        }
      }

      if (!moving) break;
    }

    const ownType = seat === 0 ? 'white' : 'black';
    const strikerFoul = pocketedThisTurn.some((c) => c.type === 'striker');
    const ownPocketed = pocketedThisTurn.filter((c) => c.type === ownType).length;
    const queenPocketed = pocketedThisTurn.some((c) => c.type === 'queen');

    if (strikerFoul) {
      // Return one pocketed own coin to center if possible
      const returnCoin = this.board.coins.find((c) => c.type === ownType && c.pocketed);
      if (returnCoin) {
        returnCoin.pocketed = false;
        returnCoin.x = size / 2;
        returnCoin.y = size / 2;
      }
      this.board.lastEvent = `Seat ${seat + 1} fouled striker!`;
    } else if (queenPocketed) {
      this.board.queenPendingSeat = seat;
      this.board.lastEvent = `Seat ${seat + 1} pocketed the Queen! Cover it next shot.`;
    } else if (this.board.queenPendingSeat === seat) {
      if (ownPocketed > 0) {
        this.board.queenOwner = seat;
        this.board.queenPendingSeat = -1;
        this.board.lastEvent = `Seat ${seat + 1} covered the Queen (+3)!`;
      } else {
        const queen = this.board.coins.find((c) => c.type === 'queen');
        if (queen) {
          queen.pocketed = false;
          queen.x = size / 2;
          queen.y = size / 2;
        }
        this.board.queenPendingSeat = -1;
        this.board.lastEvent = 'Queen returned to center.';
      }
    } else if (ownPocketed > 0) {
      this.board.lastEvent = `Seat ${seat + 1} pocketed ${ownPocketed} ${ownType} coin(s)!`;
    } else {
      this.board.lastEvent = `No ${ownType} coin pocketed.`;
    }

    const whitePocketed = this.board.coins.filter((c) => c.type === 'white' && c.pocketed).length;
    const blackPocketed = this.board.coins.filter((c) => c.type === 'black' && c.pocketed).length;
    this.setScore(0, whitePocketed + (this.board.queenOwner === 0 ? 3 : 0));
    this.setScore(1, blackPocketed + (this.board.queenOwner === 1 ? 3 : 0));

    if (whitePocketed === 9) {
      this.declareWinner(0);
      return;
    }
    if (blackPocketed === 9) {
      this.declareWinner(1);
      return;
    }

    if (strikerFoul || (ownPocketed === 0 && !queenPocketed)) {
      this.advanceTurnSeat();
    }
    striker.pocketed = false;
    striker.x = size / 2;
    striker.y = this.state.turnSeat === 0 ? size - 90 : 90;
  }

  // ==================== YACHT DICE ====================
  private scoreYachtCategory(cat: string, dice: number[]): number {
    const counts: Record<number, number> = {};
    for (const d of dice) counts[d] = (counts[d] || 0) + 1;
    const vals = Object.values(counts).sort((a, b) => b - a);
    const sum = dice.reduce((a, b) => a + b, 0);
    const sorted = Array.from(new Set(dice)).sort((a, b) => a - b).join('');
    switch (cat) {
      case 'ones': return (counts[1] || 0) * 1;
      case 'twos': return (counts[2] || 0) * 2;
      case 'threes': return (counts[3] || 0) * 3;
      case 'fours': return (counts[4] || 0) * 4;
      case 'fives': return (counts[5] || 0) * 5;
      case 'sixes': return (counts[6] || 0) * 6;
      case 'choice': return sum;
      case 'four_of_a_kind': return vals[0] >= 4 ? sum : 0;
      case 'full_house': return vals[0] === 3 && vals[1] === 2 ? sum : 0;
      case 'small_straight': return sorted.includes('1234') || sorted.includes('2345') || sorted.includes('3456') ? 30 : 0;
      case 'large_straight': return sorted === '12345' || sorted === '23456' ? 40 : 0;
      case 'yacht': return vals[0] === 5 ? 50 : 0;
      default: return 0;
    }
  }

  private handleYacht(seat: number, payload: Record<string, unknown>) {
    if (this.board.kind !== 'yacht_dice' || seat !== this.state.turnSeat) return;
    if (payload.type === 'toggle_hold') {
      const idx = Number(payload.index);
      if (idx >= 0 && idx < 5 && this.board.rollsLeft < 3) {
        this.board.held[idx] = !this.board.held[idx];
      }
      return;
    }
    if (payload.type === 'roll' && this.board.rollsLeft > 0) {
      for (let i = 0; i < 5; i++) {
        if (!this.board.held[i] || this.board.rollsLeft === 3) {
          this.board.dice[i] = 1 + Math.floor(Math.random() * 6);
        }
      }
      this.board.rollsLeft -= 1;
      return;
    }
    if (payload.type === 'score' && typeof payload.category === 'string') {
      const card = this.board.scorecards[String(seat)];
      if (!card || card[payload.category] !== null) return;
      card[payload.category] = this.scoreYachtCategory(payload.category, this.board.dice);
      const total = Object.values(card).reduce<number>((acc, v) => acc + (v ?? 0), 0);
      this.setScore(seat, total);
      this.board.rollsLeft = 3;
      this.board.held = [false, false, false, false, false];
      this.advanceTurnSeat();

      const allDone = Object.values(this.board.scorecards).every((c) =>
        Object.values(c).every((v) => v !== null)
      );
      if (allDone) this.finishByScore();
    }
  }

  // ==================== BLOCK DOMINOES ====================
  private handleDominoes(seat: number, payload: Record<string, unknown>) {
    if (this.board.kind !== 'dominoes_block' || seat !== this.state.turnSeat) return;
    const hand = this.board.hands[String(seat)];
    if (!hand) return;

    if (payload.type === 'pass' || payload.type === 'draw') {
      if (this.dominoBoneyard.length > 0) {
        hand.push(this.dominoBoneyard.pop()!);
        this.board.boneyardCount = this.dominoBoneyard.length;
        return;
      }
      this.board.passesInRow += 1;
      if (this.board.passesInRow >= 2) {
        // Lowest pip sum wins
        const pips0 = this.board.hands['0'].reduce((s, t) => s + t.a + t.b, 0);
        const pips1 = this.board.hands['1'].reduce((s, t) => s + t.a + t.b, 0);
        this.setScore(0, Math.max(0, 100 - pips0));
        this.setScore(1, Math.max(0, 100 - pips1));
        this.finishByScore();
        return;
      }
      this.advanceTurnSeat();
      return;
    }

    const idx = Number(payload.tileIndex);
    const side = payload.side === 'left' ? 'left' : 'right';
    const tile = hand[idx];
    if (!tile) return;

    if (this.board.chain.length === 0) {
      this.board.chain.push(tile);
      this.board.leftEnd = tile.a;
      this.board.rightEnd = tile.b;
    } else if (side === 'left') {
      if (tile.b === this.board.leftEnd) {
        this.board.chain.unshift(tile);
        this.board.leftEnd = tile.a;
      } else if (tile.a === this.board.leftEnd) {
        this.board.chain.unshift({ a: tile.b, b: tile.a });
        this.board.leftEnd = tile.b;
      } else return;
    } else {
      if (tile.a === this.board.rightEnd) {
        this.board.chain.push(tile);
        this.board.rightEnd = tile.b;
      } else if (tile.b === this.board.rightEnd) {
        this.board.chain.push({ a: tile.b, b: tile.a });
        this.board.rightEnd = tile.a;
      } else return;
    }

    hand.splice(idx, 1);
    this.board.passesInRow = 0;
    this.setScore(seat, 7 - hand.length);
    if (hand.length === 0) {
      this.declareWinner(seat);
      return;
    }
    this.advanceTurnSeat();
  }

  // ==================== FARKLE ====================
  private handleFarkle(seat: number, payload: Record<string, unknown>) {
    if (this.board.kind !== 'farkle' || seat !== this.state.turnSeat) return;
    if (payload.type === 'bank' && this.board.turnScore > 0) {
      const next = (this.scores[String(seat)] || 0) + this.board.turnScore;
      this.setScore(seat, next);
      this.board.lastEvent = `Seat ${seat + 1} banked ${this.board.turnScore}!`;
      this.board.turnScore = 0;
      this.board.dice = [];
      if (next >= this.board.targetScore) {
        this.declareWinner(seat);
        return;
      }
      this.advanceTurnSeat();
      return;
    }

    // Roll 6 dice and auto-score standard Farkle combinations
    const dice = Array.from({ length: 6 }, () => 1 + Math.floor(Math.random() * 6));
    this.board.dice = dice;
    const counts: Record<number, number> = {};
    for (const d of dice) counts[d] = (counts[d] || 0) + 1;
    let pts = 0;
    for (let face = 1; face <= 6; face++) {
      const c = counts[face] || 0;
      if (c >= 3) {
        pts += (face === 1 ? 1000 : face * 100) * (c - 2);
      } else {
        if (face === 1) pts += c * 100;
        if (face === 5) pts += c * 50;
      }
    }
    if (pts === 0) {
      this.board.turnScore = 0;
      this.board.lastEvent = `FARKLE! Seat ${seat + 1} loses turn points.`;
      this.advanceTurnSeat();
    } else {
      this.board.turnScore += pts;
      this.board.lastEvent = `Rolled +${pts} (turn total: ${this.board.turnScore}). Bank or roll again!`;
    }
  }

  // ==================== RPSLS ====================
  private handleRpsls(seat: number, payload: Record<string, unknown>) {
    if (this.board.kind !== 'rpsls') return;
    const choice = String(payload.choice || '').toLowerCase();
    if (!RPSLS_BEATS[choice]) return;
    this.board.choices[String(seat)] = choice;

    // If opponent is bot, pick immediately
    this.state.players.forEach((p) => {
      if (p.isBot && !this.board.choices[String(p.seat)] && this.board.kind === 'rpsls') {
        const opts = Object.keys(RPSLS_BEATS);
        this.board.choices[String(p.seat)] = opts[Math.floor(Math.random() * opts.length)];
      }
    });

    if (this.board.choices['0'] && this.board.choices['1']) {
      const c0 = this.board.choices['0'];
      const c1 = this.board.choices['1'];
      this.board.revealed = { '0': c0, '1': c1 };
      if (c0 === c1) {
        this.board.lastOutcome = `Tie! Both played ${c0}.`;
      } else if (RPSLS_BEATS[c0].includes(c1)) {
        this.setScore(0, (this.scores['0'] || 0) + 1);
        this.board.lastOutcome = `${c0} beats ${c1}! Seat 1 wins round ${this.board.round}.`;
      } else {
        this.setScore(1, (this.scores['1'] || 0) + 1);
        this.board.lastOutcome = `${c1} beats ${c0}! Seat 2 wins round ${this.board.round}.`;
      }
      this.board.choices = {};
      this.board.round += 1;
      if ((this.scores['0'] || 0) >= this.board.targetWins) this.declareWinner(0);
      else if ((this.scores['1'] || 0) >= this.board.targetWins) this.declareWinner(1);
    }
  }

  // ==================== SPECTRUM GUESS ====================
  private handleSpectrum(seat: number, payload: Record<string, unknown>) {
    if (this.board.kind !== 'spectrum_guess') return;
    if (this.board.phase === 'clue' && seat === this.board.clueGiverSeat) {
      const clue = String(payload.clue || '').trim().slice(0, 60);
      if (!clue) return;
      this.board.clue = clue;
      this.board.phase = 'guess';
      return;
    }
    if (this.board.phase === 'guess' && seat !== this.board.clueGiverSeat) {
      const val = Math.max(0, Math.min(100, Number(payload.guess ?? 50)));
      this.board.guesses[String(seat)] = val;
      const diff = Math.abs(val - this.board.targetValue);
      const pts = diff <= 5 ? 4 : diff <= 12 ? 3 : diff <= 20 ? 2 : diff <= 30 ? 1 : 0;
      this.setScore(seat, (this.scores[String(seat)] || 0) + pts);
      this.board.phase = 'reveal';
      return;
    }
    if (this.board.phase === 'reveal' && payload.type === 'next') {
      if (this.board.round >= this.board.maxRounds) {
        this.finishByScore();
        return;
      }
      const pair = SPECTRUM_PAIRS[Math.floor(Math.random() * SPECTRUM_PAIRS.length)];
      this.board.round += 1;
      this.board.leftLabel = pair[0];
      this.board.rightLabel = pair[1];
      this.board.targetValue = Math.floor(Math.random() * 101);
      this.board.clue = '';
      this.board.guesses = {};
      this.board.clueGiverSeat = 1 - this.board.clueGiverSeat;
      this.board.phase = 'clue';
    }
  }

  // ==================== BOT AI ====================
  private scheduleBotIfNeeded() {
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    if (this.state.status !== 'playing') return;
    const current = this.getPlayerBySeat(this.state.turnSeat);
    if (!current || !current.isBot) return;

    this.botTimer = setTimeout(() => {
      if (this.state.status !== 'playing') return;
      this.executeBotTurn(current.seat);
    }, 650);
  }

  private executeBotTurn(seat: number) {
    switch (this.board.kind) {
      case 'mancala': {
        const start = seat === 0 ? 0 : 7;
        const ownStore = seat === 0 ? 6 : 13;
        const valid: number[] = [];
        for (let i = start; i < start + 6; i++) {
          if (this.board.pits[i] > 0) valid.push(i);
        }
        if (valid.length === 0) return;
        // Prefer exact extra-turn landing in own store
        const extra = valid.find((p) => p + this.board.pits[p] === ownStore);
        const pick = extra ?? valid[Math.floor(Math.random() * valid.length)];
        this.processAction(seat, { pit: pick });
        break;
      }
      case 'dots_and_boxes': {
        const { rows, cols, hEdges, vEdges } = this.board;
        const candidates: Array<{ orientation: 'h' | 'v'; r: number; c: number }> = [];
        for (let r = 0; r <= rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (hEdges[r][c] === -1) candidates.push({ orientation: 'h', r, c });
          }
        }
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c <= cols; c++) {
            if (vEdges[r][c] === -1) candidates.push({ orientation: 'v', r, c });
          }
        }
        if (candidates.length === 0) return;
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        this.processAction(seat, pick);
        break;
      }
      case 'backgammon': {
        if (!this.board.rolled) {
          this.processAction(seat, { type: 'roll' });
        } else {
          const legal = this.getBackgammonLegalMoves(seat);
          if (legal.length > 0) {
            const m = legal[0];
            this.processAction(seat, { from: m.from, to: m.to, die: m.die });
          }
        }
        break;
      }
      case 'chinese_checkers': {
        const mine = Object.entries(this.board.cells)
          .filter(([, v]) => v === seat)
          .map(([k]) => k);
        let best: { from: string; to: string; gain: number } | null = null;
        for (const from of mine) {
          const [, fr] = from.split(',').map(Number);
          for (const to of this.getChineseCheckersReachable(from)) {
            const [, tr] = to.split(',').map(Number);
            const gain = seat === 0 ? tr - fr : fr - tr;
            if (!best || gain > best.gain) best = { from, to, gain };
          }
        }
        if (best) this.processAction(seat, { from: best.from, to: best.to });
        break;
      }
      case 'carrom_2d': {
        const ownType = seat === 0 ? 'white' : 'black';
        const target = this.board.coins.find((c) => c.type === ownType && !c.pocketed)
          || this.board.coins.find((c) => c.type === 'queen' && !c.pocketed);
        const baselineY = seat === 0 ? this.board.size - 90 : 90;
        const sx = this.board.size / 2 + (Math.random() * 120 - 60);
        const angle = target
          ? Math.atan2(target.y - baselineY, target.x - sx)
          : (seat === 0 ? -Math.PI / 2 : Math.PI / 2);
        this.processAction(seat, { type: 'strike', strikerX: sx, angle, power: 18 });
        break;
      }
      case 'yacht_dice': {
        if (this.board.rollsLeft === 3) {
          this.processAction(seat, { type: 'roll' });
        } else {
          const card = this.board.scorecards[String(seat)];
          const open = YACHT_CATEGORIES.filter((c) => card[c] === null);
          if (open.length > 0) {
            open.sort(
              (a, b) =>
                this.scoreYachtCategory(b, this.board.dice) -
                this.scoreYachtCategory(a, this.board.dice)
            );
            this.processAction(seat, { type: 'score', category: open[0] });
          }
        }
        break;
      }
      case 'dominoes_block': {
        const hand = this.board.hands[String(seat)] || [];
        for (let i = 0; i < hand.length; i++) {
          const t = hand[i];
          if (this.board.chain.length === 0) {
            this.processAction(seat, { tileIndex: i, side: 'right' });
            return;
          }
          if (t.a === this.board.leftEnd || t.b === this.board.leftEnd) {
            this.processAction(seat, { tileIndex: i, side: 'left' });
            return;
          }
          if (t.a === this.board.rightEnd || t.b === this.board.rightEnd) {
            this.processAction(seat, { tileIndex: i, side: 'right' });
            return;
          }
        }
        this.processAction(seat, { type: 'pass' });
        break;
      }
      case 'farkle': {
        if (this.board.turnScore >= 350) {
          this.processAction(seat, { type: 'bank' });
        } else {
          this.processAction(seat, { type: 'roll' });
        }
        break;
      }
      case 'spectrum_guess': {
        if (this.board.phase === 'clue' && seat === this.board.clueGiverSeat) {
          this.processAction(seat, {
            clue: this.board.targetValue > 50 ? this.board.rightLabel : this.board.leftLabel,
          });
        } else if (this.board.phase === 'guess' && seat !== this.board.clueGiverSeat) {
          this.processAction(seat, {
            guess: Math.max(0, Math.min(100, this.board.targetValue + Math.floor(Math.random() * 24 - 12))),
          });
        }
        break;
      }
    }
  }

  private setScore(seat: number, value: number) {
    this.scores[String(seat)] = value;
    const p = this.getPlayerBySeat(seat);
    if (p) p.score = value;
  }

  private declareWinner(seat: number) {
    const p = this.getPlayerBySeat(seat);
    this.state.status = 'finished';
    this.state.winner = p ? p.nickname : `Seat ${seat + 1}`;
    this.addChat('System', `${this.state.winner} wins the match!`);
  }

  private finishByScore() {
    let bestSeat = -1;
    let bestScore = -Infinity;
    let tie = false;
    for (const [s, sc] of Object.entries(this.scores)) {
      if (sc > bestScore) {
        bestScore = sc;
        bestSeat = Number(s);
        tie = false;
      } else if (sc === bestScore) {
        tie = true;
      }
    }
    this.state.status = 'finished';
    if (tie || bestSeat === -1) {
      this.state.winner = 'Draw';
      this.addChat('System', 'Match ended in a draw!');
    } else {
      const p = this.getPlayerBySeat(bestSeat);
      this.state.winner = p ? p.nickname : `Seat ${bestSeat + 1}`;
      this.addChat('System', `${this.state.winner} wins with ${bestScore} points!`);
    }
  }

  private syncState() {
    this.state.boardJson = JSON.stringify(this.board);
    this.state.scoresJson = JSON.stringify(this.scores);
  }
}

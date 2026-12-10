import colyseus from 'colyseus';
import type { Client } from 'colyseus';
const { Room } = colyseus;
import {
  BattleshipState,
  RoomPlayerSchema,
  ChatMsgSchema,
} from '../schemas/ClubBoardState.js';

interface CreateOptions {
  roomCode?: string;
  gameId?: string;
  variant?: string;
}

interface JoinOptions {
  nickname?: string;
  color?: string;
}

interface MastermindGuess {
  seat: number;
  guess: string[];
  black: number;
  white: number;
}

const SEAT_COLORS = ['#38BDF8', '#F43F5E'];
const FLEET_LENGTHS = [5, 4, 3, 3, 2]; // 17 total ship cells
const TOTAL_SHIP_CELLS = 17;
const MASTERMIND_COLORS = ['R', 'G', 'B', 'Y', 'P', 'O'];

// Board cell codes for Battleship:
// 0 = water, 1 = ship (hidden from opponent), 2 = miss, 3 = hit
// Board cell codes for Minesweeper Versus:
// -1 = hidden safe, -2 = hidden mine, 0..8 = revealed adjacent mine count, 9 = exploded mine

function generateRandomFleet(): number[][] {
  const grid = Array.from({ length: 10 }, () => Array(10).fill(0));
  for (const len of FLEET_LENGTHS) {
    let placed = false;
    for (let attempt = 0; attempt < 200 && !placed; attempt++) {
      const horiz = Math.random() < 0.5;
      const r = Math.floor(Math.random() * (horiz ? 10 : 10 - len + 1));
      const c = Math.floor(Math.random() * (horiz ? 10 - len + 1 : 10));
      let clear = true;
      for (let i = 0; i < len; i++) {
        const rr = horiz ? r : r + i;
        const cc = horiz ? c + i : c;
        if (grid[rr][cc] !== 0) {
          clear = false;
          break;
        }
      }
      if (clear) {
        for (let i = 0; i < len; i++) {
          const rr = horiz ? r : r + i;
          const cc = horiz ? c + i : c;
          grid[rr][cc] = 1;
        }
        placed = true;
      }
    }
  }
  return grid;
}

function generateMinesweeperBoard(mineCount = 15): number[][] {
  const grid = Array.from({ length: 10 }, () => Array(10).fill(-1));
  let placed = 0;
  while (placed < mineCount) {
    const r = Math.floor(Math.random() * 10);
    const c = Math.floor(Math.random() * 10);
    if (grid[r][c] === -1) {
      grid[r][c] = -2;
      placed++;
    }
  }
  return grid;
}

function generateMastermindCode(): string[] {
  return Array.from(
    { length: 4 },
    () => MASTERMIND_COLORS[Math.floor(Math.random() * MASTERMIND_COLORS.length)],
  );
}

function scoreMastermind(secret: string[], guess: string[]): { black: number; white: number } {
  let black = 0;
  const sRem: string[] = [];
  const gRem: string[] = [];
  for (let i = 0; i < 4; i++) {
    if (secret[i] === guess[i]) {
      black++;
    } else {
      sRem.push(secret[i]);
      gRem.push(guess[i]);
    }
  }
  let white = 0;
  for (const g of gRem) {
    const idx = sRem.indexOf(g);
    if (idx !== -1) {
      white++;
      sRem.splice(idx, 1);
    }
  }
  return { black, white };
}

export class BattleshipRoom extends Room<BattleshipState> {
  private p1Board: number[][] = [];
  private p2Board: number[][] = [];
  private secretCode: string[] = [];
  private guessHistory: MastermindGuess[] = [];
  private salvoShotsRemaining = 1;
  private botTargetQueue: [number, number][] = [];
  private botTimer: ReturnType<typeof setTimeout> | null = null;

  onCreate(options: CreateOptions): void {
    this.setState(new BattleshipState());
    this.state.roomCode =
      options.roomCode ||
      Math.random().toString(36).substring(2, 8).toUpperCase();
    this.state.gameId = options.gameId || 'battleship';
    this.state.variant = options.variant || 'classic_10x10';
    this.maxClients = 2;

    this.initGame();

    this.onMessage('randomize_fleet', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || this.isMastermind() || this.isMinesweeper()) return;
      if (this.state.phase !== 'setup') return;
      if (player.seat === 0) this.p1Board = generateRandomFleet();
      else this.p2Board = generateRandomFleet();
      this.syncBoards();
    });

    this.onMessage('ready_setup', () => {
      if (this.state.phase === 'setup') {
        this.state.phase = 'battle';
        this.scheduleBotIfNeeded();
      }
    });

    this.onMessage('fire', (client, payload: { row?: number; col?: number }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      if (payload?.row === undefined || payload?.col === undefined) return;
      this.handleFire(player.seat, Number(payload.row), Number(payload.col));
    });

    this.onMessage('reveal', (client, payload: { row?: number; col?: number }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      if (payload?.row === undefined || payload?.col === undefined) return;
      this.handleMinesweeperReveal(player.seat, Number(payload.row), Number(payload.col));
    });

    this.onMessage('guess', (client, payload: { code?: string[]; guess?: string[] }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      const g = payload?.guess || payload?.code;
      if (!Array.isArray(g) || g.length !== 4) return;
      this.handleMastermindGuess(player.seat, g);
    });

    this.onMessage('chat', (client, payload: { text?: string }) => {
      const player = this.state.players.get(client.sessionId);
      const text = (payload?.text || '').trim().slice(0, 240);
      if (!text) return;
      this.pushChat(player?.nickname || 'Guest', text);
    });

    this.onMessage('add_bot', () => {
      this.spawnBot();
    });

    this.onMessage('rematch', () => {
      this.initGame();
      if (this.state.players.size >= 2) {
        this.state.status = 'playing';
        this.state.phase = 'battle';
      }
      this.pushChat('System', 'New battle initialized!');
      this.scheduleBotIfNeeded();
    });

    this.onMessage('switch_game', (client, payload: { gameId?: string; variant?: string; engine?: string }) => {
      const player = this.state.players.get(client.sessionId);
      this.broadcast('switch_game', {
        gameId: payload?.gameId,
        variant: payload?.variant,
        engine: payload?.engine,
        by: player?.nickname || 'Host',
      });
    });
  }

  onJoin(client: Client, options?: JoinOptions): void {
    const seat = this.findNextSeat();
    const player = new RoomPlayerSchema();
    player.sessionId = client.sessionId;
    player.nickname = (options?.nickname || `Commander ${seat + 1}`).slice(0, 24);
    player.color = options?.color || SEAT_COLORS[seat % SEAT_COLORS.length];
    player.seat = seat;
    player.ready = true;
    player.isBot = false;
    this.state.players.set(client.sessionId, player);

    this.pushChat('System', `${player.nickname} took command of seat ${seat + 1}.`);
    if (this.state.players.size >= 2 && this.state.status === 'waiting') {
      this.state.status = 'playing';
      this.state.phase = 'battle';
      this.scheduleBotIfNeeded();
    }
  }

  onLeave(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    if (player) {
      this.pushChat('System', `${player.nickname} disconnected.`);
      this.state.players.delete(client.sessionId);
    }
  }

  onDispose(): void {
    if (this.botTimer) clearTimeout(this.botTimer);
  }

  private isMinesweeper(): boolean {
    return this.state.variant === 'minesweeper_vs';
  }

  private isMastermind(): boolean {
    return this.state.variant === 'mastermind';
  }

  private isSalvo(): boolean {
    return this.state.variant === 'salvo_10x10';
  }

  private findNextSeat(): number {
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.seat));
    return used.has(0) ? 1 : 0;
  }

  private getPlayerName(seat: number): string {
    let name = `Commander ${seat + 1}`;
    this.state.players.forEach((p) => {
      if (p.seat === seat) name = p.nickname;
    });
    return name;
  }

  private initGame(): void {
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    this.botTargetQueue = [];
    this.guessHistory = [];
    this.state.p1Hits = 0;
    this.state.p2Hits = 0;
    this.state.turnSeat = 0;
    this.state.winner = '';
    this.salvoShotsRemaining = this.isSalvo() ? 3 : 1;

    if (this.isMinesweeper()) {
      this.p1Board = generateMinesweeperBoard(15);
      this.p2Board = generateMinesweeperBoard(15);
      this.secretCode = [];
    } else if (this.isMastermind()) {
      this.p1Board = [];
      this.p2Board = [];
      this.secretCode = generateMastermindCode();
    } else {
      this.p1Board = generateRandomFleet();
      this.p2Board = generateRandomFleet();
      this.secretCode = [];
    }

    this.state.phase = this.state.players.size >= 2 ? 'battle' : 'setup';
    this.state.status = this.state.players.size >= 2 ? 'playing' : 'waiting';
    this.syncBoards();
  }

  private syncBoards(): void {
    // Mask secretCode until gameover
    this.state.p1BoardJson = JSON.stringify(this.p1Board);
    this.state.p2BoardJson = JSON.stringify(this.p2Board);
    this.state.secretCodeJson =
      this.state.status === 'gameover'
        ? JSON.stringify(this.secretCode)
        : JSON.stringify(['?', '?', '?', '?']);
    this.state.guessHistoryJson = JSON.stringify(this.guessHistory);
  }

  // --- Battleship Classic & Salvo ---
  private handleFire(seat: number, r: number, c: number): void {
    if (this.state.status !== 'playing') return;
    if (this.isMinesweeper()) {
      this.handleMinesweeperReveal(seat, r, c);
      return;
    }
    if (seat !== this.state.turnSeat) return;
    if (r < 0 || r >= 10 || c < 0 || c >= 10) return;
    if (this.state.phase === 'setup') this.state.phase = 'battle';

    const targetBoard = seat === 0 ? this.p2Board : this.p1Board;
    const cell = targetBoard[r][c];
    if (cell === 2 || cell === 3) return; // Already fired here

    const isHit = cell === 1;
    targetBoard[r][c] = isHit ? 3 : 2;
    if (isHit) {
      if (seat === 0) this.state.p1Hits++;
      else this.state.p2Hits++;
      this.pushChat('System', `${this.getPlayerName(seat)} scored a HIT at (${r + 1}, ${c + 1})!`);
    } else {
      this.pushChat('System', `${this.getPlayerName(seat)} missed at (${r + 1}, ${c + 1}).`);
    }

    this.syncBoards();

    if (this.state.p1Hits >= TOTAL_SHIP_CELLS) {
      this.finishGame(0, 'Sunk the entire enemy fleet!');
      return;
    }
    if (this.state.p2Hits >= TOTAL_SHIP_CELLS) {
      this.finishGame(1, 'Sunk the entire enemy fleet!');
      return;
    }

    if (this.isSalvo()) {
      this.salvoShotsRemaining--;
      if (this.salvoShotsRemaining <= 0) {
        this.state.turnSeat = 1 - seat;
        this.salvoShotsRemaining = 3;
      }
    } else if (!isHit) {
      this.state.turnSeat = 1 - seat;
    }

    this.scheduleBotIfNeeded();
  }

  // --- Minesweeper Versus ---
  private handleMinesweeperReveal(seat: number, r: number, c: number): void {
    if (this.state.status !== 'playing' || seat !== this.state.turnSeat) return;
    if (r < 0 || r >= 10 || c < 0 || c >= 10) return;

    const board = seat === 0 ? this.p1Board : this.p2Board;
    const cell = board[r][c];
    if (cell >= 0) return; // Already revealed

    if (cell === -2) {
      board[r][c] = 9;
      this.syncBoards();
      this.finishGame(1 - seat, `${this.getPlayerName(seat)} triggered a mine!`);
      return;
    }

    const revealedNow = this.floodRevealMines(board, r, c);
    if (seat === 0) this.state.p1Hits += revealedNow;
    else this.state.p2Hits += revealedNow;
    this.syncBoards();

    if (this.state.p1Hits >= 45) {
      this.finishGame(0, 'Cleared 45 safe sectors first!');
      return;
    }
    if (this.state.p2Hits >= 45) {
      this.finishGame(1, 'Cleared 45 safe sectors first!');
      return;
    }

    this.state.turnSeat = 1 - seat;
    this.scheduleBotIfNeeded();
  }

  private floodRevealMines(board: number[][], startR: number, startC: number): number {
    let count = 0;
    const stack: [number, number][] = [[startR, startC]];
    while (stack.length > 0) {
      const [r, c] = stack.pop()!;
      if (r < 0 || r >= 10 || c < 0 || c >= 10) continue;
      if (board[r][c] !== -1) continue;

      let adjMines = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < 10 && nc >= 0 && nc < 10 && (board[nr][nc] === -2 || board[nr][nc] === 9)) {
            adjMines++;
          }
        }
      }
      board[r][c] = adjMines;
      count++;
      if (adjMines === 0) {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr !== 0 || dc !== 0) stack.push([r + dr, c + dc]);
          }
        }
      }
    }
    return count;
  }

  // --- Mastermind Codebreaker ---
  private handleMastermindGuess(seat: number, guess: string[]): void {
    if (this.state.status !== 'playing' || seat !== this.state.turnSeat) return;
    const clean = guess.map((c) => String(c).toUpperCase().slice(0, 1));
    const { black, white } = scoreMastermind(this.secretCode, clean);
    this.guessHistory.push({ seat, guess: clean, black, white });

    if (seat === 0) this.state.p1Hits = Math.max(this.state.p1Hits, black);
    else this.state.p2Hits = Math.max(this.state.p2Hits, black);

    this.pushChat(
      'System',
      `${this.getPlayerName(seat)} guessed [${clean.join(' ')}] → ${black} Black, ${white} White.`,
    );

    if (black === 4) {
      this.finishGame(seat, `Cracked the Mastermind code [${this.secretCode.join(' ')}]!`);
      return;
    }

    if (this.guessHistory.length >= 12) {
      this.state.status = 'gameover';
      this.state.phase = 'gameover';
      this.state.winner = 'Code Master';
      this.syncBoards();
      this.pushChat('System', `Out of guesses! Secret code was [${this.secretCode.join(' ')}].`);
      return;
    }

    this.syncBoards();
    this.state.turnSeat = 1 - seat;
    this.scheduleBotIfNeeded();
  }

  private finishGame(winnerSeat: number, reason: string): void {
    this.state.status = 'gameover';
    this.state.phase = 'gameover';
    const name = this.getPlayerName(winnerSeat);
    this.state.winner = name;
    this.state.players.forEach((p) => {
      if (p.seat === winnerSeat) p.score += 1;
    });
    this.syncBoards();
    this.pushChat('System', `${name} wins! ${reason}`);
  }

  // --- Smart AI Bot ---
  private executeBotTurn(seat: number): void {
    if (this.isMastermind()) {
      // Consistent candidate search
      let guess = generateMastermindCode();
      for (let attempt = 0; attempt < 250; attempt++) {
        const cand = generateMastermindCode();
        const fits = this.guessHistory.every((h) => {
          const sc = scoreMastermind(cand, h.guess);
          return sc.black === h.black && sc.white === h.white;
        });
        if (fits) {
          guess = cand;
          break;
        }
      }
      this.handleMastermindGuess(seat, guess);
      return;
    }

    if (this.isMinesweeper()) {
      const board = seat === 0 ? this.p1Board : this.p2Board;
      const safeChoices: [number, number][] = [];
      const fallback: [number, number][] = [];
      for (let r = 0; r < 10; r++) {
        for (let c = 0; c < 10; c++) {
          if (board[r][c] === -1) safeChoices.push([r, c]);
          else if (board[r][c] === -2) fallback.push([r, c]);
        }
      }
      const pool = safeChoices.length > 0 && Math.random() < 0.85 ? safeChoices : [...safeChoices, ...fallback];
      if (pool.length > 0) {
        const [r, c] = pool[Math.floor(Math.random() * pool.length)];
        this.handleMinesweeperReveal(seat, r, c);
      }
      return;
    }

    // Battleship hunt-and-target AI
    const targetBoard = seat === 0 ? this.p2Board : this.p1Board;
    while (this.botTargetQueue.length > 0) {
      const [tr, tc] = this.botTargetQueue.shift()!;
      if (tr >= 0 && tr < 10 && tc >= 0 && tc < 10 && targetBoard[tr][tc] < 2) {
        const wasShip = targetBoard[tr][tc] === 1;
        this.handleFire(seat, tr, tc);
        if (wasShip) {
          this.botTargetQueue.push([tr - 1, tc], [tr + 1, tc], [tr, tc - 1], [tr, tc + 1]);
        }
        return;
      }
    }

    const parity: [number, number][] = [];
    const anyOpen: [number, number][] = [];
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 10; c++) {
        if (targetBoard[r][c] < 2) {
          anyOpen.push([r, c]);
          if ((r + c) % 2 === 0) parity.push([r, c]);
        }
      }
    }
    const pool = parity.length > 0 ? parity : anyOpen;
    if (pool.length === 0) return;
    const [r, c] = pool[Math.floor(Math.random() * pool.length)];
    const wasShip = targetBoard[r][c] === 1;
    this.handleFire(seat, r, c);
    if (wasShip) {
      this.botTargetQueue.push([r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]);
    }
  }

  private scheduleBotIfNeeded(): void {
    if (this.state.status !== 'playing') return;
    let isBot = false;
    this.state.players.forEach((p) => {
      if (p.seat === this.state.turnSeat && p.isBot) isBot = true;
    });
    if (!isBot) return;

    if (this.botTimer) clearTimeout(this.botTimer);
    this.botTimer = setTimeout(() => {
      if (this.state.status !== 'playing') return;
      this.executeBotTurn(this.state.turnSeat);
    }, 650);
  }

  private spawnBot(): void {
    if (this.state.players.size >= 2) return;
    const seat = this.findNextSeat();
    const botId = `bot_${seat}_${Date.now().toString(36)}`;
    const bot = new RoomPlayerSchema();
    bot.sessionId = botId;
    bot.nickname = `Admiral Bot ${seat + 1}`;
    bot.color = SEAT_COLORS[seat % SEAT_COLORS.length];
    bot.seat = seat;
    bot.ready = true;
    bot.isBot = true;
    this.state.players.set(botId, bot);

    this.pushChat('System', `${bot.nickname} entered the tactical room.`);
    if (this.state.players.size >= 2 && this.state.status === 'waiting') {
      this.state.status = 'playing';
      this.state.phase = 'battle';
    }
    this.scheduleBotIfNeeded();
  }

  private pushChat(sender: string, text: string): void {
    const msg = new ChatMsgSchema();
    msg.id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    msg.sender = sender;
    msg.text = text;
    msg.timestamp = Date.now();
    this.state.chat.push(msg);
    if (this.state.chat.length > 60) this.state.chat.shift();
  }
}

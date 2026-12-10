import colyseus from 'colyseus';
import type { Client } from 'colyseus';
const { Room } = colyseus;
import {
  ChessRoomState,
  RoomPlayerSchema,
  ChatMsgSchema,
} from '../schemas/ClubBoardState.js';

interface CreateOptions {
  roomCode?: string;
  gameId?: string;
  variant?: string;
  nickname?: string;
  color?: string;
}

interface JoinOptions {
  nickname?: string;
  color?: string;
}

interface ChessMove {
  fromR: number;
  fromC: number;
  toR: number;
  toC: number;
  promotion?: string;
  isCastle?: 'K' | 'Q';
  isEnPassant?: boolean;
}

type Cell = string | null; // e.g., 'wP', 'bK', 'rQ', 'gN', or 'X' for cut-out corner in 4P

const SEAT_COLORS_2P = ['w', 'b'] as const;
const SEAT_COLORS_3P = ['w', 'b', 'r'] as const;
const SEAT_COLORS_4P = ['w', 'r', 'b', 'g'] as const;

const PLAYER_HEX: Record<string, string> = {
  w: '#F8FAFC',
  b: '#334155',
  r: '#EF4444',
  g: '#22C55E',
};

const PIECE_VALUES: Record<string, number> = {
  P: 100,
  N: 320,
  B: 330,
  R: 500,
  Q: 900,
  K: 20000,
};

function generateChess960BackRank(): string[] {
  const rank: (string | null)[] = Array(8).fill(null);
  const darkSquares = [0, 2, 4, 6];
  const lightSquares = [1, 3, 5, 7];
  const b1 = darkSquares[Math.floor(Math.random() * 4)];
  const b2 = lightSquares[Math.floor(Math.random() * 4)];
  rank[b1] = 'B';
  rank[b2] = 'B';

  const empty = () =>
    rank.map((v, i) => (v === null ? i : -1)).filter((i) => i !== -1);

  const qIdx = empty()[Math.floor(Math.random() * empty().length)];
  rank[qIdx] = 'Q';

  for (let n = 0; n < 2; n++) {
    const e = empty();
    const nIdx = e[Math.floor(Math.random() * e.length)];
    rank[nIdx] = 'N';
  }

  const remaining = empty();
  rank[remaining[0]] = 'R';
  rank[remaining[1]] = 'K';
  rank[remaining[2]] = 'R';

  return rank as string[];
}

function createStandardBoard(variant: string): Cell[][] {
  const board: Cell[][] = Array.from({ length: 8 }, () => Array(8).fill(null));
  const backRank =
    variant === 'chess960'
      ? generateChess960BackRank()
      : ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];

  for (let c = 0; c < 8; c++) {
    board[0][c] = `b${backRank[c]}`;
    board[1][c] = 'bP';
  }

  if (variant === 'horde') {
    for (let r = 4; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        board[r][c] = 'wP';
      }
    }
    board[3][1] = 'wP';
    board[3][2] = 'wP';
    board[3][5] = 'wP';
    board[3][6] = 'wP';
  } else {
    for (let c = 0; c < 8; c++) {
      board[6][c] = 'wP';
      board[7][c] = `w${backRank[c]}`;
    }
  }
  return board;
}

function createFourPlayerBoard(): Cell[][] {
  const board: Cell[][] = Array.from({ length: 14 }, () =>
    Array(14).fill(null),
  );
  // Cut 3x3 corners
  for (let r = 0; r < 14; r++) {
    for (let c = 0; c < 14; c++) {
      if ((r < 3 || r > 10) && (c < 3 || c > 10)) {
        board[r][c] = 'X';
      }
    }
  }
  const back = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  // South = White (rows 13, 12, cols 3..10)
  for (let i = 0; i < 8; i++) {
    board[13][3 + i] = `w${back[i]}`;
    board[12][3 + i] = 'wP';
  }
  // North = Black (rows 0, 1, cols 3..10)
  for (let i = 0; i < 8; i++) {
    board[0][3 + i] = `b${back[7 - i]}`;
    board[1][3 + i] = 'bP';
  }
  // West = Red (cols 0, 1, rows 3..10)
  for (let i = 0; i < 8; i++) {
    board[3 + i][0] = `r${back[i]}`;
    board[3 + i][1] = 'rP';
  }
  // East = Green (cols 13, 12, rows 3..10)
  for (let i = 0; i < 8; i++) {
    board[3 + i][13] = `g${back[7 - i]}`;
    board[3 + i][12] = 'gP';
  }
  return board;
}

function createThreePlayerBoard(): Cell[][] {
  const board: Cell[][] = Array.from({ length: 12 }, () =>
    Array(12).fill(null),
  );
  const back = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  // South = White
  for (let i = 0; i < 8; i++) {
    board[11][2 + i] = `w${back[i]}`;
    board[10][2 + i] = 'wP';
  }
  // North-West = Black
  for (let i = 0; i < 6; i++) {
    board[0][i] = `b${back[i]}`;
    board[1][i] = 'bP';
  }
  // North-East = Red
  for (let i = 0; i < 6; i++) {
    board[0][6 + i] = `r${back[i + 2]}`;
    board[1][6 + i] = 'rP';
  }
  return board;
}

export class ChessRoom extends Room<ChessRoomState> {
  private board: Cell[][] = [];
  private enPassantTarget: [number, number] | null = null;
  private castlingRights = { wK: true, wQ: true, bK: true, bQ: true };
  private checksDelivered: Record<string, number> = { w: 0, b: 0 };
  private eliminatedColors = new Set<string>();
  private incrementSec = 0;
  private botTimer: ReturnType<typeof setTimeout> | null = null;
  private halfMoveClock = 0;

  onCreate(options: CreateOptions): void {
    this.setState(new ChessRoomState());
    this.state.roomCode =
      options.roomCode ||
      Math.random().toString(36).substring(2, 8).toUpperCase();
    this.state.gameId = options.gameId || 'classic-chess';
    this.state.variant = options.variant || 'standard';

    this.maxClients = this.getTargetPlayerCount();
    this.initGame();

    this.setSimulationInterval(() => {
      this.tickClocks();
    }, 1000);

    this.onMessage('move', (client, payload: {
      from?: [number, number] | string;
      to?: [number, number] | string;
      fromR?: number;
      fromC?: number;
      toR?: number;
      toC?: number;
      promotion?: string;
    }) => {
      this.handleMoveMessage(client, payload);
    });

    this.onMessage('resign', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || this.state.status !== 'playing') return;
      const color = this.seatToColor(player.seat);
      if (this.isMultiPlayerChess()) {
        this.eliminatedColors.add(color);
        this.addSystemChat(`${player.nickname} resigned.`);
        this.checkMultiPlayerWinner();
        if (this.state.status === 'playing' && this.state.turn === color) {
          this.advanceTurn();
        }
      } else {
        const opp = color === 'w' ? 'b' : 'w';
        this.finishGame(opp, `${player.nickname} resigned.`);
      }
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
      if (this.state.players.size >= this.getTargetPlayerCount()) {
        this.state.status = 'playing';
      }
      this.pushChat('System', 'Rematch started!');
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
    const colorCode = this.seatToColor(seat);
    const player = new RoomPlayerSchema();
    player.sessionId = client.sessionId;
    player.nickname = (options?.nickname || `Player ${seat + 1}`).slice(0, 24);
    player.color = options?.color || PLAYER_HEX[colorCode] || '#38BDF8';
    player.seat = seat;
    player.ready = true;
    player.isBot = false;
    this.state.players.set(client.sessionId, player);

    this.pushChat('System', `${player.nickname} joined as ${this.colorLabel(colorCode)}.`);
    if (this.state.players.size >= this.getTargetPlayerCount() && this.state.status === 'waiting') {
      this.state.status = 'playing';
      this.scheduleBotIfNeeded();
    }
  }

  onLeave(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    if (player) {
      this.pushChat('System', `${player.nickname} left the board.`);
      this.state.players.delete(client.sessionId);
    }
  }

  onDispose(): void {
    if (this.botTimer) clearTimeout(this.botTimer);
  }

  private getTargetPlayerCount(): number {
    if (this.state.variant === 'four_player_cross') return 4;
    if (this.state.variant === 'three_player_hex') return 3;
    return 2;
  }

  private isMultiPlayerChess(): boolean {
    return this.getTargetPlayerCount() > 2;
  }

  private seatToColor(seat: number): string {
    if (this.state.variant === 'four_player_cross') {
      return SEAT_COLORS_4P[seat % 4];
    }
    if (this.state.variant === 'three_player_hex') {
      return SEAT_COLORS_3P[seat % 3];
    }
    return SEAT_COLORS_2P[seat % 2];
  }

  private colorLabel(code: string): string {
    if (code === 'w') return 'White';
    if (code === 'b') return 'Black';
    if (code === 'r') return 'Red';
    if (code === 'g') return 'Green';
    return code;
  }

  private findNextSeat(): number {
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.seat));
    const maxP = this.getTargetPlayerCount();
    for (let i = 0; i < maxP; i++) {
      if (!used.has(i)) return i;
    }
    return this.state.players.size;
  }

  private initGame(): void {
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    const v = this.state.variant;
    if (v === 'four_player_cross') {
      this.board = createFourPlayerBoard();
    } else if (v === 'three_player_hex') {
      this.board = createThreePlayerBoard();
    } else {
      this.board = createStandardBoard(v);
    }

    let baseSec = 600;
    this.incrementSec = 0;
    if (v === 'bullet_1_0') {
      baseSec = 60;
      this.incrementSec = 0;
    } else if (v === 'blitz_3_2') {
      baseSec = 180;
      this.incrementSec = 2;
    } else if (v === 'rapid_10_0') {
      baseSec = 600;
      this.incrementSec = 0;
    }

    this.state.whiteTimeSec = baseSec;
    this.state.blackTimeSec = baseSec;
    this.state.turn = 'w';
    this.state.winner = '';
    this.state.lastMove = '';
    this.state.moveHistory.clear();
    this.enPassantTarget = null;
    this.castlingRights = {
      wK: v !== 'horde' && v !== 'chess960',
      wQ: v !== 'horde' && v !== 'chess960',
      bK: v !== 'chess960',
      bQ: v !== 'chess960',
    };
    this.checksDelivered = { w: 0, b: 0 };
    this.eliminatedColors.clear();
    this.halfMoveClock = 0;
    this.state.status =
      this.state.players.size >= this.getTargetPlayerCount()
        ? 'playing'
        : 'waiting';
    this.syncBoard();
  }

  private syncBoard(): void {
    this.state.boardJson = JSON.stringify(this.board);
  }

  private tickClocks(): void {
    if (this.state.status !== 'playing' || this.isMultiPlayerChess()) return;
    if (this.state.turn === 'w') {
      this.state.whiteTimeSec = Math.max(0, this.state.whiteTimeSec - 1);
      if (this.state.whiteTimeSec <= 0) {
        this.finishGame('b', 'White flagged on time!');
      }
    } else {
      this.state.blackTimeSec = Math.max(0, this.state.blackTimeSec - 1);
      if (this.state.blackTimeSec <= 0) {
        this.finishGame('w', 'Black flagged on time!');
      }
    }
  }

  private parseCoord(input: [number, number] | string | undefined): [number, number] | null {
    if (!input) return null;
    if (Array.isArray(input) && input.length === 2) {
      return [Number(input[0]), Number(input[1])];
    }
    if (typeof input === 'string' && input.length >= 2) {
      const col = input.charCodeAt(0) - 97;
      const rank = parseInt(input.slice(1), 10);
      const size = this.board.length;
      const row = size - rank;
      if (!Number.isNaN(row) && col >= 0 && col < size && row >= 0 && row < size) {
        return [row, col];
      }
    }
    return null;
  }

  private handleMoveMessage(
    client: Client,
    payload: {
      from?: [number, number] | string;
      to?: [number, number] | string;
      fromR?: number;
      fromC?: number;
      toR?: number;
      toC?: number;
      promotion?: string;
    },
  ): void {
    if (this.state.status !== 'playing') return;
    const player = this.state.players.get(client.sessionId);
    if (!player) return;

    const myColor = this.seatToColor(player.seat);
    if (myColor !== this.state.turn) return;

    const from =
      payload.fromR !== undefined && payload.fromC !== undefined
        ? ([payload.fromR, payload.fromC] as [number, number])
        : this.parseCoord(payload.from);
    const to =
      payload.toR !== undefined && payload.toC !== undefined
        ? ([payload.toR, payload.toC] as [number, number])
        : this.parseCoord(payload.to);

    if (!from || !to) return;

    const legal = this.getLegalMoves(this.board, myColor);
    const match = legal.find(
      (m) =>
        m.fromR === from[0] &&
        m.fromC === from[1] &&
        m.toR === to[0] &&
        m.toC === to[1],
    );
    if (!match) return;

    if (payload.promotion && ['Q', 'R', 'B', 'N'].includes(payload.promotion)) {
      match.promotion = payload.promotion;
    }

    this.applyMove(match, myColor);
  }

  private applyMove(move: ChessMove, color: string): void {
    const piece = this.board[move.fromR][move.fromC];
    if (!piece) return;
    const type = piece[1];
    const target = this.board[move.toR][move.toC];
    const isCapture = Boolean(target && target !== 'X') || Boolean(move.isEnPassant);

    // Execute move
    this.board[move.toR][move.toC] = piece;
    this.board[move.fromR][move.fromC] = null;

    if (move.isEnPassant) {
      const capRow = color === 'w' ? move.toR + 1 : move.toR - 1;
      this.board[capRow][move.toC] = null;
    }

    if (move.isCastle === 'K') {
      const row = color === 'w' ? 7 : 0;
      this.board[row][5] = this.board[row][7];
      this.board[row][7] = null;
    } else if (move.isCastle === 'Q') {
      const row = color === 'w' ? 7 : 0;
      this.board[row][3] = this.board[row][0];
      this.board[row][0] = null;
    }

    // Promotion
    if (type === 'P') {
      const promo = move.promotion || 'Q';
      if (!this.isMultiPlayerChess()) {
        if ((color === 'w' && move.toR === 0) || (color === 'b' && move.toR === 7)) {
          this.board[move.toR][move.toC] = `${color}${promo}`;
        }
      } else {
        const size = this.board.length;
        if (
          (color === 'w' && move.toR === 0) ||
          (color === 'b' && move.toR === size - 1) ||
          (color === 'r' && (move.toC === size - 1 || move.toR === size - 1)) ||
          (color === 'g' && move.toC === 0)
        ) {
          this.board[move.toR][move.toC] = `${color}Q`;
        }
      }
    }

    // Atomic explosion
    let explodedOpponentKing = false;
    if (this.state.variant === 'atomic' && isCapture) {
      this.board[move.toR][move.toC] = null;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = move.toR + dr;
          const nc = move.toC + dc;
          if (this.inBounds(this.board, nr, nc)) {
            const p = this.board[nr][nc];
            if (p && p !== 'X' && p[1] !== 'P') {
              if (p[1] === 'K' && p[0] !== color) {
                explodedOpponentKing = true;
              }
              this.board[nr][nc] = null;
            }
          }
        }
      }
    }

    // Update en passant & castling rights
    this.enPassantTarget = null;
    if (!this.isMultiPlayerChess() && type === 'P' && Math.abs(move.toR - move.fromR) === 2) {
      this.enPassantTarget = [(move.fromR + move.toR) / 2, move.fromC];
    }
    if (type === 'K') {
      if (color === 'w') {
        this.castlingRights.wK = false;
        this.castlingRights.wQ = false;
      } else if (color === 'b') {
        this.castlingRights.bK = false;
        this.castlingRights.bQ = false;
      }
    }
    if (move.fromR === 7 && move.fromC === 0) this.castlingRights.wQ = false;
    if (move.fromR === 7 && move.fromC === 7) this.castlingRights.wK = false;
    if (move.fromR === 0 && move.fromC === 0) this.castlingRights.bQ = false;
    if (move.fromR === 0 && move.fromC === 7) this.castlingRights.bK = false;

    // Increment clock
    if (!this.isMultiPlayerChess() && this.incrementSec > 0) {
      if (color === 'w') this.state.whiteTimeSec += this.incrementSec;
      else this.state.blackTimeSec += this.incrementSec;
    }

    this.halfMoveClock = type === 'P' || isCapture ? 0 : this.halfMoveClock + 1;

    const notation = this.formatMove(piece, move, isCapture);
    this.state.lastMove = notation;
    this.state.moveHistory.push(notation);
    this.syncBoard();

    // Multi-player king capture check
    if (this.isMultiPlayerChess()) {
      if (target && target !== 'X' && target[1] === 'K') {
        this.eliminatedColors.add(target[0]);
        this.pushChat('System', `${this.colorLabel(target[0])}'s King was captured!`);
        this.checkMultiPlayerWinner();
      }
      if (this.state.status === 'playing') {
        this.advanceTurn();
        this.scheduleBotIfNeeded();
      }
      return;
    }

    // 2P Special win conditions
    const opp = color === 'w' ? 'b' : 'w';

    if (explodedOpponentKing) {
      this.finishGame(color, `${this.colorLabel(color)} wins by atomic detonation!`);
      return;
    }

    if (
      this.state.variant === 'king_of_the_hill' &&
      type === 'K' &&
      (move.toR === 3 || move.toR === 4) &&
      (move.toC === 3 || move.toC === 4)
    ) {
      this.finishGame(color, `${this.colorLabel(color)} reached the hill!`);
      return;
    }

    if (this.state.variant === 'horde') {
      const whitePieces = this.countPieces(this.board, 'w');
      if (whitePieces === 0) {
        this.finishGame('b', 'Black eliminated the entire White horde!');
        return;
      }
    }

    if (this.state.variant === 'antichess') {
      if (this.countPieces(this.board, color) === 0) {
        this.finishGame(color, `${this.colorLabel(color)} lost all pieces and wins Antichess!`);
        return;
      }
    }

    if (this.state.variant === 'three_check' && this.isKingInCheck(this.board, opp)) {
      this.checksDelivered[color] = (this.checksDelivered[color] || 0) + 1;
      if (this.checksDelivered[color] >= 3) {
        this.finishGame(color, `${this.colorLabel(color)} delivered 3 checks!`);
        return;
      }
    }

    // Advance turn and check opponent legal moves
    this.state.turn = opp;
    const oppMoves = this.getLegalMoves(this.board, opp);

    if (oppMoves.length === 0) {
      if (this.state.variant === 'antichess') {
        this.finishGame(opp, `${this.colorLabel(opp)} has no legal moves and wins Antichess!`);
        return;
      }
      if (this.isKingInCheck(this.board, opp)) {
        this.finishGame(color, `Checkmate! ${this.colorLabel(color)} wins.`);
      } else {
        this.finishGame('draw', 'Stalemate! Match ended in a draw.');
      }
      return;
    }

    if (this.halfMoveClock >= 100) {
      this.finishGame('draw', 'Draw by 50-move rule.');
      return;
    }

    this.scheduleBotIfNeeded();
  }

  private checkMultiPlayerWinner(): void {
    const allColors =
      this.state.variant === 'four_player_cross'
        ? [...SEAT_COLORS_4P]
        : [...SEAT_COLORS_3P];
    const alive = allColors.filter((c) => !this.eliminatedColors.has(c));
    if (alive.length === 1) {
      this.finishGame(alive[0], `${this.colorLabel(alive[0])} is the last kingdom standing!`);
    }
  }

  private advanceTurn(): void {
    const order =
      this.state.variant === 'four_player_cross'
        ? SEAT_COLORS_4P
        : this.state.variant === 'three_player_hex'
          ? SEAT_COLORS_3P
          : SEAT_COLORS_2P;
    const idx = (order as readonly string[]).indexOf(this.state.turn);
    for (let step = 1; step <= order.length; step++) {
      const next = order[(idx + step) % order.length];
      if (!this.eliminatedColors.has(next)) {
        this.state.turn = next;
        return;
      }
    }
  }

  private finishGame(winnerCode: string, reason: string): void {
    this.state.status = 'gameover';
    this.state.winner = winnerCode;
    if (winnerCode !== 'draw') {
      this.state.players.forEach((p) => {
        if (this.seatToColor(p.seat) === winnerCode) {
          p.score += 1;
        }
      });
    }
    this.pushChat('System', reason);
  }

  private inBounds(board: Cell[][], r: number, c: number): boolean {
    return (
      r >= 0 &&
      r < board.length &&
      c >= 0 &&
      c < board[0].length &&
      board[r][c] !== 'X'
    );
  }

  private countPieces(board: Cell[][], color: string): number {
    let count = 0;
    for (let r = 0; r < board.length; r++) {
      for (let c = 0; c < board[r].length; c++) {
        const p = board[r][c];
        if (p && p !== 'X' && p[0] === color) count++;
      }
    }
    return count;
  }

  private getPseudoMoves(board: Cell[][], color: string): ChessMove[] {
    const moves: ChessMove[] = [];
    const size = board.length;

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const cell = board[r][c];
        if (!cell || cell === 'X' || cell[0] !== color) continue;
        const type = cell[1];

        if (type === 'P') {
          this.generatePawnMoves(board, r, c, color, moves);
        } else if (type === 'N') {
          const jumps = [
            [-2, -1], [-2, 1], [-1, -2], [-1, 2],
            [1, -2], [1, 2], [2, -1], [2, 1],
          ];
          for (const [dr, dc] of jumps) {
            const nr = r + dr;
            const nc = c + dc;
            if (!this.inBounds(board, nr, nc)) continue;
            const t = board[nr][nc];
            if (!t || t[0] !== color) {
              moves.push({ fromR: r, fromC: c, toR: nr, toC: nc });
            }
          }
        } else if (type === 'B' || type === 'R' || type === 'Q') {
          const dirs: [number, number][] = [];
          if (type === 'B' || type === 'Q') dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
          if (type === 'R' || type === 'Q') dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
          for (const [dr, dc] of dirs) {
            let nr = r + dr;
            let nc = c + dc;
            while (this.inBounds(board, nr, nc)) {
              const t = board[nr][nc];
              if (!t) {
                moves.push({ fromR: r, fromC: c, toR: nr, toC: nc });
              } else {
                if (t[0] !== color) {
                  moves.push({ fromR: r, fromC: c, toR: nr, toC: nc });
                }
                break;
              }
              nr += dr;
              nc += dc;
            }
          }
        } else if (type === 'K') {
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              if (dr === 0 && dc === 0) continue;
              const nr = r + dr;
              const nc = c + dc;
              if (!this.inBounds(board, nr, nc)) continue;
              const t = board[nr][nc];
              if (!t || t[0] !== color) {
                moves.push({ fromR: r, fromC: c, toR: nr, toC: nc });
              }
            }
          }
          // Castling for 2P standard variants
          if (!this.isMultiPlayerChess() && this.state.variant !== 'antichess') {
            const homeRow = color === 'w' ? 7 : 0;
            if (r === homeRow && c === 4 && !this.isKingInCheck(board, color)) {
              const canK = color === 'w' ? this.castlingRights.wK : this.castlingRights.bK;
              const canQ = color === 'w' ? this.castlingRights.wQ : this.castlingRights.bQ;
              if (
                canK &&
                board[homeRow][5] === null &&
                board[homeRow][6] === null &&
                board[homeRow][7] === `${color}R` &&
                !this.isSquareAttacked(board, homeRow, 5, color === 'w' ? 'b' : 'w') &&
                !this.isSquareAttacked(board, homeRow, 6, color === 'w' ? 'b' : 'w')
              ) {
                moves.push({ fromR: homeRow, fromC: 4, toR: homeRow, toC: 6, isCastle: 'K' });
              }
              if (
                canQ &&
                board[homeRow][3] === null &&
                board[homeRow][2] === null &&
                board[homeRow][1] === null &&
                board[homeRow][0] === `${color}R` &&
                !this.isSquareAttacked(board, homeRow, 3, color === 'w' ? 'b' : 'w') &&
                !this.isSquareAttacked(board, homeRow, 2, color === 'w' ? 'b' : 'w')
              ) {
                moves.push({ fromR: homeRow, fromC: 4, toR: homeRow, toC: 2, isCastle: 'Q' });
              }
            }
          }
        }
      }
    }
    return moves;
  }

  private generatePawnMoves(
    board: Cell[][],
    r: number,
    c: number,
    color: string,
    moves: ChessMove[],
  ): void {
    let dr = -1;
    let dc = 0;
    let startCond = false;

    if (color === 'w') {
      dr = -1;
      dc = 0;
      startCond = this.isMultiPlayerChess() ? r === board.length - 2 : r === 6;
    } else if (color === 'b') {
      dr = 1;
      dc = 0;
      startCond = r === 1;
    } else if (color === 'r') {
      if (this.state.variant === 'four_player_cross') {
        dr = 0;
        dc = 1;
        startCond = c === 1;
      } else {
        dr = 1;
        dc = 0;
        startCond = r === 1;
      }
    } else if (color === 'g') {
      dr = 0;
      dc = -1;
      startCond = c === board.length - 2;
    }

    const nr = r + dr;
    const nc = c + dc;
    if (this.inBounds(board, nr, nc) && board[nr][nc] === null) {
      moves.push({ fromR: r, fromC: c, toR: nr, toC: nc });
      if (startCond) {
        const nr2 = r + dr * 2;
        const nc2 = c + dc * 2;
        if (this.inBounds(board, nr2, nc2) && board[nr2][nc2] === null) {
          moves.push({ fromR: r, fromC: c, toR: nr2, toC: nc2 });
        }
      }
    }

    // Diagonal captures
    const capDirs: [number, number][] =
      dr !== 0
        ? [[dr, -1], [dr, 1]]
        : [[-1, dc], [1, dc]];
    for (const [cdr, cdc] of capDirs) {
      const cr = r + cdr;
      const cc = c + cdc;
      if (!this.inBounds(board, cr, cc)) continue;
      const t = board[cr][cc];
      if (t && t !== 'X' && t[0] !== color) {
        moves.push({ fromR: r, fromC: c, toR: cr, toC: cc });
      } else if (
        !this.isMultiPlayerChess() &&
        this.enPassantTarget &&
        this.enPassantTarget[0] === cr &&
        this.enPassantTarget[1] === cc
      ) {
        moves.push({ fromR: r, fromC: c, toR: cr, toC: cc, isEnPassant: true });
      }
    }
  }

  private cloneBoard(board: Cell[][]): Cell[][] {
    return board.map((row) => [...row]);
  }

  private simulateMove(board: Cell[][], move: ChessMove, color: string): Cell[][] {
    const next = this.cloneBoard(board);
    const piece = next[move.fromR][move.fromC];
    const target = next[move.toR][move.toC];
    const isCapture = Boolean(target && target !== 'X') || Boolean(move.isEnPassant);

    next[move.toR][move.toC] = piece;
    next[move.fromR][move.fromC] = null;

    if (move.isEnPassant) {
      const capRow = color === 'w' ? move.toR + 1 : move.toR - 1;
      next[capRow][move.toC] = null;
    }
    if (move.isCastle === 'K') {
      const row = color === 'w' ? 7 : 0;
      next[row][5] = next[row][7];
      next[row][7] = null;
    } else if (move.isCastle === 'Q') {
      const row = color === 'w' ? 7 : 0;
      next[row][3] = next[row][0];
      next[row][0] = null;
    }
    if (this.state.variant === 'atomic' && isCapture) {
      next[move.toR][move.toC] = null;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = move.toR + dr;
          const nc = move.toC + dc;
          if (this.inBounds(next, nr, nc)) {
            const p = next[nr][nc];
            if (p && p !== 'X' && p[1] !== 'P') {
              next[nr][nc] = null;
            }
          }
        }
      }
    }
    return next;
  }

  private findKing(board: Cell[][], color: string): [number, number] | null {
    for (let r = 0; r < board.length; r++) {
      for (let c = 0; c < board[r].length; c++) {
        if (board[r][c] === `${color}K`) return [r, c];
      }
    }
    return null;
  }

  private isSquareAttacked(
    board: Cell[][],
    targetR: number,
    targetC: number,
    byColor: string,
  ): boolean {
    const size = board.length;
    // Pawn attacks
    const pawnRow = byColor === 'w' ? targetR + 1 : targetR - 1;
    if (pawnRow >= 0 && pawnRow < size) {
      if (targetC - 1 >= 0 && board[pawnRow][targetC - 1] === `${byColor}P`) return true;
      if (targetC + 1 < size && board[pawnRow][targetC + 1] === `${byColor}P`) return true;
    }
    // Knight attacks
    const jumps = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of jumps) {
      const nr = targetR + dr;
      const nc = targetC + dc;
      if (this.inBounds(board, nr, nc) && board[nr][nc] === `${byColor}N`) return true;
    }
    // King attacks
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = targetR + dr;
        const nc = targetC + dc;
        if (this.inBounds(board, nr, nc) && board[nr][nc] === `${byColor}K`) return true;
      }
    }
    // Sliders
    const diag: [number, number][] = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    for (const [dr, dc] of diag) {
      let nr = targetR + dr;
      let nc = targetC + dc;
      while (this.inBounds(board, nr, nc)) {
        const p = board[nr][nc];
        if (p) {
          if (p === `${byColor}B` || p === `${byColor}Q`) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
    const ortho: [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of ortho) {
      let nr = targetR + dr;
      let nc = targetC + dc;
      while (this.inBounds(board, nr, nc)) {
        const p = board[nr][nc];
        if (p) {
          if (p === `${byColor}R` || p === `${byColor}Q`) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
    return false;
  }

  private isKingInCheck(board: Cell[][], color: string): boolean {
    const king = this.findKing(board, color);
    if (!king) return false;
    const opp = color === 'w' ? 'b' : 'w';
    return this.isSquareAttacked(board, king[0], king[1], opp);
  }

  private getLegalMoves(board: Cell[][], color: string): ChessMove[] {
    const pseudo = this.getPseudoMoves(board, color);
    if (this.isMultiPlayerChess()) {
      return pseudo;
    }

    if (this.state.variant === 'antichess') {
      const captures = pseudo.filter(
        (m) => board[m.toR][m.toC] !== null || m.isEnPassant,
      );
      return captures.length > 0 ? captures : pseudo;
    }

    const legal: ChessMove[] = [];
    for (const m of pseudo) {
      const next = this.simulateMove(board, m, color);
      if (this.state.variant === 'atomic') {
        // Cannot explode own king
        if (!this.findKing(next, color)) continue;
        // If opponent king was exploded, legal immediately
        const opp = color === 'w' ? 'b' : 'w';
        if (!this.findKing(next, opp)) {
          legal.push(m);
          continue;
        }
      }
      if (this.state.variant === 'horde' && color === 'w') {
        legal.push(m);
        continue;
      }
      if (!this.isKingInCheck(next, color)) {
        legal.push(m);
      }
    }
    return legal;
  }

  private evaluateBoard(board: Cell[][], perspective: string): number {
    let score = 0;
    const size = board.length;
    const center = (size - 1) / 2;

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const p = board[r][c];
        if (!p || p === 'X') continue;
        const val = PIECE_VALUES[p[1]] || 0;
        const distCenter = Math.abs(r - center) + Math.abs(c - center);
        const posBonus = Math.max(0, 20 - distCenter * 4);
        const total = val + posBonus;
        if (p[0] === perspective) score += total;
        else score -= total;
      }
    }
    return this.state.variant === 'antichess' ? -score : score;
  }

  private chooseBotMove(color: string): ChessMove | null {
    const legal = this.getLegalMoves(this.board, color);
    if (legal.length === 0) return null;

    if (this.isMultiPlayerChess()) {
      let best = legal[0];
      let bestScore = -Infinity;
      for (const m of legal) {
        const t = this.board[m.toR][m.toC];
        let s = Math.random() * 15;
        if (t && t !== 'X') s += PIECE_VALUES[t[1]] || 0;
        const centerDist = Math.abs(m.toR - this.board.length / 2) + Math.abs(m.toC - this.board.length / 2);
        s -= centerDist * 3;
        if (s > bestScore) {
          bestScore = s;
          best = m;
        }
      }
      return best;
    }

    const opp = color === 'w' ? 'b' : 'w';
    let bestMove = legal[0];
    let bestVal = -Infinity;

    // 2-ply minimax with alpha-beta pruning
    for (const m of legal) {
      const b1 = this.simulateMove(this.board, m, color);
      const oppMoves = this.getLegalMoves(b1, opp);
      let val: number;
      if (oppMoves.length === 0) {
        val = this.isKingInCheck(b1, opp) ? 99999 : 0;
      } else {
        let minOpp = Infinity;
        for (const om of oppMoves) {
          const b2 = this.simulateMove(b1, om, opp);
          const ev = this.evaluateBoard(b2, color);
          if (ev < minOpp) minOpp = ev;
          if (minOpp <= bestVal) break;
        }
        val = minOpp;
      }
      val += Math.random() * 8;
      if (val > bestVal) {
        bestVal = val;
        bestMove = m;
      }
    }
    return bestMove;
  }

  private scheduleBotIfNeeded(): void {
    if (this.state.status !== 'playing') return;
    let botTurn = false;
    this.state.players.forEach((p) => {
      if (p.isBot && this.seatToColor(p.seat) === this.state.turn) {
        botTurn = true;
      }
    });
    if (!botTurn) return;

    if (this.botTimer) clearTimeout(this.botTimer);
    this.botTimer = setTimeout(() => {
      if (this.state.status !== 'playing') return;
      const move = this.chooseBotMove(this.state.turn);
      if (move) {
        this.applyMove(move, this.state.turn);
      } else if (this.isMultiPlayerChess()) {
        this.advanceTurn();
        this.scheduleBotIfNeeded();
      }
    }, 650);
  }

  private spawnBot(): void {
    const maxP = this.getTargetPlayerCount();
    if (this.state.players.size >= maxP) return;
    const seat = this.findNextSeat();
    const colorCode = this.seatToColor(seat);
    const botId = `bot_${seat}_${Date.now().toString(36)}`;
    const bot = new RoomPlayerSchema();
    bot.sessionId = botId;
    bot.nickname = `Grandmaster Bot ${seat + 1}`;
    bot.color = PLAYER_HEX[colorCode] || '#94A3B8';
    bot.seat = seat;
    bot.ready = true;
    bot.isBot = true;
    this.state.players.set(botId, bot);
    this.pushChat('System', `${bot.nickname} took the ${this.colorLabel(colorCode)} seat.`);

    if (this.state.players.size >= maxP && this.state.status === 'waiting') {
      this.state.status = 'playing';
    }
    this.scheduleBotIfNeeded();
  }

  private formatMove(piece: string, move: ChessMove, isCapture: boolean): string {
    const files = 'abcdefghijklmn';
    const size = this.board.length;
    const fromSq = `${files[move.fromC] || '?'}${size - move.fromR}`;
    const toSq = `${files[move.toC] || '?'}${size - move.toR}`;
    const sym = piece[1] === 'P' ? '' : piece[1];
    return `${sym}${fromSq}${isCapture ? 'x' : '-'}${toSq}`;
  }

  private pushChat(sender: string, text: string): void {
    const msg = new ChatMsgSchema();
    msg.id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    msg.sender = sender;
    msg.text = text;
    msg.timestamp = Date.now();
    this.state.chat.push(msg);
    if (this.state.chat.length > 60) {
      this.state.chat.shift();
    }
  }

  private addSystemChat(text: string): void {
    this.pushChat('System', text);
  }
}

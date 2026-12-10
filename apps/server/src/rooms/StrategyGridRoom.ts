import colyseus from 'colyseus';
import type { Client } from 'colyseus';
const { Room } = colyseus;
import {
  StrategyGridState,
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

interface MovePayload {
  row?: number;
  col?: number;
  fromR?: number;
  fromC?: number;
  toR?: number;
  toC?: number;
}

const SEAT_COLORS = ['#38BDF8', '#F43F5E', '#10B981', '#F59E0B'];

// Nine Men's Morris valid coordinates on a 7x7 grid + adjacency list
const MORRIS_NODES: [number, number][] = [
  [0, 0], [0, 3], [0, 6],
  [1, 1], [1, 3], [1, 5],
  [2, 2], [2, 3], [2, 4],
  [3, 0], [3, 1], [3, 2], [3, 4], [3, 5], [3, 6],
  [4, 2], [4, 3], [4, 4],
  [5, 1], [5, 3], [5, 5],
  [6, 0], [6, 3], [6, 6],
];

const MORRIS_MILLS: [number, number][][] = [
  [[0, 0], [0, 3], [0, 6]],
  [[1, 1], [1, 3], [1, 5]],
  [[2, 2], [2, 3], [2, 4]],
  [[3, 0], [3, 1], [3, 2]],
  [[3, 4], [3, 5], [3, 6]],
  [[4, 2], [4, 3], [4, 4]],
  [[5, 1], [5, 3], [5, 5]],
  [[6, 0], [6, 3], [6, 6]],
  [[0, 0], [3, 0], [6, 0]],
  [[1, 1], [3, 1], [5, 1]],
  [[2, 2], [3, 2], [4, 2]],
  [[0, 3], [1, 3], [2, 3]],
  [[4, 3], [5, 3], [6, 3]],
  [[2, 4], [3, 4], [4, 4]],
  [[1, 5], [3, 5], [5, 5]],
  [[0, 6], [3, 6], [6, 6]],
];

const MORRIS_NODE_SET = new Set(MORRIS_NODES.map(([r, c]) => `${r},${c}`));

export class StrategyGridRoom extends Room<StrategyGridState> {
  // Cell values: 0 = empty, 1 = seat 0, 2 = seat 1, 3 = seat 0 king, 4 = seat 1 king, -1 = blocked/eaten
  private grid: number[][] = [];
  private scores: Record<number, number> = { 0: 0, 1: 0 };
  private consecutivePasses = 0;
  private activeSubBoard: [number, number] | null = null; // Ultimate TTT
  private subWinners: number[][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  private morrisPlaced: [number, number] = [0, 0];
  private morrisRemovePending = false;
  private botTimer: ReturnType<typeof setTimeout> | null = null;

  onCreate(options: CreateOptions): void {
    this.setState(new StrategyGridState());
    this.state.roomCode =
      options.roomCode ||
      Math.random().toString(36).substring(2, 8).toUpperCase();
    this.state.gameId = options.gameId || 'reversi-othello';
    this.state.variant = options.variant || 'reversi';
    this.maxClients = this.state.variant === 'dots_and_boxes' ? 4 : 2;

    this.initBoard();

    this.onMessage('move', (client, payload: MovePayload) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handleMove(player.seat, payload);
    });

    this.onMessage('pass', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || this.state.status !== 'playing') return;
      if (player.seat !== this.state.turnSeat) return;
      this.handlePass(player.seat);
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
      this.initBoard();
      if (this.state.players.size >= 2) {
        this.state.status = 'playing';
      }
      this.pushChat('System', 'Fresh board ready!');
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
    player.nickname = (options?.nickname || `Player ${seat + 1}`).slice(0, 24);
    player.color = options?.color || SEAT_COLORS[seat % SEAT_COLORS.length];
    player.seat = seat;
    player.ready = true;
    player.isBot = false;
    this.state.players.set(client.sessionId, player);

    this.pushChat('System', `${player.nickname} joined seat ${seat + 1}.`);
    if (this.state.players.size >= 2 && this.state.status === 'waiting') {
      this.state.status = 'playing';
      this.scheduleBotIfNeeded();
    }
  }

  onLeave(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    if (player) {
      this.pushChat('System', `${player.nickname} left.`);
      this.state.players.delete(client.sessionId);
    }
  }

  onDispose(): void {
    if (this.botTimer) clearTimeout(this.botTimer);
  }

  private findNextSeat(): number {
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.seat));
    for (let i = 0; i < this.maxClients; i++) {
      if (!used.has(i)) return i;
    }
    return this.state.players.size;
  }

  private getDimensions(variant: string): [number, number] {
    switch (variant) {
      case 'checkers_8x8':
      case 'reversi':
        return [8, 8];
      case 'draughts_10x10':
        return [10, 10];
      case 'connect_four':
        return [6, 7];
      case 'gomoku':
      case 'pente':
        return [15, 15];
      case 'tic_tac_toe':
        return [3, 3];
      case 'ultimate_ttt':
      case 'go_9x9':
        return [9, 9];
      case 'go_13x13':
        return [13, 13];
      case 'hex_11x11':
        return [11, 11];
      case 'nine_mens_morris':
        return [7, 7];
      case 'nim':
        return [4, 7];
      case 'chomp':
        return [5, 7];
      case 'dots_and_boxes':
        return [9, 9];
      case 'mini_shogi':
        return [5, 5];
      case 'xiangqi':
        return [10, 9];
      default:
        return [8, 8];
    }
  }

  private initBoard(): void {
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    const v = this.state.variant;
    const [rows, cols] = this.getDimensions(v);
    this.state.rows = rows;
    this.state.cols = cols;
    this.grid = Array.from({ length: rows }, () => Array(cols).fill(0));
    this.scores = { 0: 0, 1: 0 };
    this.consecutivePasses = 0;
    this.activeSubBoard = null;
    this.subWinners = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    this.morrisPlaced = [0, 0];
    this.morrisRemovePending = false;
    this.state.turnSeat = 0;
    this.state.winner = '';
    this.state.lastCell = '';
    this.state.status = this.state.players.size >= 2 ? 'playing' : 'waiting';

    if (v === 'reversi') {
      this.grid[3][3] = 2;
      this.grid[3][4] = 1;
      this.grid[4][3] = 1;
      this.grid[4][4] = 2;
      this.scores = { 0: 2, 1: 2 };
    } else if (v === 'checkers_8x8' || v === 'draughts_10x10') {
      const pieceRows = v === 'draughts_10x10' ? 4 : 3;
      for (let r = 0; r < pieceRows; r++) {
        for (let c = 0; c < cols; c++) {
          if ((r + c) % 2 === 1) this.grid[r][c] = 2;
        }
      }
      for (let r = rows - pieceRows; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if ((r + c) % 2 === 1) this.grid[r][c] = 1;
        }
      }
      this.scores = {
        0: (pieceRows * cols) / 2,
        1: (pieceRows * cols) / 2,
      };
    } else if (v === 'nim') {
      const heapSizes = [1, 3, 5, 7];
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 7; c++) {
          this.grid[r][c] = c < heapSizes[r] ? 1 : -1;
        }
      }
    } else if (v === 'chomp') {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          this.grid[r][c] = 1;
        }
      }
    } else if (v === 'nine_mens_morris') {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          this.grid[r][c] = MORRIS_NODE_SET.has(`${r},${c}`) ? 0 : -1;
        }
      }
    }

    this.syncState();
  }

  private syncState(): void {
    this.state.gridJson = JSON.stringify(this.grid);
    this.state.scoresJson = JSON.stringify(this.scores);
  }

  private handlePass(seat: number): void {
    const v = this.state.variant;
    if (v === 'go_9x9' || v === 'go_13x13') {
      this.consecutivePasses++;
      this.pushChat('System', `Player ${seat + 1} passed.`);
      if (this.consecutivePasses >= 2) {
        const area = this.scoreGoBoard();
        this.scores = { 0: area[0], 1: area[1] };
        this.syncState();
        if (area[0] > area[1]) this.finishGame(0, `Go finished (${area[0]} vs ${area[1]}).`);
        else if (area[1] > area[0]) this.finishGame(1, `Go finished (${area[1]} vs ${area[0]}).`);
        else this.finishGame(-1, `Go ended in a tie (${area[0]} each).`);
        return;
      }
      this.state.turnSeat = 1 - seat;
      this.scheduleBotIfNeeded();
    }
  }

  private handleMove(seat: number, payload: MovePayload): void {
    if (this.state.status !== 'playing') return;
    if (seat !== this.state.turnSeat) return;

    const v = this.state.variant;
    const pVal = seat + 1;

    if (v === 'checkers_8x8' || v === 'draughts_10x10') {
      this.handleCheckersMove(seat, payload);
      return;
    }
    if (v === 'reversi') {
      if (payload.row === undefined || payload.col === undefined) return;
      this.handleReversiMove(seat, payload.row, payload.col);
      return;
    }
    if (v === 'connect_four') {
      const col = payload.col ?? payload.toC;
      if (col === undefined) return;
      this.handleConnectFourMove(seat, col);
      return;
    }
    if (v === 'nim') {
      if (payload.row === undefined || payload.col === undefined) return;
      this.handleNimMove(seat, payload.row, payload.col);
      return;
    }
    if (v === 'chomp') {
      if (payload.row === undefined || payload.col === undefined) return;
      this.handleChompMove(seat, payload.row, payload.col);
      return;
    }
    if (v === 'nine_mens_morris') {
      this.handleMorrisMove(seat, payload);
      return;
    }
    if (v === 'ultimate_ttt') {
      if (payload.row === undefined || payload.col === undefined) return;
      this.handleUltimateTTT(seat, payload.row, payload.col);
      return;
    }
    if (v === 'go_9x9' || v === 'go_13x13') {
      if (payload.row === undefined || payload.col === undefined) return;
      this.handleGoMove(seat, payload.row, payload.col);
      return;
    }
    if (v === 'hex_11x11') {
      if (payload.row === undefined || payload.col === undefined) return;
      this.handleHexMove(seat, payload.row, payload.col);
      return;
    }

    // Placement line-win games: tic_tac_toe, gomoku, pente, dots_and_boxes, etc.
    const r = payload.row ?? payload.toR;
    const c = payload.col ?? payload.toC;
    if (r === undefined || c === undefined) return;
    if (!this.inBounds(r, c) || this.grid[r][c] !== 0) return;

    this.grid[r][c] = pVal;
    this.state.lastCell = `${r},${c}`;

    // Pente pair captures
    if (v === 'pente') {
      const opp = 3 - pVal;
      const dirs = [
        [-1, 0], [1, 0], [0, -1], [0, 1],
        [-1, -1], [-1, 1], [1, -1], [1, 1],
      ];
      for (const [dr, dc] of dirs) {
        const r1 = r + dr;
        const c1 = c + dc;
        const r2 = r + dr * 2;
        const c2 = c + dc * 2;
        const r3 = r + dr * 3;
        const c3 = c + dc * 3;
        if (
          this.inBounds(r3, c3) &&
          this.grid[r1][c1] === opp &&
          this.grid[r2][c2] === opp &&
          this.grid[r3][c3] === pVal
        ) {
          this.grid[r1][c1] = 0;
          this.grid[r2][c2] = 0;
          this.scores[seat] = (this.scores[seat] || 0) + 1;
        }
      }
      if ((this.scores[seat] || 0) >= 5) {
        this.syncState();
        this.finishGame(seat, '5 pairs captured in Pente!');
        return;
      }
    }

    const needed = v === 'tic_tac_toe' ? 3 : 5;
    this.syncState();

    if (this.hasLineWin(r, c, pVal, needed)) {
      this.finishGame(seat, `Connected ${needed} in a row!`);
      return;
    }
    if (this.isBoardFull()) {
      this.finishGame(-1, 'Board is full — Draw!');
      return;
    }

    this.state.turnSeat = 1 - seat;
    this.scheduleBotIfNeeded();
  }

  // --- Checkers / Draughts ---
  private getCheckersMoves(seat: number): Array<{
    fromR: number;
    fromC: number;
    toR: number;
    toC: number;
    capture?: [number, number];
  }> {
    const own = seat === 0 ? [1, 3] : [2, 4];
    const opp = seat === 0 ? [2, 4] : [1, 3];
    const forward = seat === 0 ? -1 : 1;
    const captures: Array<{
      fromR: number;
      fromC: number;
      toR: number;
      toC: number;
      capture: [number, number];
    }> = [];
    const normals: Array<{
      fromR: number;
      fromC: number;
      toR: number;
      toC: number;
    }> = [];

    for (let r = 0; r < this.state.rows; r++) {
      for (let c = 0; c < this.state.cols; c++) {
        const val = this.grid[r][c];
        if (!own.includes(val)) continue;
        const isKing = val >= 3;
        const rowDirs = isKing ? [-1, 1] : [forward];
        for (const dr of rowDirs) {
          for (const dc of [-1, 1]) {
            const nr = r + dr;
            const nc = c + dc;
            if (!this.inBounds(nr, nc)) continue;
            if (this.grid[nr][nc] === 0) {
              normals.push({ fromR: r, fromC: c, toR: nr, toC: nc });
            } else if (opp.includes(this.grid[nr][nc])) {
              const jr = r + dr * 2;
              const jc = c + dc * 2;
              if (this.inBounds(jr, jc) && this.grid[jr][jc] === 0) {
                captures.push({
                  fromR: r,
                  fromC: c,
                  toR: jr,
                  toC: jc,
                  capture: [nr, nc],
                });
              }
            }
          }
        }
      }
    }
    return captures.length > 0 ? captures : normals;
  }

  private handleCheckersMove(seat: number, payload: MovePayload): void {
    const { fromR, fromC, toR, toC } = payload;
    if (
      fromR === undefined ||
      fromC === undefined ||
      toR === undefined ||
      toC === undefined
    ) {
      return;
    }
    const legal = this.getCheckersMoves(seat);
    const mv = legal.find(
      (m) =>
        m.fromR === fromR &&
        m.fromC === fromC &&
        m.toR === toR &&
        m.toC === toC,
    );
    if (!mv) return;

    let piece = this.grid[mv.fromR][mv.fromC];
    this.grid[mv.fromR][mv.fromC] = 0;
    if (mv.capture) {
      this.grid[mv.capture[0]][mv.capture[1]] = 0;
    }
    // Promotion
    if (seat === 0 && mv.toR === 0 && piece === 1) piece = 3;
    if (seat === 1 && mv.toR === this.state.rows - 1 && piece === 2) piece = 4;
    this.grid[mv.toR][mv.toC] = piece;
    this.state.lastCell = `${mv.toR},${mv.toC}`;

    // Recount pieces
    let c0 = 0;
    let c1 = 0;
    for (let r = 0; r < this.state.rows; r++) {
      for (let c = 0; c < this.state.cols; c++) {
        if (this.grid[r][c] === 1 || this.grid[r][c] === 3) c0++;
        if (this.grid[r][c] === 2 || this.grid[r][c] === 4) c1++;
      }
    }
    this.scores = { 0: c0, 1: c1 };
    this.syncState();

    if (c0 === 0) {
      this.finishGame(1, 'All opponent pieces captured!');
      return;
    }
    if (c1 === 0) {
      this.finishGame(0, 'All opponent pieces captured!');
      return;
    }

    const nextSeat = 1 - seat;
    if (this.getCheckersMoves(nextSeat).length === 0) {
      this.finishGame(seat, 'Opponent has no legal moves!');
      return;
    }
    this.state.turnSeat = nextSeat;
    this.scheduleBotIfNeeded();
  }

  // --- Reversi / Othello ---
  private getReversiFlips(r: number, c: number, pVal: number): [number, number][] {
    if (!this.inBounds(r, c) || this.grid[r][c] !== 0) return [];
    const opp = 3 - pVal;
    const flips: [number, number][] = [];
    const dirs = [
      [-1, -1], [-1, 0], [-1, 1],
      [0, -1], [0, 1],
      [1, -1], [1, 0], [1, 1],
    ];
    for (const [dr, dc] of dirs) {
      const line: [number, number][] = [];
      let nr = r + dr;
      let nc = c + dc;
      while (this.inBounds(nr, nc) && this.grid[nr][nc] === opp) {
        line.push([nr, nc]);
        nr += dr;
        nc += dc;
      }
      if (line.length > 0 && this.inBounds(nr, nc) && this.grid[nr][nc] === pVal) {
        flips.push(...line);
      }
    }
    return flips;
  }

  private getReversiMoves(seat: number): Array<{ r: number; c: number; flips: number }> {
    const pVal = seat + 1;
    const moves: Array<{ r: number; c: number; flips: number }> = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const f = this.getReversiFlips(r, c, pVal);
        if (f.length > 0) moves.push({ r, c, flips: f.length });
      }
    }
    return moves;
  }

  private handleReversiMove(seat: number, r: number, c: number): void {
    const pVal = seat + 1;
    const flips = this.getReversiFlips(r, c, pVal);
    if (flips.length === 0) return;

    this.grid[r][c] = pVal;
    for (const [fr, fc] of flips) {
      this.grid[fr][fc] = pVal;
    }
    this.state.lastCell = `${r},${c}`;

    let s0 = 0;
    let s1 = 0;
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) {
        if (this.grid[i][j] === 1) s0++;
        if (this.grid[i][j] === 2) s1++;
      }
    }
    this.scores = { 0: s0, 1: s1 };
    this.syncState();

    const oppSeat = 1 - seat;
    const oppMoves = this.getReversiMoves(oppSeat);
    if (oppMoves.length > 0) {
      this.state.turnSeat = oppSeat;
    } else if (this.getReversiMoves(seat).length > 0) {
      this.pushChat('System', `Player ${oppSeat + 1} has no valid Reversi move — turn passes!`);
    } else {
      if (s0 > s1) this.finishGame(0, `Reversi ended ${s0}-${s1}!`);
      else if (s1 > s0) this.finishGame(1, `Reversi ended ${s1}-${s0}!`);
      else this.finishGame(-1, `Reversi ended in a ${s0}-${s1} draw!`);
      return;
    }
    this.scheduleBotIfNeeded();
  }

  // --- Connect Four ---
  private handleConnectFourMove(seat: number, col: number): void {
    if (col < 0 || col >= this.state.cols) return;
    let dropRow = -1;
    for (let r = this.state.rows - 1; r >= 0; r--) {
      if (this.grid[r][col] === 0) {
        dropRow = r;
        break;
      }
    }
    if (dropRow === -1) return;

    const pVal = seat + 1;
    this.grid[dropRow][col] = pVal;
    this.state.lastCell = `${dropRow},${col}`;
    this.syncState();

    if (this.hasLineWin(dropRow, col, pVal, 4)) {
      this.finishGame(seat, 'Connect Four!');
      return;
    }
    if (this.isBoardFull()) {
      this.finishGame(-1, 'Connect Four ended in a draw!');
      return;
    }
    this.state.turnSeat = 1 - seat;
    this.scheduleBotIfNeeded();
  }

  // --- Ultimate Tic-Tac-Toe ---
  private handleUltimateTTT(seat: number, r: number, c: number): void {
    if (!this.inBounds(r, c) || this.grid[r][c] !== 0) return;
    const br = Math.floor(r / 3);
    const bc = Math.floor(c / 3);
    if (this.subWinners[br][bc] !== 0) return;
    if (
      this.activeSubBoard &&
      (this.activeSubBoard[0] !== br || this.activeSubBoard[1] !== bc)
    ) {
      return;
    }

    const pVal = seat + 1;
    this.grid[r][c] = pVal;
    this.state.lastCell = `${r},${c}`;

    // Check sub-board win
    if (this.check3x3Win(br * 3, bc * 3, pVal)) {
      this.subWinners[br][bc] = pVal;
      this.scores[seat] = (this.scores[seat] || 0) + 1;
    }

    // Check macro win
    if (this.checkMatrix3x3Win(this.subWinners, pVal)) {
      this.syncState();
      this.finishGame(seat, 'Won 3 local boards in a row!');
      return;
    }

    const nextBr = r % 3;
    const nextBc = c % 3;
    const nextFull = this.isSubBoardFull(nextBr, nextBc);
    this.activeSubBoard =
      this.subWinners[nextBr][nextBc] === 0 && !nextFull
        ? [nextBr, nextBc]
        : null;

    this.syncState();
    if (this.isBoardFull()) {
      this.finishGame(-1, 'Ultimate Tic-Tac-Toe ended in a draw!');
      return;
    }
    this.state.turnSeat = 1 - seat;
    this.scheduleBotIfNeeded();
  }

  private check3x3Win(r0: number, c0: number, pVal: number): boolean {
    for (let i = 0; i < 3; i++) {
      if (
        this.grid[r0 + i][c0] === pVal &&
        this.grid[r0 + i][c0 + 1] === pVal &&
        this.grid[r0 + i][c0 + 2] === pVal
      )
        return true;
      if (
        this.grid[r0][c0 + i] === pVal &&
        this.grid[r0 + 1][c0 + i] === pVal &&
        this.grid[r0 + 2][c0 + i] === pVal
      )
        return true;
    }
    if (
      this.grid[r0][c0] === pVal &&
      this.grid[r0 + 1][c0 + 1] === pVal &&
      this.grid[r0 + 2][c0 + 2] === pVal
    )
      return true;
    if (
      this.grid[r0][c0 + 2] === pVal &&
      this.grid[r0 + 1][c0 + 1] === pVal &&
      this.grid[r0 + 2][c0] === pVal
    )
      return true;
    return false;
  }

  private checkMatrix3x3Win(mat: number[][], pVal: number): boolean {
    for (let i = 0; i < 3; i++) {
      if (mat[i][0] === pVal && mat[i][1] === pVal && mat[i][2] === pVal) return true;
      if (mat[0][i] === pVal && mat[1][i] === pVal && mat[2][i] === pVal) return true;
    }
    if (mat[0][0] === pVal && mat[1][1] === pVal && mat[2][2] === pVal) return true;
    if (mat[0][2] === pVal && mat[1][1] === pVal && mat[2][0] === pVal) return true;
    return false;
  }

  private isSubBoardFull(br: number, bc: number): boolean {
    for (let r = br * 3; r < br * 3 + 3; r++) {
      for (let c = bc * 3; c < bc * 3 + 3; c++) {
        if (this.grid[r][c] === 0) return false;
      }
    }
    return true;
  }

  // --- Go 9x9 / 13x13 ---
  private getGoGroup(r: number, c: number): { stones: [number, number][]; liberties: number } {
    const color = this.grid[r][c];
    const visited = new Set<string>();
    const libSet = new Set<string>();
    const stones: [number, number][] = [];
    const stack: [number, number][] = [[r, c]];
    visited.add(`${r},${c}`);

    while (stack.length > 0) {
      const [cr, cc] = stack.pop()!;
      stones.push([cr, cc]);
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nr = cr + dr;
        const nc = cc + dc;
        if (!this.inBounds(nr, nc)) continue;
        if (this.grid[nr][nc] === 0) {
          libSet.add(`${nr},${nc}`);
        } else if (this.grid[nr][nc] === color && !visited.has(`${nr},${nc}`)) {
          visited.add(`${nr},${nc}`);
          stack.push([nr, nc]);
        }
      }
    }
    return { stones, liberties: libSet.size };
  }

  private handleGoMove(seat: number, r: number, c: number): void {
    if (!this.inBounds(r, c) || this.grid[r][c] !== 0) return;
    const pVal = seat + 1;
    const opp = 3 - pVal;
    this.grid[r][c] = pVal;

    let captured = 0;
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nr = r + dr;
      const nc = c + dc;
      if (this.inBounds(nr, nc) && this.grid[nr][nc] === opp) {
        const grp = this.getGoGroup(nr, nc);
        if (grp.liberties === 0) {
          for (const [sr, sc] of grp.stones) {
            this.grid[sr][sc] = 0;
            captured++;
          }
        }
      }
    }

    // Prevent suicide
    if (captured === 0 && this.getGoGroup(r, c).liberties === 0) {
      this.grid[r][c] = 0;
      return;
    }

    this.consecutivePasses = 0;
    this.scores[seat] = (this.scores[seat] || 0) + captured;
    this.state.lastCell = `${r},${c}`;
    this.syncState();
    this.state.turnSeat = 1 - seat;
    this.scheduleBotIfNeeded();
  }

  private scoreGoBoard(): [number, number] {
    let s0 = this.scores[0] || 0;
    let s1 = (this.scores[1] || 0) + 6.5; // Komi
    for (let r = 0; r < this.state.rows; r++) {
      for (let c = 0; c < this.state.cols; c++) {
        if (this.grid[r][c] === 1) s0++;
        else if (this.grid[r][c] === 2) s1++;
      }
    }
    return [s0, s1];
  }

  // --- Hex 11x11 ---
  private handleHexMove(seat: number, r: number, c: number): void {
    if (!this.inBounds(r, c) || this.grid[r][c] !== 0) return;
    const pVal = seat + 1;
    this.grid[r][c] = pVal;
    this.state.lastCell = `${r},${c}`;
    this.syncState();

    if (this.hasHexWin(seat)) {
      this.finishGame(seat, `Connected opposite edges in Hex!`);
      return;
    }
    this.state.turnSeat = 1 - seat;
    this.scheduleBotIfNeeded();
  }

  private hasHexWin(seat: number): boolean {
    const pVal = seat + 1;
    const size = this.state.rows;
    const visited = new Set<string>();
    const queue: [number, number][] = [];

    if (seat === 0) {
      // Top row to bottom row
      for (let c = 0; c < size; c++) {
        if (this.grid[0][c] === pVal) {
          queue.push([0, c]);
          visited.add(`0,${c}`);
        }
      }
    } else {
      // Left col to right col
      for (let r = 0; r < size; r++) {
        if (this.grid[r][0] === pVal) {
          queue.push([r, 0]);
          visited.add(`${r},0`);
        }
      }
    }

    const hexDirs = [
      [-1, 0], [-1, 1],
      [0, -1], [0, 1],
      [1, -1], [1, 0],
    ];
    while (queue.length > 0) {
      const [cr, cc] = queue.shift()!;
      if (seat === 0 && cr === size - 1) return true;
      if (seat === 1 && cc === size - 1) return true;
      for (const [dr, dc] of hexDirs) {
        const nr = cr + dr;
        const nc = cc + dc;
        const key = `${nr},${nc}`;
        if (this.inBounds(nr, nc) && !visited.has(key) && this.grid[nr][nc] === pVal) {
          visited.add(key);
          queue.push([nr, nc]);
        }
      }
    }
    return false;
  }

  // --- Nine Men's Morris ---
  private isInMorrisMill(r: number, c: number, pVal: number): boolean {
    return MORRIS_MILLS.some(
      (mill) =>
        mill.some(([mr, mc]) => mr === r && mc === c) &&
        mill.every(([mr, mc]) => this.grid[mr][mc] === pVal),
    );
  }

  private handleMorrisMove(seat: number, payload: MovePayload): void {
    const pVal = seat + 1;
    const opp = 3 - pVal;
    const r = payload.row ?? payload.toR;
    const c = payload.col ?? payload.toC;
    if (r === undefined || c === undefined || !MORRIS_NODE_SET.has(`${r},${c}`)) return;

    if (this.morrisRemovePending) {
      if (this.grid[r][c] !== opp) return;
      this.grid[r][c] = 0;
      this.morrisRemovePending = false;
      this.state.lastCell = `${r},${c}`;
      this.syncState();
      // Check win if placement finished and opp < 3 stones
      const oppCount = this.countVal(opp);
      if (this.morrisPlaced[1 - seat] >= 9 && oppCount < 3) {
        this.finishGame(seat, 'Opponent reduced below 3 stones!');
        return;
      }
      this.state.turnSeat = 1 - seat;
      this.scheduleBotIfNeeded();
      return;
    }

    if (this.morrisPlaced[seat] < 9) {
      if (this.grid[r][c] !== 0) return;
      this.grid[r][c] = pVal;
      this.morrisPlaced[seat]++;
    } else {
      const fr = payload.fromR;
      const fc = payload.fromC;
      if (fr === undefined || fc === undefined) return;
      if (this.grid[fr][fc] !== pVal || this.grid[r][c] !== 0) return;
      this.grid[fr][fc] = 0;
      this.grid[r][c] = pVal;
    }

    this.state.lastCell = `${r},${c}`;
    this.scores = { 0: this.countVal(1), 1: this.countVal(2) };
    this.syncState();

    if (this.isInMorrisMill(r, c, pVal) && this.countVal(opp) > 0) {
      this.morrisRemovePending = true;
      this.pushChat('System', `Mill formed! Player ${seat + 1} removes an opponent stone.`);
      this.scheduleBotIfNeeded();
      return;
    }

    this.state.turnSeat = 1 - seat;
    this.scheduleBotIfNeeded();
  }

  // --- Nim ---
  private handleNimMove(seat: number, r: number, c: number): void {
    if (!this.inBounds(r, c) || this.grid[r][c] !== 1) return;
    for (let cc = c; cc < this.state.cols; cc++) {
      if (this.grid[r][cc] === 1) this.grid[r][cc] = -1;
    }
    this.state.lastCell = `${r},${c}`;
    this.syncState();

    if (this.countVal(1) === 0) {
      this.finishGame(seat, 'Took the final stone to win Nim!');
      return;
    }
    this.state.turnSeat = 1 - seat;
    this.scheduleBotIfNeeded();
  }

  // --- Chomp ---
  private handleChompMove(seat: number, r: number, c: number): void {
    if (!this.inBounds(r, c) || this.grid[r][c] !== 1) return;
    for (let rr = r; rr < this.state.rows; rr++) {
      for (let cc = c; cc < this.state.cols; cc++) {
        this.grid[rr][cc] = -1;
      }
    }
    this.state.lastCell = `${r},${c}`;
    this.syncState();

    if (r === 0 && c === 0) {
      this.finishGame(1 - seat, `Player ${seat + 1} bit the poison square!`);
      return;
    }
    this.state.turnSeat = 1 - seat;
    this.scheduleBotIfNeeded();
  }

  // --- Shared Helpers ---
  private inBounds(r: number, c: number): boolean {
    return r >= 0 && r < this.state.rows && c >= 0 && c < this.state.cols;
  }

  private countVal(val: number): number {
    let n = 0;
    for (let r = 0; r < this.state.rows; r++) {
      for (let c = 0; c < this.state.cols; c++) {
        if (this.grid[r][c] === val) n++;
      }
    }
    return n;
  }

  private isBoardFull(): boolean {
    for (let r = 0; r < this.state.rows; r++) {
      for (let c = 0; c < this.state.cols; c++) {
        if (this.grid[r][c] === 0) return false;
      }
    }
    return true;
  }

  private hasLineWin(r: number, c: number, pVal: number, needed: number): boolean {
    const axes: [number, number][] = [
      [0, 1],
      [1, 0],
      [1, 1],
      [1, -1],
    ];
    for (const [dr, dc] of axes) {
      let count = 1;
      for (const dir of [-1, 1]) {
        let nr = r + dr * dir;
        let nc = c + dc * dir;
        while (this.inBounds(nr, nc) && this.grid[nr][nc] === pVal) {
          count++;
          nr += dr * dir;
          nc += dc * dir;
        }
      }
      if (count >= needed) return true;
    }
    return false;
  }

  private finishGame(winnerSeat: number, reason: string): void {
    this.state.status = 'gameover';
    if (winnerSeat < 0) {
      this.state.winner = 'draw';
      this.pushChat('System', reason);
      return;
    }
    let name = `Player ${winnerSeat + 1}`;
    this.state.players.forEach((p) => {
      if (p.seat === winnerSeat) {
        p.score += 1;
        name = p.nickname;
      }
    });
    this.state.winner = name;
    this.pushChat('System', `${name} wins! ${reason}`);
  }

  // --- Smart AI Bot ---
  private executeBotTurn(seat: number): void {
    const v = this.state.variant;

    if (v === 'checkers_8x8' || v === 'draughts_10x10') {
      const moves = this.getCheckersMoves(seat);
      if (moves.length === 0) return;
      const chosen = moves[Math.floor(Math.random() * moves.length)];
      this.handleCheckersMove(seat, chosen);
      return;
    }

    if (v === 'reversi') {
      const moves = this.getReversiMoves(seat);
      if (moves.length === 0) return;
      moves.sort((a, b) => {
        const cornerA = (a.r === 0 || a.r === 7) && (a.c === 0 || a.c === 7) ? 50 : 0;
        const cornerB = (b.r === 0 || b.r === 7) && (b.c === 0 || b.c === 7) ? 50 : 0;
        return cornerB + b.flips - (cornerA + a.flips);
      });
      this.handleReversiMove(seat, moves[0].r, moves[0].c);
      return;
    }

    if (v === 'connect_four') {
      const validCols: number[] = [];
      for (let c = 0; c < this.state.cols; c++) {
        if (this.grid[0][c] === 0) validCols.push(c);
      }
      if (validCols.length === 0) return;
      // Check win or block
      for (const checkSeat of [seat, 1 - seat]) {
        const pVal = checkSeat + 1;
        for (const c of validCols) {
          let r = this.state.rows - 1;
          while (r >= 0 && this.grid[r][c] !== 0) r--;
          this.grid[r][c] = pVal;
          const wins = this.hasLineWin(r, c, pVal, 4);
          this.grid[r][c] = 0;
          if (wins) {
            this.handleConnectFourMove(seat, c);
            return;
          }
        }
      }
      // Prefer center columns
      validCols.sort((a, b) => Math.abs(a - 3) - Math.abs(b - 3));
      this.handleConnectFourMove(seat, validCols[0]);
      return;
    }

    if (v === 'nim') {
      const heaps = [0, 1, 2, 3].map((r) =>
        this.grid[r].filter((cell) => cell === 1).length,
      );
      const nimSum = heaps.reduce((a, b) => a ^ b, 0);
      for (let r = 0; r < 4; r++) {
        const target = heaps[r] ^ nimSum;
        if (target < heaps[r]) {
          this.handleNimMove(seat, r, target);
          return;
        }
      }
      const nonEmpty = heaps.findIndex((h) => h > 0);
      if (nonEmpty >= 0) this.handleNimMove(seat, nonEmpty, heaps[nonEmpty] - 1);
      return;
    }

    if (v === 'chomp') {
      const candidates: [number, number][] = [];
      for (let r = 0; r < this.state.rows; r++) {
        for (let c = 0; c < this.state.cols; c++) {
          if (this.grid[r][c] === 1 && !(r === 0 && c === 0)) {
            candidates.push([r, c]);
          }
        }
      }
      if (candidates.length > 0) {
        const [r, c] = candidates[Math.floor(Math.random() * candidates.length)];
        this.handleChompMove(seat, r, c);
      } else {
        this.handleChompMove(seat, 0, 0);
      }
      return;
    }

    if (v === 'nine_mens_morris') {
      const pVal = seat + 1;
      const opp = 3 - pVal;
      if (this.morrisRemovePending) {
        const oppNodes = MORRIS_NODES.filter(([r, c]) => this.grid[r][c] === opp);
        if (oppNodes.length > 0) {
          const [r, c] = oppNodes[0];
          this.handleMorrisMove(seat, { row: r, col: c });
        }
        return;
      }
      const empty = MORRIS_NODES.filter(([r, c]) => this.grid[r][c] === 0);
      if (empty.length === 0) return;
      if (this.morrisPlaced[seat] < 9) {
        const [r, c] = empty[Math.floor(Math.random() * empty.length)];
        this.handleMorrisMove(seat, { row: r, col: c });
      } else {
        const mine = MORRIS_NODES.filter(([r, c]) => this.grid[r][c] === pVal);
        if (mine.length > 0) {
          const [fr, fc] = mine[Math.floor(Math.random() * mine.length)];
          const [tr, tc] = empty[Math.floor(Math.random() * empty.length)];
          this.handleMorrisMove(seat, { fromR: fr, fromC: fc, toR: tr, toC: tc });
        }
      }
      return;
    }

    // General placement bot (TTT, Ultimate TTT, Gomoku, Pente, Go, Hex)
    const empties: [number, number][] = [];
    for (let r = 0; r < this.state.rows; r++) {
      for (let c = 0; c < this.state.cols; c++) {
        if (this.grid[r][c] !== 0) continue;
        if (v === 'ultimate_ttt') {
          const br = Math.floor(r / 3);
          const bc = Math.floor(c / 3);
          if (this.subWinners[br][bc] !== 0) continue;
          if (
            this.activeSubBoard &&
            (this.activeSubBoard[0] !== br || this.activeSubBoard[1] !== bc)
          ) {
            continue;
          }
        }
        empties.push([r, c]);
      }
    }
    if (empties.length === 0) {
      if (v === 'go_9x9' || v === 'go_13x13') this.handlePass(seat);
      return;
    }

    // Prioritize winning or blocking moves for line games
    if (v === 'tic_tac_toe' || v === 'gomoku' || v === 'pente') {
      const needed = v === 'tic_tac_toe' ? 3 : 5;
      for (const checkSeat of [seat, 1 - seat]) {
        const val = checkSeat + 1;
        for (const [r, c] of empties) {
          this.grid[r][c] = val;
          const win = this.hasLineWin(r, c, val, needed);
          this.grid[r][c] = 0;
          if (win) {
            this.handleMove(seat, { row: r, col: c });
            return;
          }
        }
      }
    }

    // Prefer near center or adjacent to existing stones
    const centerR = (this.state.rows - 1) / 2;
    const centerC = (this.state.cols - 1) / 2;
    empties.sort((a, b) => {
      const da = Math.abs(a[0] - centerR) + Math.abs(a[1] - centerC);
      const db = Math.abs(b[0] - centerR) + Math.abs(b[1] - centerC);
      return da - db + (Math.random() - 0.5) * 2.5;
    });
    const [r, c] = empties[0];
    this.handleMove(seat, { row: r, col: c });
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
    }, 600);
  }

  private spawnBot(): void {
    if (this.state.players.size >= this.maxClients) return;
    const seat = this.findNextSeat();
    const botId = `bot_${seat}_${Date.now().toString(36)}`;
    const bot = new RoomPlayerSchema();
    bot.sessionId = botId;
    bot.nickname = `Strategist Bot ${seat + 1}`;
    bot.color = SEAT_COLORS[seat % SEAT_COLORS.length];
    bot.seat = seat;
    bot.ready = true;
    bot.isBot = true;
    this.state.players.set(botId, bot);

    this.pushChat('System', `${bot.nickname} joined seat ${seat + 1}.`);
    if (this.state.players.size >= 2 && this.state.status === 'waiting') {
      this.state.status = 'playing';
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

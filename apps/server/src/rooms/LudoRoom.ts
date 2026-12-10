import colyseus from 'colyseus';
import type { Client } from 'colyseus';
const { Room } = colyseus;
import {
  LudoRoomState,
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

const SEAT_HEX = [
  '#EF4444', // Red
  '#3B82F6', // Blue
  '#22C55E', // Green
  '#F59E0B', // Amber
  '#A855F7', // Purple
  '#06B6D4', // Cyan
  '#EC4899', // Pink
  '#F97316', // Orange
];

const SNAKES_AND_LADDERS: Record<number, number> = {
  // Ladders
  4: 14,
  9: 31,
  20: 38,
  28: 84,
  40: 59,
  51: 67,
  63: 81,
  71: 91,
  // Snakes
  17: 7,
  54: 34,
  62: 19,
  64: 60,
  87: 24,
  93: 73,
  95: 75,
  99: 78,
};

interface LudoToken {
  seat: number;
  tokenIndex: number;
  /**
   * Ludo progress:
   * -1 = in yard
   * 0..(trackLen - 1) = steps traveled on main loop
   * trackLen..(trackLen + 5) = home stretch
   * trackLen + 6 = finished home!
   * Snakes & Ladders:
   * 0..100 board square
   */
  progress: number;
  trackPos: number; // global board square index (-1 if yard or home stretch)
}

export class LudoRoom extends Room<LudoRoomState> {
  private tokens: LudoToken[] = [];
  private consecutiveSixes = 0;
  private botTimer: ReturnType<typeof setTimeout> | null = null;

  onCreate(options: CreateOptions): void {
    this.setState(new LudoRoomState());
    this.state.roomCode =
      options.roomCode ||
      Math.random().toString(36).substring(2, 8).toUpperCase();
    this.state.gameId = options.gameId || 'ludo-classic';
    this.state.variant = options.variant || 'ludo_4p';

    const maxP = this.resolveMaxPlayers(this.state.variant);
    this.state.playerCount = maxP;
    this.maxClients = maxP;
    this.initGame();

    this.onMessage('roll', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.performRoll(player.seat);
    });

    this.onMessage('move_token', (client, payload: { tokenIndex?: number }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      const idx = Number(payload?.tokenIndex ?? 0);
      this.performMoveToken(player.seat, idx);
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
      }
      this.pushChat('System', 'New board started!');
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
    player.color = options?.color || SEAT_HEX[seat % SEAT_HEX.length];
    player.seat = seat;
    player.ready = true;
    player.isBot = false;
    this.state.players.set(client.sessionId, player);

    this.pushChat('System', `${player.nickname} joined seat ${seat + 1}.`);
    if (this.state.players.size >= 2 && this.state.status === 'waiting') {
      this.state.status = 'playing';
      this.state.turnSeat = this.getFirstActiveSeat();
      this.scheduleBotIfNeeded();
    }
  }

  onLeave(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    if (player) {
      this.pushChat('System', `${player.nickname} left.`);
      this.state.players.delete(client.sessionId);
      if (this.state.turnSeat === player.seat && this.state.status === 'playing') {
        this.advanceTurn();
      }
    }
  }

  onDispose(): void {
    if (this.botTimer) clearTimeout(this.botTimer);
  }

  private resolveMaxPlayers(variant: string): number {
    if (variant === 'ludo_8p') return 8;
    if (variant === 'ludo_6p' || variant === 'snakes_ladders') return 6;
    return 4;
  }

  private isSnakesAndLadders(): boolean {
    return this.state.variant === 'snakes_ladders';
  }

  private getTrackLength(): number {
    return this.state.playerCount * 13;
  }

  private getHomeGoal(): number {
    return this.getTrackLength() + 6;
  }

  private getStartOffset(seat: number): number {
    return seat * 13;
  }

  private getSafeSquares(): Set<number> {
    const safe = new Set<number>();
    for (let s = 0; s < this.state.playerCount; s++) {
      safe.add(s * 13);
      safe.add((s * 13 + 8) % this.getTrackLength());
    }
    return safe;
  }

  private initGame(): void {
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    this.tokens = [];
    const tokensPerPlayer = this.isSnakesAndLadders() ? 1 : 4;
    for (let s = 0; s < this.state.playerCount; s++) {
      for (let t = 0; t < tokensPerPlayer; t++) {
        this.tokens.push({
          seat: s,
          tokenIndex: t,
          progress: this.isSnakesAndLadders() ? 1 : -1,
          trackPos: this.isSnakesAndLadders() ? 1 : -1,
        });
      }
    }
    this.consecutiveSixes = 0;
    this.state.diceValue = 0;
    this.state.canRoll = true;
    this.state.winner = '';
    this.state.turnSeat = this.getFirstActiveSeat();
    this.state.status = this.state.players.size >= 2 ? 'playing' : 'waiting';
    this.syncTokens();
  }

  private syncTokens(): void {
    this.state.tokensJson = JSON.stringify(this.tokens);
  }

  private getActiveSeats(): number[] {
    const seats: number[] = [];
    this.state.players.forEach((p) => seats.push(p.seat));
    return seats.sort((a, b) => a - b);
  }

  private getFirstActiveSeat(): number {
    const seats = this.getActiveSeats();
    return seats.length > 0 ? seats[0] : 0;
  }

  private findNextSeat(): number {
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.seat));
    for (let i = 0; i < this.state.playerCount; i++) {
      if (!used.has(i)) return i;
    }
    return this.state.players.size;
  }

  private performRoll(seat: number): void {
    if (this.state.status !== 'playing') return;
    if (seat !== this.state.turnSeat || !this.state.canRoll) return;

    const roll = Math.floor(Math.random() * 6) + 1;
    this.state.diceValue = roll;
    this.state.canRoll = false;

    if (this.isSnakesAndLadders()) {
      this.performMoveToken(seat, 0);
      return;
    }

    if (roll === 6) {
      this.consecutiveSixes++;
      if (this.consecutiveSixes >= 3) {
        this.pushChat('System', `Three 6s in a row! Turn forfeited.`);
        this.consecutiveSixes = 0;
        this.advanceTurn();
        return;
      }
    } else {
      this.consecutiveSixes = 0;
    }

    const movable = this.getMovableTokens(seat, roll);
    if (movable.length === 0) {
      this.advanceTurn();
    } else if (movable.length === 1) {
      this.performMoveToken(seat, movable[0].tokenIndex);
    } else {
      this.scheduleBotIfNeeded();
    }
  }

  private getMovableTokens(seat: number, dice: number): LudoToken[] {
    const goal = this.getHomeGoal();
    return this.tokens.filter((tok) => {
      if (tok.seat !== seat) return false;
      if (tok.progress === -1) return dice === 6;
      if (tok.progress >= goal) return false;
      return tok.progress + dice <= goal;
    });
  }

  private performMoveToken(seat: number, tokenIndex: number): void {
    if (this.state.status !== 'playing') return;
    if (seat !== this.state.turnSeat || this.state.canRoll) return;

    const dice = this.state.diceValue;
    const token = this.tokens.find(
      (t) => t.seat === seat && t.tokenIndex === tokenIndex,
    );
    if (!token) return;

    if (this.isSnakesAndLadders()) {
      let nextPos = token.progress + dice;
      if (nextPos > 100) {
        nextPos = 100 - (nextPos - 100);
      }
      if (SNAKES_AND_LADDERS[nextPos] !== undefined) {
        const dest = SNAKES_AND_LADDERS[nextPos];
        const kind = dest > nextPos ? 'climbed a ladder' : 'slid down a snake';
        this.pushChat('System', `Seat ${seat + 1} ${kind} from ${nextPos} to ${dest}!`);
        nextPos = dest;
      }
      token.progress = nextPos;
      token.trackPos = nextPos;
      this.syncTokens();

      if (nextPos === 100) {
        this.finishGame(seat);
        return;
      }
      if (dice === 6) {
        this.state.canRoll = true;
        this.scheduleBotIfNeeded();
      } else {
        this.advanceTurn();
      }
      return;
    }

    const trackLen = this.getTrackLength();
    const goal = this.getHomeGoal();
    let bonusTurn = dice === 6;

    if (token.progress === -1) {
      if (dice !== 6) return;
      token.progress = 0;
      token.trackPos = this.getStartOffset(seat) % trackLen;
    } else {
      if (token.progress + dice > goal) return;
      token.progress += dice;
      if (token.progress < trackLen) {
        token.trackPos = (this.getStartOffset(seat) + token.progress) % trackLen;
        // Slide & Bump boost squares
        if (this.state.variant === 'slide_bump' && token.trackPos % 13 === 5) {
          token.progress = Math.min(goal, token.progress + 3);
          token.trackPos =
            token.progress < trackLen
              ? (this.getStartOffset(seat) + token.progress) % trackLen
              : -1;
        }
      } else {
        token.trackPos = -1;
        if (token.progress === goal) {
          bonusTurn = true;
          this.pushChat('System', `Seat ${seat + 1} brought a token home!`);
        }
      }
    }

    // Check captures on main track
    if (token.trackPos >= 0) {
      const safeSquares = this.getSafeSquares();
      if (!safeSquares.has(token.trackPos)) {
        const opponentsHere = this.tokens.filter(
          (t) => t.seat !== seat && t.trackPos === token.trackPos,
        );
        // Parcheesi blockade: 2+ tokens of same opponent cannot be captured
        const canCapture =
          this.state.variant === 'parcheesi'
            ? opponentsHere.length === 1
            : opponentsHere.length > 0;
        if (canCapture) {
          for (const opp of opponentsHere) {
            opp.progress = -1;
            opp.trackPos = -1;
          }
          bonusTurn = true;
          this.pushChat('System', `Seat ${seat + 1} captured an opponent token!`);
        }
      }
    }

    this.syncTokens();

    // Check win
    const seatTokens = this.tokens.filter((t) => t.seat === seat);
    if (seatTokens.every((t) => t.progress >= goal)) {
      this.finishGame(seat);
      return;
    }

    if (bonusTurn) {
      this.state.canRoll = true;
      this.scheduleBotIfNeeded();
    } else {
      this.advanceTurn();
    }
  }

  private finishGame(winnerSeat: number): void {
    this.state.status = 'gameover';
    let winnerName = `Player ${winnerSeat + 1}`;
    this.state.players.forEach((p) => {
      if (p.seat === winnerSeat) {
        p.score += 1;
        winnerName = p.nickname;
      }
    });
    this.state.winner = winnerName;
    this.pushChat('System', `${winnerName} wins the match!`);
  }

  private advanceTurn(): void {
    const seats = this.getActiveSeats();
    if (seats.length === 0) return;
    const idx = seats.indexOf(this.state.turnSeat);
    this.state.turnSeat = seats[(idx + 1) % seats.length];
    this.state.canRoll = true;
    this.consecutiveSixes = 0;
    this.scheduleBotIfNeeded();
  }

  private chooseBotToken(seat: number, dice: number): number {
    const movable = this.getMovableTokens(seat, dice);
    if (movable.length === 0) return 0;

    const trackLen = this.getTrackLength();
    const goal = this.getHomeGoal();
    const safeSquares = this.getSafeSquares();

    let bestTok = movable[0];
    let bestScore = -Infinity;

    for (const tok of movable) {
      let score = 0;
      if (tok.progress === -1 && dice === 6) {
        score += 65; // Get out of yard
      } else {
        const nextProg = tok.progress + dice;
        if (nextProg === goal) score += 120; // Finish token
        if (nextProg >= trackLen) score += 50; // Safe home stretch
        else {
          const nextPos = (this.getStartOffset(seat) + nextProg) % trackLen;
          if (safeSquares.has(nextPos)) score += 35;
          const kills = this.tokens.filter(
            (t) => t.seat !== seat && t.trackPos === nextPos,
          ).length;
          if (kills > 0 && !safeSquares.has(nextPos)) score += 95;
        }
        score += tok.progress * 0.4;
      }
      if (score > bestScore) {
        bestScore = score;
        bestTok = tok;
      }
    }
    return bestTok.tokenIndex;
  }

  private scheduleBotIfNeeded(): void {
    if (this.state.status !== 'playing') return;
    let isBotTurn = false;
    this.state.players.forEach((p) => {
      if (p.seat === this.state.turnSeat && p.isBot) isBotTurn = true;
    });
    if (!isBotTurn) return;

    if (this.botTimer) clearTimeout(this.botTimer);
    this.botTimer = setTimeout(() => {
      if (this.state.status !== 'playing') return;
      if (this.state.canRoll) {
        this.performRoll(this.state.turnSeat);
      } else {
        const idx = this.chooseBotToken(this.state.turnSeat, this.state.diceValue);
        this.performMoveToken(this.state.turnSeat, idx);
      }
    }, 650);
  }

  private spawnBot(): void {
    if (this.state.players.size >= this.state.playerCount) return;
    const seat = this.findNextSeat();
    const botId = `bot_${seat}_${Date.now().toString(36)}`;
    const bot = new RoomPlayerSchema();
    bot.sessionId = botId;
    bot.nickname = `Ludo Bot ${seat + 1}`;
    bot.color = SEAT_HEX[seat % SEAT_HEX.length];
    bot.seat = seat;
    bot.ready = true;
    bot.isBot = true;
    this.state.players.set(botId, bot);

    this.pushChat('System', `${bot.nickname} joined seat ${seat + 1}.`);
    if (this.state.players.size >= 2 && this.state.status === 'waiting') {
      this.state.status = 'playing';
      this.state.turnSeat = this.getFirstActiveSeat();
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

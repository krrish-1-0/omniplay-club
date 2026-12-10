import colyseus from 'colyseus';
import type { Client } from 'colyseus';
const { Room } = colyseus;
import {
  CardTableState,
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

export interface PlayingCard {
  id: string;
  suit: 'S' | 'H' | 'D' | 'C' | 'W';
  rank: string; // '2'..'10', 'J', 'Q', 'K', 'A', 'WILD', 'DRAW2', 'SKIP', 'REV'
  value: number;
  color: 'red' | 'blue' | 'green' | 'yellow' | 'black';
}

const SUITS: Array<'S' | 'H' | 'D' | 'C'> = ['S', 'H', 'D', 'C'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SEAT_COLORS = ['#38BDF8', '#F43F5E', '#10B981', '#F59E0B', '#A855F7', '#EC4899', '#06B6D4', '#84CC16'];

function buildStandardDeck(): PlayingCard[] {
  const deck: PlayingCard[] = [];
  for (const suit of SUITS) {
    const color = suit === 'H' || suit === 'D' ? 'red' : 'black';
    RANKS.forEach((rank, idx) => {
      deck.push({
        id: `${rank}_${suit}_${Math.random().toString(36).slice(2, 6)}`,
        suit,
        rank,
        value: idx + 2,
        color,
      });
    });
  }
  return shuffle(deck);
}

function buildCrazyEightsDeck(): PlayingCard[] {
  const deck: PlayingCard[] = [];
  const colors: Array<'red' | 'blue' | 'green' | 'yellow'> = ['red', 'blue', 'green', 'yellow'];
  const suitFor: Record<string, 'H' | 'S' | 'C' | 'D'> = {
    red: 'H',
    blue: 'S',
    green: 'C',
    yellow: 'D',
  };
  for (const c of colors) {
    for (let n = 1; n <= 9; n++) {
      deck.push({
        id: `${n}_${c}_a`,
        suit: suitFor[c],
        rank: String(n),
        value: n,
        color: c,
      });
    }
    for (const action of ['SKIP', 'REV', 'DRAW2']) {
      deck.push({
        id: `${action}_${c}`,
        suit: suitFor[c],
        rank: action,
        value: 20,
        color: c,
      });
    }
    deck.push({
      id: `8_${c}`,
      suit: 'W',
      rank: '8',
      value: 50,
      color: c,
    });
  }
  return shuffle(deck);
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function blackjackValue(hand: PlayingCard[]): number {
  let total = 0;
  let aces = 0;
  for (const c of hand) {
    if (c.rank === 'A') {
      aces++;
      total += 11;
    } else if (['K', 'Q', 'J'].includes(c.rank)) {
      total += 10;
    } else {
      total += Number(c.rank) || 10;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

function evaluatePokerScore(cards: PlayingCard[]): number {
  if (cards.length < 5) {
    return cards.reduce((sum, c) => sum + c.value, 0);
  }
  const counts = new Map<number, number>();
  const suitCounts = new Map<string, PlayingCard[]>();
  for (const c of cards) {
    counts.set(c.value, (counts.get(c.value) || 0) + 1);
    const arr = suitCounts.get(c.suit) || [];
    arr.push(c);
    suitCounts.set(c.suit, arr);
  }
  const freq = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const uniqueVals = [...new Set(cards.map((c) => c.value))].sort((a, b) => b - a);
  if (uniqueVals.includes(14)) uniqueVals.push(1);

  let straightHigh = 0;
  for (let i = 0; i <= uniqueVals.length - 5; i++) {
    if (uniqueVals[i] - uniqueVals[i + 4] === 4) {
      straightHigh = uniqueVals[i];
      break;
    }
  }

  let flushHigh = 0;
  for (const [, suited] of suitCounts) {
    if (suited.length >= 5) {
      flushHigh = Math.max(...suited.map((c) => c.value));
    }
  }

  if (straightHigh && flushHigh) return 8000 + straightHigh;
  if (freq[0][1] === 4) return 7000 + freq[0][0] * 15;
  if (freq[0][1] === 3 && freq[1]?.[1] >= 2) return 6000 + freq[0][0] * 15 + freq[1][0];
  if (flushHigh) return 5000 + flushHigh;
  if (straightHigh) return 4000 + straightHigh;
  if (freq[0][1] === 3) return 3000 + freq[0][0] * 15;
  if (freq[0][1] === 2 && freq[1]?.[1] === 2) return 2000 + freq[0][0] * 15 + freq[1][0];
  if (freq[0][1] === 2) return 1000 + freq[0][0] * 15;
  return uniqueVals[0] || 0;
}

export class CardTableRoom extends Room<CardTableState> {
  private deck: PlayingCard[] = [];
  private hands: Record<number, PlayingCard[]> = {};
  private tableCards: PlayingCard[] = [];
  private topCard: PlayingCard | null = null;
  private dealerHand: PlayingCard[] = [];
  private stoodSeats = new Set<number>();
  private foldedSeats = new Set<number>();
  private direction = 1;
  private bluffClaimRankIdx = 0;
  private lastBluffPlay: { seat: number; cards: PlayingCard[]; claimedRank: string } | null = null;
  private trickCards: Array<{ seat: number; card: PlayingCard }> = [];
  private memoryDeck: Array<{ id: number; symbol: string; revealed: boolean; matched: boolean }> = [];
  private memoryFirstPick: number | null = null;
  private botTimer: ReturnType<typeof setTimeout> | null = null;

  onCreate(options: CreateOptions): void {
    this.setState(new CardTableState());
    this.state.roomCode =
      options.roomCode ||
      Math.random().toString(36).substring(2, 8).toUpperCase();
    this.state.gameId = options.gameId || 'uno-crazy-eights';
    this.state.variant = options.variant || 'crazy_eights';
    this.maxClients = this.resolveMaxPlayers(this.state.variant);

    this.initRound();

    this.onMessage('play_card', (client, payload: { cardId?: string; chosenColor?: string; cardIds?: string[] }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handlePlayCard(player.seat, payload);
    });

    this.onMessage('draw_card', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handleDrawCard(player.seat);
    });

    this.onMessage('hit', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handleBlackjackHit(player.seat);
    });

    this.onMessage('stand', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handleBlackjackStand(player.seat);
    });

    this.onMessage('bet', (client, payload: { amount?: number }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handlePokerAction(player.seat, 'bet', Number(payload?.amount || 20));
    });

    this.onMessage('check', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handlePokerAction(player.seat, 'check', 0);
    });

    this.onMessage('fold', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handlePokerAction(player.seat, 'fold', 0);
    });

    this.onMessage('ask_rank', (client, payload: { targetSeat?: number; rank?: string }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handleGoFishAsk(player.seat, Number(payload?.targetSeat ?? -1), String(payload?.rank || ''));
    });

    this.onMessage('call_bs', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handleCallBluff(player.seat);
    });

    this.onMessage('flip_pair', (client, payload: { index?: number }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handleMemoryFlip(player.seat, Number(payload?.index ?? -1));
    });

    this.onMessage('knock', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handleGinKnock(player.seat);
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
      this.state.roundNumber += 1;
      this.initRound();
      if (this.state.players.size >= this.getMinPlayers()) {
        this.state.status = 'playing';
        this.dealInitialHands();
      }
      this.pushChat('System', `Round ${this.state.roundNumber} dealt!`);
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

    this.hands[seat] = [];
    this.pushChat('System', `${player.nickname} took seat ${seat + 1}.`);

    if (this.state.players.size >= this.getMinPlayers() && this.state.status === 'waiting') {
      this.state.status = 'playing';
      this.dealInitialHands();
      this.scheduleBotIfNeeded();
    } else {
      this.sendPrivateHandToClient(client, seat);
      this.syncPublicState();
    }
  }

  onLeave(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    if (player) {
      this.pushChat('System', `${player.nickname} left the table.`);
      delete this.hands[player.seat];
      this.state.players.delete(client.sessionId);
      this.syncPublicState();
      if (this.state.turnSeat === player.seat && this.state.status === 'playing') {
        this.advanceTurn();
      }
    }
  }

  onDispose(): void {
    if (this.botTimer) clearTimeout(this.botTimer);
  }

  private resolveMaxPlayers(variant: string): number {
    if (variant === 'texas_holdem') return 8;
    if (variant === 'gin_rummy' || variant === 'war' || variant === 'speed') return 2;
    if (variant === 'spades' || variant === 'hearts' || variant === 'euchre') return 4;
    return 6;
  }

  private getMinPlayers(): number {
    return this.state.variant === 'blackjack_21' ? 1 : 2;
  }

  private findNextSeat(): number {
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.seat));
    for (let i = 0; i < this.maxClients; i++) {
      if (!used.has(i)) return i;
    }
    return this.state.players.size;
  }

  private getActiveSeats(): number[] {
    const seats: number[] = [];
    this.state.players.forEach((p) => {
      if (!this.foldedSeats.has(p.seat)) seats.push(p.seat);
    });
    return seats.sort((a, b) => a - b);
  }

  private getPlayerName(seat: number): string {
    let name = `Player ${seat + 1}`;
    this.state.players.forEach((p) => {
      if (p.seat === seat) name = p.nickname;
    });
    return name;
  }

  private initRound(): void {
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    const v = this.state.variant;
    this.deck = v === 'crazy_eights' ? buildCrazyEightsDeck() : buildStandardDeck();
    this.hands = {};
    this.tableCards = [];
    this.topCard = null;
    this.dealerHand = [];
    this.stoodSeats.clear();
    this.foldedSeats.clear();
    this.direction = 1;
    this.bluffClaimRankIdx = 0;
    this.lastBluffPlay = null;
    this.trickCards = [];
    this.memoryFirstPick = null;
    this.state.pot = 0;
    this.state.winner = '';
    this.state.activeColor = '';

    if (v === 'memory_pairs') {
      const symbols = ['★', '♦', '♣', '♠', '♥', '☀', '☾', '⚡', '✿', '♛', '⚓', '♫'];
      const deck = shuffle([...symbols, ...symbols]).map((symbol, idx) => ({
        id: idx,
        symbol,
        revealed: false,
        matched: false,
      }));
      this.memoryDeck = deck;
    } else {
      this.memoryDeck = [];
    }

    this.state.turnSeat = this.getActiveSeats()[0] ?? 0;
    this.syncPublicState();
  }

  private dealInitialHands(): void {
    const v = this.state.variant;
    const seats = this.getActiveSeats();
    this.state.turnSeat = seats[0] ?? 0;

    if (v === 'memory_pairs') {
      this.syncPublicState();
      return;
    }

    let dealCount = 7;
    if (v === 'blackjack_21' || v === 'texas_holdem') dealCount = 2;
    else if (v === 'gin_rummy') dealCount = 10;
    else if (v === 'spades' || v === 'hearts') dealCount = Math.floor(52 / Math.max(2, seats.length));
    else if (v === 'war') dealCount = Math.floor(52 / Math.max(2, seats.length));
    else if (v === 'go_fish' || v === 'five_card_draw') dealCount = 5;
    else if (v === 'bluff_bs' || v === 'president' || v === 'old_maid') {
      dealCount = Math.floor(52 / Math.max(2, seats.length));
    }

    for (const s of seats) {
      this.hands[s] = [];
      for (let i = 0; i < dealCount; i++) {
        const c = this.deck.pop();
        if (c) this.hands[s].push(c);
      }
    }

    if (v === 'crazy_eights' || v === 'gin_rummy') {
      this.topCard = this.deck.pop() || null;
      if (this.topCard) this.state.activeColor = this.topCard.color;
    } else if (v === 'blackjack_21') {
      this.dealerHand = [this.deck.pop()!, this.deck.pop()!].filter(Boolean);
      this.tableCards = [this.dealerHand[0]]; // Show dealer upcard
      this.state.pot = seats.length * 25;
    } else if (v === 'texas_holdem') {
      this.state.pot = seats.length * 20;
      this.tableCards = [];
    }

    this.broadcastAllPrivateHands();
    this.syncPublicState();
  }

  private sendPrivateHandToClient(client: Client, seat: number): void {
    client.send('private_hand', {
      seat,
      variant: this.state.variant,
      hand: this.hands[seat] || [],
    });
  }

  private broadcastAllPrivateHands(): void {
    for (const client of this.clients) {
      const p = this.state.players.get(client.sessionId);
      if (p) {
        this.sendPrivateHandToClient(client, p.seat);
      }
    }
  }

  private syncPublicState(): void {
    const counts: Record<number, number> = {};
    this.state.players.forEach((p) => {
      counts[p.seat] = (this.hands[p.seat] || []).length;
    });
    this.state.handCountsJson = JSON.stringify(counts);
    this.state.deckCount = this.deck.length;
    this.state.topCardJson = JSON.stringify(this.topCard || {});
    if (this.state.variant === 'memory_pairs') {
      const publicMem = this.memoryDeck.map((c) => ({
        id: c.id,
        revealed: c.revealed || c.matched,
        matched: c.matched,
        symbol: c.revealed || c.matched ? c.symbol : '?',
      }));
      this.state.tableCardsJson = JSON.stringify(publicMem);
    } else if (this.state.variant === 'spades' || this.state.variant === 'hearts' || this.state.variant === 'euchre') {
      this.state.tableCardsJson = JSON.stringify(this.trickCards);
    } else {
      this.state.tableCardsJson = JSON.stringify(this.tableCards);
    }
  }

  // --- Crazy Eights / UNO / Trick-taking / War / Bluff / Gin Rummy ---
  private handlePlayCard(
    seat: number,
    payload: { cardId?: string; chosenColor?: string; cardIds?: string[] },
  ): void {
    if (this.state.status !== 'playing' || seat !== this.state.turnSeat) return;
    const v = this.state.variant;
    const hand = this.hands[seat] || [];

    if (v === 'war') {
      const card = hand.shift();
      if (!card) return;
      this.tableCards.push({ ...card, id: `${seat}:${card.id}` });
      const active = this.getActiveSeats();
      if (this.tableCards.length >= active.length) {
        let bestSeat = active[0];
        let bestVal = -1;
        for (const tc of this.tableCards) {
          const s = Number(tc.id.split(':')[0]);
          if (tc.value > bestVal) {
            bestVal = tc.value;
            bestSeat = s;
          }
        }
        const wonCards = this.tableCards.map((c) => ({ ...c, id: c.id.split(':')[1] || c.id }));
        this.hands[bestSeat].push(...wonCards);
        this.state.players.forEach((p) => {
          if (p.seat === bestSeat) p.score += 1;
        });
        this.pushChat('System', `${this.getPlayerName(bestSeat)} won the War clash!`);
        this.tableCards = [];
        const emptySeat = active.find((s) => (this.hands[s] || []).length === 0);
        if (emptySeat !== undefined || this.getSeatScore(bestSeat) >= 12) {
          this.finishGame(bestSeat, 'Won the War card battle!');
          return;
        }
      }
      this.broadcastAllPrivateHands();
      this.syncPublicState();
      this.advanceTurn();
      return;
    }

    if (v === 'bluff_bs') {
      const ids = payload.cardIds && payload.cardIds.length > 0
        ? payload.cardIds
        : payload.cardId
          ? [payload.cardId]
          : [];
      const played = hand.filter((c) => ids.includes(c.id));
      if (played.length === 0) return;
      this.hands[seat] = hand.filter((c) => !ids.includes(c.id));
      const claimedRank = RANKS[this.bluffClaimRankIdx % RANKS.length];
      this.bluffClaimRankIdx++;
      this.tableCards.push(...played);
      this.lastBluffPlay = { seat, cards: played, claimedRank };
      this.pushChat(
        'System',
        `${this.getPlayerName(seat)} played ${played.length} card(s) claiming "${claimedRank}".`,
      );
      if (this.hands[seat].length === 0) {
        this.finishGame(seat, 'Emptied hand in Bluff/BS!');
        return;
      }
      this.broadcastAllPrivateHands();
      this.syncPublicState();
      this.advanceTurn();
      return;
    }

    const idx = hand.findIndex((c) => c.id === payload.cardId);
    if (idx === -1) return;
    const card = hand[idx];

    if (v === 'spades' || v === 'hearts' || v === 'euchre') {
      if (this.trickCards.length > 0) {
        const ledSuit = this.trickCards[0].card.suit;
        const hasLed = hand.some((c) => c.suit === ledSuit);
        if (hasLed && card.suit !== ledSuit) return;
      }
      hand.splice(idx, 1);
      this.trickCards.push({ seat, card });
      const active = this.getActiveSeats();
      if (this.trickCards.length >= active.length) {
        const ledSuit = this.trickCards[0].card.suit;
        let winner = this.trickCards[0];
        for (const entry of this.trickCards.slice(1)) {
          const isTrump = v === 'spades' && entry.card.suit === 'S';
          const winIsTrump = v === 'spades' && winner.card.suit === 'S';
          if (isTrump && !winIsTrump) {
            winner = entry;
          } else if (entry.card.suit === winner.card.suit && entry.card.value > winner.card.value) {
            winner = entry;
          } else if (entry.card.suit === ledSuit && winner.card.suit !== ledSuit && !winIsTrump) {
            winner = entry;
          }
        }
        const pts =
          v === 'hearts'
            ? this.trickCards.filter((t) => t.card.suit === 'H').length
            : 1;
        this.state.players.forEach((p) => {
          if (p.seat === winner.seat) p.score += pts;
        });
        this.pushChat('System', `${this.getPlayerName(winner.seat)} took the trick!`);
        this.trickCards = [];
        this.state.turnSeat = winner.seat;

        if (active.every((s) => (this.hands[s] || []).length === 0)) {
          const best = this.findScoreWinner(v === 'hearts');
          this.finishGame(best, `All tricks completed!`);
          return;
        }
        this.broadcastAllPrivateHands();
        this.syncPublicState();
        this.scheduleBotIfNeeded();
        return;
      }
      this.broadcastAllPrivateHands();
      this.syncPublicState();
      this.advanceTurn();
      return;
    }

    if (v === 'gin_rummy') {
      hand.splice(idx, 1);
      this.topCard = card;
      this.broadcastAllPrivateHands();
      this.syncPublicState();
      this.advanceTurn();
      return;
    }

    // Crazy Eights / UNO / shedding default
    const top = this.topCard;
    const isWild = card.rank === '8' || card.suit === 'W';
    const matches =
      !top ||
      isWild ||
      card.color === this.state.activeColor ||
      card.rank === top.rank;
    if (!matches) return;

    hand.splice(idx, 1);
    this.topCard = card;
    this.state.activeColor = isWild
      ? payload.chosenColor || 'red'
      : card.color;

    if (hand.length === 0) {
      this.broadcastAllPrivateHands();
      this.syncPublicState();
      this.finishGame(seat, 'Shed every card in hand!');
      return;
    }

    let skipCount = 0;
    if (card.rank === 'REV') {
      this.direction *= -1;
      this.pushChat('System', 'Turn direction reversed!');
    } else if (card.rank === 'SKIP') {
      skipCount = 1;
      this.pushChat('System', 'Next player skipped!');
    } else if (card.rank === 'DRAW2') {
      const nextSeat = this.peekNextSeat(1);
      for (let i = 0; i < 2; i++) {
        const drawn = this.drawFromDeck();
        if (drawn) this.hands[nextSeat].push(drawn);
      }
      skipCount = 1;
      this.pushChat('System', `${this.getPlayerName(nextSeat)} draws 2 cards!`);
    }

    this.broadcastAllPrivateHands();
    this.syncPublicState();
    this.advanceTurn(1 + skipCount);
  }

  private handleDrawCard(seat: number): void {
    if (this.state.status !== 'playing' || seat !== this.state.turnSeat) return;
    const drawn = this.drawFromDeck();
    if (drawn) {
      this.hands[seat].push(drawn);
    }
    this.broadcastAllPrivateHands();
    this.syncPublicState();
    if (this.state.variant !== 'gin_rummy') {
      this.advanceTurn();
    }
  }

  private drawFromDeck(): PlayingCard | undefined {
    if (this.deck.length === 0) {
      this.deck =
        this.state.variant === 'crazy_eights'
          ? buildCrazyEightsDeck()
          : buildStandardDeck();
    }
    return this.deck.pop();
  }

  // --- Blackjack 21 ---
  private handleBlackjackHit(seat: number): void {
    if (this.state.status !== 'playing' || seat !== this.state.turnSeat) return;
    const c = this.drawFromDeck();
    if (c) this.hands[seat].push(c);
    const val = blackjackValue(this.hands[seat]);
    this.broadcastAllPrivateHands();
    this.syncPublicState();
    if (val >= 21) {
      this.stoodSeats.add(seat);
      if (val > 21) this.pushChat('System', `${this.getPlayerName(seat)} busted with ${val}!`);
      this.checkBlackjackResolution();
    } else {
      this.scheduleBotIfNeeded();
    }
  }

  private handleBlackjackStand(seat: number): void {
    if (this.state.status !== 'playing' || seat !== this.state.turnSeat) return;
    this.stoodSeats.add(seat);
    this.pushChat('System', `${this.getPlayerName(seat)} stands on ${blackjackValue(this.hands[seat])}.`);
    this.checkBlackjackResolution();
  }

  private checkBlackjackResolution(): void {
    const seats = this.getActiveSeats();
    const remaining = seats.filter((s) => !this.stoodSeats.has(s));
    if (remaining.length > 0) {
      this.state.turnSeat = remaining[0];
      this.scheduleBotIfNeeded();
      return;
    }

    // Dealer plays to 17
    while (blackjackValue(this.dealerHand) < 17) {
      const c = this.drawFromDeck();
      if (c) this.dealerHand.push(c);
    }
    this.tableCards = [...this.dealerHand];
    const dealerVal = blackjackValue(this.dealerHand);

    let bestSeat = -1;
    let bestScore = dealerVal <= 21 ? dealerVal : 0;
    for (const s of seats) {
      const v = blackjackValue(this.hands[s]);
      if (v <= 21 && v > bestScore) {
        bestScore = v;
        bestSeat = s;
      }
    }
    this.syncPublicState();
    if (bestSeat >= 0) {
      this.finishGame(bestSeat, `Beat Dealer (${dealerVal}) with ${bestScore}!`);
    } else {
      this.state.status = 'gameover';
      this.state.winner = 'Dealer';
      this.pushChat('System', `Dealer wins with ${dealerVal}.`);
    }
  }

  // --- Texas Hold'em ---
  private handlePokerAction(seat: number, action: 'bet' | 'check' | 'fold', amount: number): void {
    if (this.state.status !== 'playing' || seat !== this.state.turnSeat) return;
    if (action === 'fold') {
      this.foldedSeats.add(seat);
      this.pushChat('System', `${this.getPlayerName(seat)} folded.`);
      const alive = this.getActiveSeats();
      if (alive.length === 1) {
        this.finishGame(alive[0], `Won pot of $${this.state.pot} after opponents folded!`);
        return;
      }
    } else if (action === 'bet') {
      this.state.pot += Math.max(10, Math.min(200, amount));
      this.pushChat('System', `${this.getPlayerName(seat)} raised pot to $${this.state.pot}.`);
    }

    const alive = this.getActiveSeats();
    const isLastInStreet = seat === alive[alive.length - 1];
    if (isLastInStreet) {
      if (this.tableCards.length === 0) {
        this.tableCards.push(this.drawFromDeck()!, this.drawFromDeck()!, this.drawFromDeck()!);
      } else if (this.tableCards.length < 5) {
        this.tableCards.push(this.drawFromDeck()!);
      } else {
        // Showdown
        let bestSeat = alive[0];
        let bestHand = -1;
        for (const s of alive) {
          const score = evaluatePokerScore([...(this.hands[s] || []), ...this.tableCards]);
          if (score > bestHand) {
            bestHand = score;
            bestSeat = s;
          }
        }
        this.syncPublicState();
        this.finishGame(bestSeat, `Won Texas Hold'em showdown ($${this.state.pot} pot)!`);
        return;
      }
    }

    this.syncPublicState();
    this.advanceTurn();
  }

  // --- Go Fish ---
  private handleGoFishAsk(seat: number, targetSeat: number, rank: string): void {
    if (this.state.status !== 'playing' || seat !== this.state.turnSeat) return;
    const active = this.getActiveSeats().filter((s) => s !== seat);
    const target = active.includes(targetSeat) ? targetSeat : active[0];
    if (target === undefined || !rank) return;

    const targetHand = this.hands[target] || [];
    const matching = targetHand.filter((c) => c.rank === rank);
    if (matching.length > 0) {
      this.hands[target] = targetHand.filter((c) => c.rank !== rank);
      this.hands[seat].push(...matching);
      this.pushChat(
        'System',
        `${this.getPlayerName(seat)} took ${matching.length}x ${rank} from ${this.getPlayerName(target)}!`,
      );
      this.checkGoFishBooks(seat);
      this.broadcastAllPrivateHands();
      this.syncPublicState();
      this.scheduleBotIfNeeded();
    } else {
      const drawn = this.deck.pop();
      if (drawn) this.hands[seat].push(drawn);
      this.pushChat('System', `Go Fish! ${this.getPlayerName(seat)} drew a card.`);
      this.checkGoFishBooks(seat);
      this.broadcastAllPrivateHands();
      this.syncPublicState();
      if (this.deck.length === 0) {
        this.finishGame(this.findScoreWinner(false), 'Deck exhausted in Go Fish!');
        return;
      }
      this.advanceTurn();
    }
  }

  private checkGoFishBooks(seat: number): void {
    const byRank = new Map<string, number>();
    for (const c of this.hands[seat] || []) {
      byRank.set(c.rank, (byRank.get(c.rank) || 0) + 1);
    }
    for (const [rank, count] of byRank) {
      if (count >= 4) {
        this.hands[seat] = this.hands[seat].filter((c) => c.rank !== rank);
        this.state.players.forEach((p) => {
          if (p.seat === seat) p.score += 1;
        });
        this.pushChat('System', `${this.getPlayerName(seat)} completed a book of ${rank}s!`);
      }
    }
  }

  // --- Bluff / BS ---
  private handleCallBluff(accuserSeat: number): void {
    if (this.state.status !== 'playing' || !this.lastBluffPlay) return;
    const { seat: accused, cards, claimedRank } = this.lastBluffPlay;
    if (accused === accuserSeat) return;

    const wasTruthful = cards.every((c) => c.rank === claimedRank);
    const loser = wasTruthful ? accuserSeat : accused;
    this.hands[loser].push(...this.tableCards);
    this.tableCards = [];
    this.lastBluffPlay = null;
    this.pushChat(
      'System',
      wasTruthful
        ? `Truthful! ${this.getPlayerName(accuserSeat)} picks up the pile.`
        : `CAUGHT BLUFFING! ${this.getPlayerName(accused)} picks up the pile!`,
    );
    this.broadcastAllPrivateHands();
    this.syncPublicState();
  }

  // --- Gin Rummy Knock ---
  private handleGinKnock(seat: number): void {
    if (this.state.status !== 'playing' || seat !== this.state.turnSeat) return;
    const myDeadwood = this.calcGinDeadwood(this.hands[seat] || []);
    const opp = this.getActiveSeats().find((s) => s !== seat);
    const oppDeadwood = opp !== undefined ? this.calcGinDeadwood(this.hands[opp] || []) : 99;
    const winSeat = myDeadwood <= oppDeadwood ? seat : (opp ?? seat);
    this.finishGame(winSeat, `Gin Rummy knockdown (${myDeadwood} vs ${oppDeadwood} deadwood)!`);
  }

  private calcGinDeadwood(hand: PlayingCard[]): number {
    const byRank = new Map<string, PlayingCard[]>();
    for (const c of hand) {
      const arr = byRank.get(c.rank) || [];
      arr.push(c);
      byRank.set(c.rank, arr);
    }
    let deadwood = 0;
    for (const [, cards] of byRank) {
      if (cards.length < 3) {
        for (const c of cards) deadwood += Math.min(10, c.value);
      }
    }
    return deadwood;
  }

  // --- Memory Pairs ---
  private handleMemoryFlip(seat: number, index: number): void {
    if (this.state.status !== 'playing' || seat !== this.state.turnSeat) return;
    const card = this.memoryDeck[index];
    if (!card || card.matched || card.revealed) return;

    card.revealed = true;
    if (this.memoryFirstPick === null) {
      this.memoryFirstPick = index;
      this.syncPublicState();
      this.scheduleBotIfNeeded();
      return;
    }

    const first = this.memoryDeck[this.memoryFirstPick];
    this.memoryFirstPick = null;
    if (first.symbol === card.symbol) {
      first.matched = true;
      card.matched = true;
      this.state.players.forEach((p) => {
        if (p.seat === seat) p.score += 1;
      });
      this.syncPublicState();
      if (this.memoryDeck.every((c) => c.matched)) {
        this.finishGame(this.findScoreWinner(false), 'All 12 pairs matched!');
        return;
      }
      this.scheduleBotIfNeeded();
    } else {
      this.syncPublicState();
      setTimeout(() => {
        first.revealed = false;
        card.revealed = false;
        this.syncPublicState();
        this.advanceTurn();
      }, 650);
    }
  }

  private getSeatScore(seat: number): number {
    let sc = 0;
    this.state.players.forEach((p) => {
      if (p.seat === seat) sc = p.score;
    });
    return sc;
  }

  private findScoreWinner(lowestWins: boolean): number {
    const seats = this.getActiveSeats();
    let bestSeat = seats[0] ?? 0;
    let bestScore = lowestWins ? Infinity : -Infinity;
    for (const s of seats) {
      const sc = this.getSeatScore(s);
      if ((lowestWins && sc < bestScore) || (!lowestWins && sc > bestScore)) {
        bestScore = sc;
        bestSeat = s;
      }
    }
    return bestSeat;
  }

  private peekNextSeat(steps: number): number {
    const seats = this.getActiveSeats();
    if (seats.length === 0) return 0;
    const idx = seats.indexOf(this.state.turnSeat);
    const nextIdx = (idx + this.direction * steps + seats.length * 10) % seats.length;
    return seats[nextIdx];
  }

  private advanceTurn(steps = 1): void {
    this.state.turnSeat = this.peekNextSeat(steps);
    this.scheduleBotIfNeeded();
  }

  private finishGame(winnerSeat: number, reason: string): void {
    this.state.status = 'gameover';
    const name = this.getPlayerName(winnerSeat);
    this.state.winner = name;
    this.state.players.forEach((p) => {
      if (p.seat === winnerSeat) p.score += 1;
    });
    this.pushChat('System', `${name} wins! ${reason}`);
  }

  private executeBotTurn(seat: number): void {
    const v = this.state.variant;
    const hand = this.hands[seat] || [];

    if (v === 'blackjack_21') {
      if (blackjackValue(hand) < 17) this.handleBlackjackHit(seat);
      else this.handleBlackjackStand(seat);
      return;
    }

    if (v === 'texas_holdem') {
      const score = evaluatePokerScore([...hand, ...this.tableCards]);
      if (score >= 1000) this.handlePokerAction(seat, 'bet', 25);
      else this.handlePokerAction(seat, 'check', 0);
      return;
    }

    if (v === 'memory_pairs') {
      const hidden = this.memoryDeck
        .filter((c) => !c.matched && !c.revealed)
        .map((c) => c.id);
      if (hidden.length > 0) {
        const pick = hidden[Math.floor(Math.random() * hidden.length)];
        this.handleMemoryFlip(seat, pick);
      }
      return;
    }

    if (v === 'go_fish') {
      if (hand.length === 0) {
        this.handleDrawCard(seat);
        return;
      }
      const others = this.getActiveSeats().filter((s) => s !== seat);
      const target = others[Math.floor(Math.random() * others.length)];
      const rank = hand[Math.floor(Math.random() * hand.length)].rank;
      this.handleGoFishAsk(seat, target, rank);
      return;
    }

    if (v === 'war') {
      this.handlePlayCard(seat, {});
      return;
    }

    if (v === 'bluff_bs') {
      const wanted = RANKS[this.bluffClaimRankIdx % RANKS.length];
      const truthful = hand.filter((c) => c.rank === wanted);
      if (truthful.length > 0) {
        this.handlePlayCard(seat, { cardIds: truthful.map((c) => c.id) });
      } else if (hand.length > 0) {
        this.handlePlayCard(seat, { cardIds: [hand[0].id] });
      }
      return;
    }

    if (v === 'gin_rummy') {
      if (this.calcGinDeadwood(hand) <= 10) {
        this.handleGinKnock(seat);
        return;
      }
      this.handleDrawCard(seat);
      const updated = this.hands[seat] || [];
      if (updated.length > 0) {
        updated.sort((a, b) => b.value - a.value);
        this.handlePlayCard(seat, { cardId: updated[0].id });
      }
      return;
    }

    if (v === 'spades' || v === 'hearts' || v === 'euchre') {
      if (hand.length === 0) return;
      const ledSuit = this.trickCards[0]?.card.suit;
      const legal = ledSuit
        ? hand.filter((c) => c.suit === ledSuit)
        : hand;
      const pool = legal.length > 0 ? legal : hand;
      pool.sort((a, b) => (v === 'hearts' ? a.value - b.value : b.value - a.value));
      this.handlePlayCard(seat, { cardId: pool[0].id });
      return;
    }

    // Crazy Eights / UNO bot
    const playable = hand.find(
      (c) =>
        !this.topCard ||
        c.rank === '8' ||
        c.suit === 'W' ||
        c.color === this.state.activeColor ||
        c.rank === this.topCard.rank,
    );
    if (playable) {
      const colors: Array<'red' | 'blue' | 'green' | 'yellow'> = ['red', 'blue', 'green', 'yellow'];
      this.handlePlayCard(seat, {
        cardId: playable.id,
        chosenColor: colors[Math.floor(Math.random() * colors.length)],
      });
    } else {
      this.handleDrawCard(seat);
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
    }, 700);
  }

  private spawnBot(): void {
    if (this.state.players.size >= this.maxClients) return;
    const seat = this.findNextSeat();
    const botId = `bot_${seat}_${Date.now().toString(36)}`;
    const bot = new RoomPlayerSchema();
    bot.sessionId = botId;
    bot.nickname = `Dealer Bot ${seat + 1}`;
    bot.color = SEAT_COLORS[seat % SEAT_COLORS.length];
    bot.seat = seat;
    bot.ready = true;
    bot.isBot = true;
    this.state.players.set(botId, bot);
    this.hands[seat] = [];

    this.pushChat('System', `${bot.nickname} sat down at seat ${seat + 1}.`);
    if (this.state.players.size >= this.getMinPlayers() && this.state.status === 'waiting') {
      this.state.status = 'playing';
      this.dealInitialHands();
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

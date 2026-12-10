import colyseus from 'colyseus';
import type { Client } from 'colyseus';
const { Room } = colyseus;
import { CITY_TILES, CityTile } from '@omniplay/shared';
import {
  CityTycoonState,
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

interface OwnedProperty {
  ownerSeat: number;
  level: number; // 0 = base lot, 1..4 = buildings/skyscrapers
}

const SEAT_COLORS = [
  '#10B981',
  '#3B82F6',
  '#F59E0B',
  '#EC4899',
  '#8B5CF6',
  '#EF4444',
];

const CHANCE_CARDS: Array<{
  text: string;
  cashDelta?: number;
  moveTo?: number;
  collectEach?: number;
  goToJail?: boolean;
}> = [
  { text: 'Municipal Innovation Grant! Collect $150.', cashDelta: 150 },
  { text: 'Express Transit Pass: Advance directly to Central Hub (+$200).', moveTo: 0 },
  { text: 'Street Festival Dividend: Collect $35 from every other player.', collectEach: 35 },
  { text: 'Infrastructure Assessment: Pay $90 city maintenance.', cashDelta: -90 },
  { text: 'Green Roof Rebate: Collect $100 from City Hall.', cashDelta: 100 },
  { text: 'Zoning Audit Detour: Head to City Detention for 2 turns.', goToJail: true },
  { text: 'Night Market Boom: Collect $120 in vendor fees.', cashDelta: 120 },
  { text: 'Storm Drain Repair: Pay $75.', cashDelta: -75 },
];

export class CityTycoonRoom extends Room<CityTycoonState> {
  private properties: Record<number, OwnedProperty> = {};
  private wallets: Record<number, number> = {};
  private positions: Record<number, number> = {};
  private jailTurns: Record<number, number> = {};
  private bankruptSeats = new Set<number>();
  private botTimer: ReturnType<typeof setTimeout> | null = null;
  private freeParkingPool = 100;

  onCreate(options: CreateOptions): void {
    this.setState(new CityTycoonState());
    this.state.roomCode =
      options.roomCode ||
      Math.random().toString(36).substring(2, 8).toUpperCase();
    this.state.gameId = options.gameId || 'sub-city-tycoon';
    this.state.variant = options.variant || 'sub_city_tycoon';
    this.maxClients = 6;

    this.initGame();

    this.onMessage('roll', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handleRoll(player.seat);
    });

    this.onMessage('pay_bail', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handlePayBail(player.seat);
    });

    this.onMessage('buy_property', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.handleBuyProperty(player.seat);
    });

    this.onMessage('pass_property', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      if (player.seat !== this.state.turnSeat || this.state.phase !== 'buy_or_pass') return;
      this.logEvent(`${player.nickname} passed on buying the property.`);
      this.state.phase = 'end_turn';
      this.scheduleBotIfNeeded();
    });

    this.onMessage('upgrade_property', (client, payload: { tileIndex?: number }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      const idx =
        payload?.tileIndex !== undefined
          ? Number(payload.tileIndex)
          : this.positions[player.seat];
      this.handleUpgradeProperty(player.seat, idx);
    });

    this.onMessage('end_turn', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      if (player.seat !== this.state.turnSeat) return;
      if (this.state.phase === 'buy_or_pass' || this.state.phase === 'end_turn') {
        this.advanceTurn();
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
      if (this.state.players.size >= 2) {
        this.state.status = 'playing';
      }
      this.logEvent('New Sub City Tycoon match started!');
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
    player.nickname = (options?.nickname || `Tycoon ${seat + 1}`).slice(0, 24);
    player.color = options?.color || SEAT_COLORS[seat % SEAT_COLORS.length];
    player.seat = seat;
    player.ready = true;
    player.isBot = false;
    this.state.players.set(client.sessionId, player);

    this.wallets[seat] = 1500;
    this.positions[seat] = 0;
    this.jailTurns[seat] = 0;
    this.syncJsonState();

    this.logEvent(`${player.nickname} entered Sub City with $1,500.`);
    if (this.state.players.size >= 2 && this.state.status === 'waiting') {
      this.state.status = 'playing';
      this.state.turnSeat = this.getActiveSeats()[0] ?? 0;
      this.scheduleBotIfNeeded();
    }
  }

  onLeave(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    if (player) {
      this.logEvent(`${player.nickname} left the city.`);
      this.releaseSeatProperties(player.seat);
      this.state.players.delete(client.sessionId);
      this.syncJsonState();
      if (this.state.status === 'playing') {
        this.checkWinner();
        if (this.state.status === 'playing' && this.state.turnSeat === player.seat) {
          this.advanceTurn();
        }
      }
    }
  }

  onDispose(): void {
    if (this.botTimer) clearTimeout(this.botTimer);
  }

  private initGame(): void {
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    this.properties = {};
    this.wallets = {};
    this.positions = {};
    this.jailTurns = {};
    this.bankruptSeats.clear();
    this.freeParkingPool = 100;

    this.state.players.forEach((p) => {
      this.wallets[p.seat] = 1500;
      this.positions[p.seat] = 0;
      this.jailTurns[p.seat] = 0;
    });

    this.state.dice1 = 0;
    this.state.dice2 = 0;
    this.state.phase = 'roll';
    this.state.winner = '';
    this.state.eventLog.clear();
    this.state.turnSeat = this.getActiveSeats()[0] ?? 0;
    this.state.status = this.state.players.size >= 2 ? 'playing' : 'waiting';
    this.syncJsonState();
  }

  private syncJsonState(): void {
    this.state.propertiesJson = JSON.stringify(this.properties);
    this.state.walletsJson = JSON.stringify(this.wallets);
    this.state.positionsJson = JSON.stringify(this.positions);
    this.state.jailJson = JSON.stringify(this.jailTurns);
  }

  private getActiveSeats(): number[] {
    const seats: number[] = [];
    this.state.players.forEach((p) => {
      if (!this.bankruptSeats.has(p.seat)) seats.push(p.seat);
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

  private findNextSeat(): number {
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.seat));
    for (let i = 0; i < 6; i++) {
      if (!used.has(i)) return i;
    }
    return this.state.players.size;
  }

  private findJailTileIndex(): number {
    const idx = CITY_TILES.findIndex((t) => t.kind === 'jail');
    return idx >= 0 ? idx : 6;
  }

  private handlePayBail(seat: number): void {
    if (this.state.status !== 'playing') return;
    if (seat !== this.state.turnSeat || this.state.phase !== 'roll') return;
    if ((this.jailTurns[seat] || 0) <= 0) return;
    if ((this.wallets[seat] || 0) < 50) return;

    this.wallets[seat] -= 50;
    this.freeParkingPool += 50;
    this.jailTurns[seat] = 0;
    this.logEvent(`${this.getPlayerName(seat)} paid $50 bail and left detention.`);
    this.syncJsonState();
  }

  private handleRoll(seat: number): void {
    if (this.state.status !== 'playing') return;
    if (seat !== this.state.turnSeat || this.state.phase !== 'roll') return;

    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    this.state.dice1 = d1;
    this.state.dice2 = d2;
    const total = d1 + d2;
    const name = this.getPlayerName(seat);

    // Handle jail state
    if ((this.jailTurns[seat] || 0) > 0) {
      if (d1 === d2) {
        this.jailTurns[seat] = 0;
        this.logEvent(`${name} rolled doubles (${d1}+${d2}) to break out of detention!`);
      } else {
        this.jailTurns[seat] -= 1;
        if (this.jailTurns[seat] > 0) {
          this.logEvent(`${name} rolled ${d1}+${d2} and stays in detention (${this.jailTurns[seat]} turn left).`);
          this.state.phase = 'end_turn';
          this.syncJsonState();
          this.scheduleBotIfNeeded();
          return;
        } else {
          this.wallets[seat] -= 50;
          this.freeParkingPool += 50;
          this.logEvent(`${name} paid $50 bail after serving time and moves ${total}.`);
        }
      }
    }

    const tileCount = CITY_TILES.length;
    const oldPos = this.positions[seat] || 0;
    const newPos = (oldPos + total) % tileCount;
    if (oldPos + total >= tileCount) {
      this.wallets[seat] = (this.wallets[seat] || 0) + 200;
      this.logEvent(`${name} passed Central Hub and collected $200!`);
    }
    this.positions[seat] = newPos;
    const tile = CITY_TILES[newPos];
    this.resolveTileLanding(seat, tile);
    this.syncJsonState();
    this.checkWinner();
    if (this.state.status === 'playing') {
      this.scheduleBotIfNeeded();
    }
  }

  private resolveTileLanding(seat: number, tile: CityTile): void {
    const name = this.getPlayerName(seat);

    if (tile.kind === 'start') {
      this.logEvent(`${name} landed on ${tile.name}.`);
      this.state.phase = 'end_turn';
      return;
    }

    if (tile.kind === 'free_parking') {
      const bonus = this.freeParkingPool;
      this.wallets[seat] += bonus;
      this.freeParkingPool = 100;
      this.logEvent(`${name} landed on ${tile.name} and collected $${bonus}!`);
      this.state.phase = 'end_turn';
      return;
    }

    if (tile.kind === 'tax') {
      const tax = tile.taxAmount || 100;
      this.chargePlayer(seat, tax, null, `${tile.name} ($${tax})`);
      this.freeParkingPool += tax;
      this.state.phase = 'end_turn';
      return;
    }

    if (tile.kind === 'jail') {
      const firstJail = this.findJailTileIndex();
      if (tile.index !== firstJail || tile.id.includes('detention') || tile.id.includes('go')) {
        this.positions[seat] = firstJail;
        this.jailTurns[seat] = 2;
        this.logEvent(`${name} was sent to Detention for 2 turns!`);
      } else {
        this.logEvent(`${name} is just visiting ${tile.name}.`);
      }
      this.state.phase = 'end_turn';
      return;
    }

    if (tile.kind === 'chance') {
      const card = CHANCE_CARDS[Math.floor(Math.random() * CHANCE_CARDS.length)];
      this.logEvent(`City Dispatch (${name}): ${card.text}`);
      if (card.cashDelta) {
        if (card.cashDelta > 0) {
          this.wallets[seat] += card.cashDelta;
        } else {
          this.chargePlayer(seat, -card.cashDelta, null, 'City Dispatch fee');
        }
      }
      if (card.moveTo !== undefined) {
        this.positions[seat] = card.moveTo;
        if (card.moveTo === 0) this.wallets[seat] += 200;
      }
      if (card.collectEach) {
        for (const other of this.getActiveSeats()) {
          if (other === seat) continue;
          const amt = Math.min(card.collectEach, Math.max(0, this.wallets[other] || 0));
          this.wallets[other] -= amt;
          this.wallets[seat] += amt;
        }
      }
      if (card.goToJail) {
        this.positions[seat] = this.findJailTileIndex();
        this.jailTurns[seat] = 2;
      }
      this.state.phase = 'end_turn';
      return;
    }

    if (tile.kind === 'property') {
      const owned = this.properties[tile.index];
      if (!owned) {
        const price = tile.price || 100;
        if ((this.wallets[seat] || 0) >= price) {
          this.logEvent(`${name} landed on ${tile.name} (available for $${price}).`);
          this.state.phase = 'buy_or_pass';
        } else {
          this.logEvent(`${name} landed on ${tile.name} but lacks $${price}.`);
          this.state.phase = 'end_turn';
        }
        return;
      }
      if (owned.ownerSeat === seat) {
        this.logEvent(`${name} visited their own block: ${tile.name} (Lv.${owned.level}).`);
        this.state.phase = 'end_turn';
        return;
      }
      // Pay rent
      const rent = this.calculateRent(tile, owned);
      this.chargePlayer(
        seat,
        rent,
        owned.ownerSeat,
        `rent at ${tile.name} ($${rent})`,
      );
      this.state.phase = 'end_turn';
    }
  }

  private calculateRent(tile: CityTile, owned: OwnedProperty): number {
    const base = tile.baseRent || 20;
    let rent = Math.round(base * (1 + owned.level * 1.25));
    if (tile.colorGroup) {
      const groupTiles = CITY_TILES.filter((t) => t.colorGroup === tile.colorGroup);
      const hasMonopoly = groupTiles.every(
        (t) => this.properties[t.index]?.ownerSeat === owned.ownerSeat,
      );
      if (hasMonopoly) rent = Math.round(rent * 1.5);
    }
    return rent;
  }

  private chargePlayer(
    seat: number,
    amount: number,
    creditorSeat: number | null,
    reason: string,
  ): void {
    const name = this.getPlayerName(seat);
    this.wallets[seat] = (this.wallets[seat] || 0) - amount;
    if (creditorSeat !== null) {
      this.wallets[creditorSeat] = (this.wallets[creditorSeat] || 0) + amount;
      this.logEvent(`${name} paid ${this.getPlayerName(creditorSeat)} ${reason}.`);
    } else {
      this.logEvent(`${name} paid ${reason}.`);
    }

    if (this.wallets[seat] < 0) {
      this.bankruptSeats.add(seat);
      this.wallets[seat] = 0;
      this.releaseSeatProperties(seat);
      this.logEvent(`${name} went bankrupt and exited Sub City!`);
    }
  }

  private releaseSeatProperties(seat: number): void {
    for (const key of Object.keys(this.properties)) {
      const idx = Number(key);
      if (this.properties[idx]?.ownerSeat === seat) {
        delete this.properties[idx];
      }
    }
  }

  private handleBuyProperty(seat: number): void {
    if (this.state.status !== 'playing') return;
    if (seat !== this.state.turnSeat || this.state.phase !== 'buy_or_pass') return;
    const tileIdx = this.positions[seat];
    const tile = CITY_TILES[tileIdx];
    if (!tile || tile.kind !== 'property' || this.properties[tileIdx]) return;
    const price = tile.price || 100;
    if ((this.wallets[seat] || 0) < price) return;

    this.wallets[seat] -= price;
    this.properties[tileIdx] = { ownerSeat: seat, level: 0 };
    this.state.phase = 'end_turn';
    this.logEvent(`${this.getPlayerName(seat)} bought ${tile.name} for $${price}!`);
    this.syncJsonState();
    this.scheduleBotIfNeeded();
  }

  private handleUpgradeProperty(seat: number, tileIndex: number): void {
    if (this.state.status !== 'playing' || seat !== this.state.turnSeat) return;
    const owned = this.properties[tileIndex];
    const tile = CITY_TILES[tileIndex];
    if (!owned || !tile || owned.ownerSeat !== seat || owned.level >= 4) return;
    const cost = tile.upgradeCost || 60;
    if ((this.wallets[seat] || 0) < cost) return;

    this.wallets[seat] -= cost;
    owned.level += 1;
    this.logEvent(
      `${this.getPlayerName(seat)} upgraded ${tile.name} to Lv.${owned.level} for $${cost}!`,
    );
    this.syncJsonState();
  }

  private checkWinner(): void {
    const alive = this.getActiveSeats();
    if (alive.length === 1 && this.state.players.size >= 2) {
      const winSeat = alive[0];
      this.state.status = 'gameover';
      this.state.phase = 'gameover';
      const winName = this.getPlayerName(winSeat);
      this.state.winner = winName;
      this.state.players.forEach((p) => {
        if (p.seat === winSeat) p.score += 1;
      });
      this.logEvent(`${winName} is the Sub City Tycoon Champion!`);
    }
  }

  private advanceTurn(): void {
    const alive = this.getActiveSeats();
    if (alive.length <= 1) {
      this.checkWinner();
      return;
    }
    const idx = alive.indexOf(this.state.turnSeat);
    this.state.turnSeat = alive[(idx + 1) % alive.length];
    this.state.phase = 'roll';
    this.scheduleBotIfNeeded();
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
      const seat = this.state.turnSeat;
      if (this.state.phase === 'roll') {
        if ((this.jailTurns[seat] || 0) > 0 && (this.wallets[seat] || 0) >= 350) {
          this.handlePayBail(seat);
        }
        this.handleRoll(seat);
      } else if (this.state.phase === 'buy_or_pass') {
        const tile = CITY_TILES[this.positions[seat]];
        const price = tile?.price || 100;
        if ((this.wallets[seat] || 0) - price >= 180) {
          this.handleBuyProperty(seat);
        } else {
          this.state.phase = 'end_turn';
          this.scheduleBotIfNeeded();
        }
      } else if (this.state.phase === 'end_turn') {
        // Opportunistic upgrade
        if ((this.wallets[seat] || 0) >= 450) {
          for (const [k, prop] of Object.entries(this.properties)) {
            if (prop.ownerSeat === seat && prop.level < 3) {
              const tile = CITY_TILES[Number(k)];
              if (tile && (this.wallets[seat] || 0) - (tile.upgradeCost || 60) >= 300) {
                this.handleUpgradeProperty(seat, Number(k));
                break;
              }
            }
          }
        }
        this.advanceTurn();
      }
    }, 750);
  }

  private spawnBot(): void {
    if (this.state.players.size >= 6) return;
    const seat = this.findNextSeat();
    const botId = `bot_${seat}_${Date.now().toString(36)}`;
    const bot = new RoomPlayerSchema();
    bot.sessionId = botId;
    bot.nickname = `Tycoon Bot ${seat + 1}`;
    bot.color = SEAT_COLORS[seat % SEAT_COLORS.length];
    bot.seat = seat;
    bot.ready = true;
    bot.isBot = true;
    this.state.players.set(botId, bot);

    this.wallets[seat] = 1500;
    this.positions[seat] = 0;
    this.jailTurns[seat] = 0;
    this.syncJsonState();

    this.logEvent(`${bot.nickname} joined the Sub City board.`);
    if (this.state.players.size >= 2 && this.state.status === 'waiting') {
      this.state.status = 'playing';
      this.state.turnSeat = this.getActiveSeats()[0] ?? 0;
    }
    this.scheduleBotIfNeeded();
  }

  private logEvent(text: string): void {
    this.state.eventLog.push(text);
    if (this.state.eventLog.length > 40) {
      this.state.eventLog.shift();
    }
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

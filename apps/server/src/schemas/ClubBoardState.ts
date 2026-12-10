import { Schema, type, MapSchema, ArraySchema } from '@colyseus/schema';

export class ChatMsgSchema extends Schema {
  @type('string') id = '';
  @type('string') sender = '';
  @type('string') text = '';
  @type('number') timestamp = 0;
}

export class RoomPlayerSchema extends Schema {
  @type('string') sessionId = '';
  @type('string') nickname = 'Player';
  @type('string') color = '#38BDF8';
  @type('boolean') ready = false;
  @type('number') score = 0;
  @type('boolean') isBot = false;
  @type('number') seat = 0;
}

export class ChessRoomState extends Schema {
  @type('string') roomCode = '';
  @type('string') gameId = 'classic-chess';
  @type('string') variant = 'standard';
  @type('string') boardJson = '[]';
  @type('string') turn = 'w';
  @type('string') status = 'waiting';
  @type('string') winner = '';
  @type('number') whiteTimeSec = 600;
  @type('number') blackTimeSec = 600;
  @type('string') lastMove = '';
  @type(['string']) moveHistory = new ArraySchema<string>();
  @type({ map: RoomPlayerSchema }) players = new MapSchema<RoomPlayerSchema>();
  @type([ChatMsgSchema]) chat = new ArraySchema<ChatMsgSchema>();
}

export class LudoRoomState extends Schema {
  @type('string') roomCode = '';
  @type('string') gameId = 'ludo-classic';
  @type('string') variant = 'ludo_4p';
  @type('number') playerCount = 4;
  @type('number') turnSeat = 0;
  @type('number') diceValue = 0;
  @type('boolean') canRoll = true;
  @type('string') status = 'waiting';
  @type('string') winner = '';
  @type('string') tokensJson = '[]';
  @type({ map: RoomPlayerSchema }) players = new MapSchema<RoomPlayerSchema>();
  @type([ChatMsgSchema]) chat = new ArraySchema<ChatMsgSchema>();
}

export class CityTycoonState extends Schema {
  @type('string') roomCode = '';
  @type('string') gameId = 'sub-city-tycoon';
  @type('string') variant = 'sub_city_tycoon';
  @type('number') turnSeat = 0;
  @type('number') dice1 = 0;
  @type('number') dice2 = 0;
  @type('string') phase = 'roll'; // 'roll' | 'buy_or_pass' | 'end_turn' | 'gameover'
  @type('string') status = 'waiting';
  @type('string') winner = '';
  @type('string') propertiesJson = '{}';
  @type('string') walletsJson = '{}';
  @type('string') positionsJson = '{}';
  @type('string') jailJson = '{}';
  @type(['string']) eventLog = new ArraySchema<string>();
  @type({ map: RoomPlayerSchema }) players = new MapSchema<RoomPlayerSchema>();
  @type([ChatMsgSchema]) chat = new ArraySchema<ChatMsgSchema>();
}

export class StrategyGridState extends Schema {
  @type('string') roomCode = '';
  @type('string') gameId = 'reversi-othello';
  @type('string') variant = 'reversi';
  @type('number') rows = 8;
  @type('number') cols = 8;
  @type('string') gridJson = '[]';
  @type('number') turnSeat = 0;
  @type('string') scoresJson = '{}';
  @type('string') status = 'waiting';
  @type('string') winner = '';
  @type('string') lastCell = '';
  @type({ map: RoomPlayerSchema }) players = new MapSchema<RoomPlayerSchema>();
  @type([ChatMsgSchema]) chat = new ArraySchema<ChatMsgSchema>();
}

export class CardTableState extends Schema {
  @type('string') roomCode = '';
  @type('string') gameId = 'uno-crazy-eights';
  @type('string') variant = 'crazy_eights';
  @type('number') turnSeat = 0;
  @type('string') topCardJson = '{}';
  @type('number') deckCount = 0;
  @type('number') pot = 0;
  @type('number') roundNumber = 1;
  @type('string') status = 'waiting';
  @type('string') winner = '';
  @type('string') tableCardsJson = '[]';
  @type('string') handCountsJson = '{}';
  @type('string') activeColor = '';
  @type({ map: RoomPlayerSchema }) players = new MapSchema<RoomPlayerSchema>();
  @type([ChatMsgSchema]) chat = new ArraySchema<ChatMsgSchema>();
}

export class BattleshipState extends Schema {
  @type('string') roomCode = '';
  @type('string') gameId = 'battleship';
  @type('string') variant = 'classic_10x10';
  @type('string') phase = 'setup'; // 'setup' | 'battle' | 'gameover'
  @type('number') turnSeat = 0;
  @type('string') status = 'waiting';
  @type('string') winner = '';
  @type('string') p1BoardJson = '[]';
  @type('string') p2BoardJson = '[]';
  @type('number') p1Hits = 0;
  @type('number') p2Hits = 0;
  @type('string') secretCodeJson = '[]';
  @type('string') guessHistoryJson = '[]';
  @type({ map: RoomPlayerSchema }) players = new MapSchema<RoomPlayerSchema>();
  @type([ChatMsgSchema]) chat = new ArraySchema<ChatMsgSchema>();
}

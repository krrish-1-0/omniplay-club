import { Schema, type, MapSchema, ArraySchema } from '@colyseus/schema';

export class ArcadeChatSchema extends Schema {
  @type('string') id: string = '';
  @type('string') sender: string = '';
  @type('string') text: string = '';
  @type('number') timestamp: number = 0;
}

export class ArcadePlayerSchema extends Schema {
  @type('string') sessionId: string = '';
  @type('string') nickname: string = 'Player';
  @type('string') color: string = '#6366f1';
  @type('boolean') ready: boolean = false;
  @type('number') score: number = 0;
  @type('boolean') isBot: boolean = false;
  @type('number') seat: number = 0;
  @type('number') x: number = 0;
  @type('number') y: number = 0;
  @type('number') vx: number = 0;
  @type('number') vy: number = 0;
}

export class TabletopClassicState extends Schema {
  @type('string') roomCode: string = '';
  @type('string') gameId: string = 'mancala';
  @type('string') variant: string = 'mancala';
  @type('number') turnSeat: number = 0;
  @type('string') boardJson: string = '{}';
  @type('string') scoresJson: string = '{}';
  @type('string') status: string = 'waiting';
  @type('string') winner: string = '';
  @type({ map: ArcadePlayerSchema }) players = new MapSchema<ArcadePlayerSchema>();
  @type([ArcadeChatSchema]) chat = new ArraySchema<ArcadeChatSchema>();
}

export class WordTriviaState extends Schema {
  @type('string') roomCode: string = '';
  @type('string') gameId: string = 'wordle-duel';
  @type('string') variant: string = 'wordle_duel';
  @type('string') phase: string = 'playing';
  @type('number') timerSec: number = 60;
  @type('number') roundNumber: number = 1;
  @type('string') promptText: string = '';
  @type('string') maskedWord: string = '';
  @type('string') choicesJson: string = '[]';
  @type('string') canvasStrokesJson: string = '[]';
  @type('string') submissionsJson: string = '{}';
  @type('string') status: string = 'waiting';
  @type('string') winner: string = '';
  @type({ map: ArcadePlayerSchema }) players = new MapSchema<ArcadePlayerSchema>();
  @type([ArcadeChatSchema]) chat = new ArraySchema<ArcadeChatSchema>();
}

export class PuzzleRaceState extends Schema {
  @type('string') roomCode: string = '';
  @type('string') gameId: string = '2048-battle';
  @type('string') variant: string = 'battle_2048';
  @type('number') seed: number = 1;
  @type('number') timerSec: number = 180;
  @type('string') phase: string = 'playing';
  @type('string') boardsJson: string = '{}';
  @type('string') progressJson: string = '{}';
  @type('string') status: string = 'waiting';
  @type('string') winner: string = '';
  @type({ map: ArcadePlayerSchema }) players = new MapSchema<ArcadePlayerSchema>();
  @type([ArcadeChatSchema]) chat = new ArraySchema<ArcadeChatSchema>();
}

export class Arcade2DState extends Schema {
  @type('string') roomCode: string = '';
  @type('string') gameId: string = 'air-hockey';
  @type('string') variant: string = 'air_hockey';
  @type('number') width: number = 800;
  @type('number') height: number = 500;
  @type('number') timerSec: number = 120;
  @type('string') phase: string = 'playing';
  @type('number') scoreLeft: number = 0;
  @type('number') scoreRight: number = 0;
  @type('number') ballX: number = 400;
  @type('number') ballY: number = 250;
  @type('number') ballVx: number = 0;
  @type('number') ballVy: number = 0;
  @type('string') entitiesJson: string = '{}';
  @type('string') status: string = 'waiting';
  @type('string') winner: string = '';
  @type({ map: ArcadePlayerSchema }) players = new MapSchema<ArcadePlayerSchema>();
  @type([ArcadeChatSchema]) chat = new ArraySchema<ArcadeChatSchema>();
}

import http from 'node:http';
import express from 'express';
import cors from 'cors';
import colyseus from 'colyseus';
const { Server, matchMaker } = colyseus;
import { WebSocketTransport } from '@colyseus/ws-transport';
import {
  CATEGORIES,
  GAMES_CATALOG,
  EXTERNAL_MULTIPLAYER_GAMES,
} from '@omniplay/shared';

import { ChessRoom } from './rooms/ChessRoom.js';
import { LudoRoom } from './rooms/LudoRoom.js';
import { CityTycoonRoom } from './rooms/CityTycoonRoom.js';
import { StrategyGridRoom } from './rooms/StrategyGridRoom.js';
import { CardTableRoom } from './rooms/CardTableRoom.js';
import { BattleshipRoom } from './rooms/BattleshipRoom.js';
import { TabletopClassicRoom } from './rooms/TabletopClassicRoom.js';
import { WordTriviaRoom } from './rooms/WordTriviaRoom.js';
import { PuzzleRaceRoom } from './rooms/PuzzleRaceRoom.js';
import { Arcade2DRoom } from './rooms/Arcade2DRoom.js';

const PORT = Number(process.env.PORT || 2567);

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'omniplay-club-server',
    uptimeSec: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/games', (_req, res) => {
  res.json({
    CATEGORIES,
    GAMES_CATALOG,
    EXTERNAL_MULTIPLAYER_GAMES,
    categories: CATEGORIES,
    games: GAMES_CATALOG,
    externalGames: EXTERNAL_MULTIPLAYER_GAMES,
  });
});

app.get('/api/stats', async (_req, res) => {
  try {
    const rooms = await matchMaker.query({});
    const activePlayers = rooms.reduce((sum, r) => sum + (r.clients || 0), 0);
    res.json({
      activeRooms: rooms.length,
      activePlayers,
      totalGames: GAMES_CATALOG.length,
      totalExternalGames: EXTERNAL_MULTIPLAYER_GAMES.length,
      engines: 10,
      uptimeSec: Math.floor(process.uptime()),
    });
  } catch (err) {
    res.status(500).json({
      error: 'Failed to query server stats',
      details: err instanceof Error ? err.message : String(err),
    });
  }
});

const httpServer = http.createServer(app);

const gameServer = new Server({
  transport: new WebSocketTransport({
    server: httpServer,
  }),
});

gameServer.define('chess', ChessRoom).filterBy(['roomCode', 'gameId']);
gameServer.define('ludo', LudoRoom).filterBy(['roomCode', 'gameId']);
gameServer.define('city_tycoon', CityTycoonRoom).filterBy(['roomCode', 'gameId']);
gameServer.define('strategy_grid', StrategyGridRoom).filterBy(['roomCode', 'gameId']);
gameServer.define('card_table', CardTableRoom).filterBy(['roomCode', 'gameId']);
gameServer.define('battleship', BattleshipRoom).filterBy(['roomCode', 'gameId']);
gameServer.define('tabletop_classic', TabletopClassicRoom).filterBy(['roomCode', 'gameId']);
gameServer.define('word_trivia', WordTriviaRoom).filterBy(['roomCode', 'gameId']);
gameServer.define('puzzle_race', PuzzleRaceRoom).filterBy(['roomCode', 'gameId']);
gameServer.define('arcade_2d', Arcade2DRoom).filterBy(['roomCode', 'gameId']);

gameServer.listen(PORT).then(() => {
  console.log(`[OmniPlay Club] Colyseus + Express server listening on http://localhost:${PORT}`);
});

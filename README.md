# OmniPlay Club — 100 Real-World Multiplayer Games

A fast, distraction-free, zero-3D-bloat multiplayer tabletop, board, card, word, puzzle, and 2D arcade club where friends create a private 4-character room (`?game=...&room=XXXX`) and play together in real time with zero lag and zero noise.

## Quick Start (Local)

```bash
cd omniplay-club
npm install
npm run dev
```

- **Colyseus Server**: `http://localhost:2567` (`/api/health`, `/api/games`, `/api/stats`)
- **React + Vite Web App**: `http://localhost:5173`

## Production Deployment: Vercel (Frontend) + Railway / Render / Fly.io (Colyseus WebSocket Server)

Because Vercel hosts static/serverless frontends and does not run persistent stateful WebSocket game rooms, deploy the **Colyseus Server** (`apps/server`) to a long-lived Node host (Railway, Render, or Fly.io) and deploy the **React + Vite Web App** (`apps/web`) to Vercel.

### Step 1: Deploy the Colyseus WebSocket Server (`apps/server`)

Pick one of the following hosts:

#### Option A: Railway
1. Create a new Railway project from this repository.
2. Set the **Root Directory** to the monorepo root (so `@omniplay/shared` resolves via npm workspaces).
3. Set **Build Command**: `npm install`
4. Set **Start Command**: `npm run start:server`
5. Railway automatically injects `PORT`; verify `/api/health` returns `200 OK` once live, and copy your public domain (e.g. `omniplay-server.up.railway.app`).

#### Option B: Render
1. Create a new **Web Service** on Render connected to this repository.
2. Set **Runtime** to `Node`, **Build Command** to `npm install`, and **Start Command** to `npm run start:server`.
3. Set **Health Check Path** to `/api/health`.
4. Copy your Render service hostname (e.g. `omniplay-server.onrender.com`).

#### Option C: Fly.io
1. From the monorepo root, run `fly launch --no-deploy` (using Node 22 or a multi-stage Dockerfile that installs workspaces and runs `npm run start:server`).
2. Ensure internal port matches `2567` (or `PORT` env var) with HTTP/WebSocket service enabled.
3. Run `fly deploy` and note your `https://<app-name>.fly.dev` URL.

### Step 2: Deploy the Frontend to Vercel (`apps/web`)

1. Import the repository into [Vercel](https://vercel.com/new).
2. Configure **Project Settings**:
   - **Option 1 (Recommended — Monorepo Root):** Leave Root Directory as `.` (uses root `vercel.json`, which runs `npm run build --workspace=@omniplay/web` and outputs `apps/web/dist`).
   - **Option 2 (`apps/web` Root):** Set **Root Directory** to `apps/web` (uses `apps/web/vercel.json`, which runs `npm run build` and outputs `dist`).
3. Add the **Environment Variable** in Vercel Project Settings:
   - `VITE_COLYSEUS_URL` = `wss://<your-colyseus-server-domain>` (for example, `wss://omniplay-server.up.railway.app`). Use `wss://` (secure WebSocket) in production so HTTPS Vercel pages connect without mixed-content blocks.
4. Deploy! Both `vercel.json` and `apps/web/vercel.json` include SPA rewrites (`/(.*) -> /index.html`) so direct `?game=...&room=XXXX` invite links load cleanly in production, plus immutable cache headers for `/assets/*`.

## Production Docker Compose

```bash
docker compose up --build
```

## Features

- **100 Real-World Categorized Games** across 8 categories:
  1. **Chess** (Classic, 4-Player Cross Chess, 3-Player Hex Chess, Chess960, Bullet/Blitz/Rapid, King of the Hill, Three-Check, Atomic Chess, etc.)
  2. **Board & Tabletop** (Classic 4P Ludo, Mega 6P/8P Ludo, Snakes & Ladders, **Sub City Tycoon**, Mancala, Dots & Boxes, Backgammon, Chinese Checkers, Carrom 2D, etc.)
  3. **Abstract Strategy** (Checkers, Draughts, Connect Four, Gomoku, Reversi/Othello, Go 9×9 & 13×13, Battleship, Hex, Pente, Nine Men's Morris, etc.)
  4. **Card Table** (UNO/Crazy Eights, Blackjack 21, Texas Hold'em, Gin Rummy, Spades, Hearts, War, Go Fish, Bluff/BS, Memory Pairs, etc.)
  5. **Word & Trivia** (Wordle Duel, Hangman, Boggle, Codenames, Trivia Showdown, Geography Capitals, Math Blitz, Typing Race, Anagram Sprint, etc.)
  6. **Puzzle Race** (2048 Battle, Sudoku Duel, Minesweeper Versus, 15-Puzzle Race, Lights Out, Simon Sequence, Color Flood, Tower of Hanoi, etc.)
  7. **Party & Social** (Draw & Guess, Fib Finder, Mastermind, Spy Words, etc.)
  8. **2D Arcade** (Air Hockey, Neon Pong, 8-Ball Pool 2D, Table Tennis, Air Soccer, Snake Battle, Light-Cycles 2D, Tank Duel 2D, Sumo Push, Penalty Shootout, etc.)
- **Distraction-Free Private Rooms**: 4-character room codes, one-click invite links, `2P/3P/Group` live connection pill, collapsed-by-default chat drawer with unread badge and 1-tap quick reactions, instant **Add AI Bot**, **Rematch**, and synchronized **Switch Game** for the whole room.
- **GitHub & Web Multiplayer Hub**: 15 verified external open-source & free friend-room platforms (`Lichess`, `Colonist.io`, `Codenames.game`, `Skribbl.io`, `Gartic Phone`, `PlayingCards.io`, `Poker Now`, `Hanab Live`, `Jstris`, `TETR.IO`, `OpenFront.io`, `Suroi.io`, `Scribble.rs`, `18xx.Games`, `Board Game Arena`).

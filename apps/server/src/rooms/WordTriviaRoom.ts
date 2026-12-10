import colyseus from 'colyseus';
import type { Client } from 'colyseus';
const { Room } = colyseus;
import {
  WORDLE_WORDS,
  HANGMAN_WORDS,
  TRIVIA_QUESTIONS,
  CODENAMES_WORDS,
  DRAW_PROMPTS,
  type TriviaQuestion,
} from '@omniplay/shared';
import {
  WordTriviaState,
  ArcadePlayerSchema,
  ArcadeChatSchema,
} from '../schemas/ClubArcadeState.js';

interface JoinOptions {
  nickname?: string;
  color?: string;
  roomCode?: string;
  gameId?: string;
  variant?: string;
}

const SEAT_COLORS = ['#6366f1', '#ec4899', '#10b981', '#f59e0b', '#06b6d4', '#8b5cf6', '#ef4444', '#14b8a6'];

const TYPING_SENTENCES: string[] = [
  'The quick brown fox jumps over the lazy dog near the sunlit river bank.',
  'Precision and steady rhythm beat frantic keystrokes in every typing race.',
  'Starlight glimmers across the quiet harbor while distant ships chart their course.',
  'Great tabletop games bring friends together around strategy, laughter, and friendly rivalry.',
  'Clean code reads like well-written prose and runs with effortless clarity.',
  'A calm compass guides travelers through misty valleys and winding mountain trails.',
];

const FIB_PROMPTS: Array<{ prompt: string; truth: string }> = [
  { prompt: 'What is a group of flamingos officially called?', truth: 'A flamboyance' },
  { prompt: 'Which country invented the game of Snakes and Ladders?', truth: 'India' },
  { prompt: 'What is the only planet in our solar system that spins clockwise?', truth: 'Venus' },
  { prompt: 'What was the original name of the search engine Google?', truth: 'BackRub' },
  { prompt: 'How many hearts does an octopus have?', truth: 'Three' },
  { prompt: 'What is the national animal of Scotland?', truth: 'Unicorn' },
  { prompt: 'Which fruit floats in water because 25% of its volume is air?', truth: 'Apple' },
  { prompt: 'What is the shortest war in recorded history (38 minutes)?', truth: 'Anglo-Zanzibar War' },
];

const BOGGLE_DICE = [
  'AAEEGN', 'ABBJOO', 'ACHOPS', 'AFFKPS',
  'AOOTTW', 'CIMOTU', 'DEILRX', 'DELRVY',
  'DISTTY', 'EEGHNW', 'EEINSU', 'EHRTVW',
  'EIOSST', 'ELRTTY', 'HIMNQU', 'HLNNRZ',
];

interface DrawStroke {
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

interface CodenamesCard {
  word: string;
  team: 'red' | 'blue' | 'neutral' | 'assassin';
  revealed: boolean;
}

export class WordTriviaRoom extends Room<WordTriviaState> {
  maxClients = 8;
  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private secretAnswer: string = '';
  private currentTrivia: TriviaQuestion | null = null;
  private usedIndices = new Set<number>();
  private strokes: DrawStroke[] = [];
  private submissions: Record<string, unknown> = {};
  private boggleGrid: string[] = [];
  private codenamesCards: CodenamesCard[] = [];
  private codenamesTurn: 'red' | 'blue' = 'red';
  private codenamesClue: { word: string; count: number; team: string } | null = null;
  private hangmanGuessed: string[] = [];
  private hangmanWrong: number = 0;
  private drawerSessionId: string = '';
  private fibStage: 'write' | 'vote' = 'write';
  private fibTruth: string = '';
  private fibOptions: Array<{ id: string; text: string; authorId: string }> = [];
  private maxRounds: number = 5;

  onCreate(options: JoinOptions) {
    this.setState(new WordTriviaState());
    this.state.roomCode = (options.roomCode || 'CLUB').toUpperCase();
    this.state.gameId = options.gameId || 'wordle-duel';
    this.state.variant = this.normalizeVariant(options.variant || options.gameId || 'wordle_duel');
    this.state.status = 'waiting';
    this.state.phase = 'playing';
    this.state.roundNumber = 1;

    this.maxRounds = this.getMaxRounds();
    this.registerMessages();
    this.tickHandle = setInterval(() => this.onTick(), 1000);
  }

  private normalizeVariant(raw: string): string {
    const v = raw.toLowerCase().replace(/-/g, '_');
    if (v.includes('wordle')) return 'wordle_duel';
    if (v.includes('hangman')) return 'hangman';
    if (v.includes('boggle')) return 'boggle';
    if (v.includes('codenames')) return 'codenames';
    if (v.includes('geography')) return 'trivia_geography';
    if (v.includes('trivia')) return 'trivia_general';
    if (v.includes('math')) return 'math_blitz';
    if (v.includes('typing')) return 'typing_race';
    if (v.includes('anagram')) return 'anagram_sprint';
    if (v.includes('draw')) return 'draw_and_guess';
    if (v.includes('fib') || v.includes('two_truths')) return 'fib_finder';
    if (v.includes('word_chain')) return 'word_chain';
    if (v.includes('spelling')) return 'spelling_bee';
    if (v.includes('category') || v.includes('bomb') || v.includes('majority') || v.includes('undercover')) {
      return 'trivia_general';
    }
    return 'wordle_duel';
  }

  private getMaxRounds(): number {
    switch (this.state.variant) {
      case 'wordle_duel': return 3;
      case 'hangman': return 4;
      case 'boggle': return 2;
      case 'codenames': return 1;
      case 'trivia_general':
      case 'trivia_geography': return 8;
      case 'math_blitz': return 10;
      case 'typing_race': return 3;
      case 'anagram_sprint': return 6;
      case 'draw_and_guess': return 4;
      case 'fib_finder': return 4;
      default: return 5;
    }
  }

  onJoin(client: Client, options: JoinOptions) {
    const seat = this.nextFreeSeat();
    const player = new ArcadePlayerSchema();
    player.sessionId = client.sessionId;
    player.nickname = (options.nickname || `Player ${seat + 1}`).slice(0, 20);
    player.color = options.color || SEAT_COLORS[seat % SEAT_COLORS.length];
    player.seat = seat;
    player.ready = true;
    player.score = 0;
    player.isBot = false;

    this.state.players.set(client.sessionId, player);
    this.addChat('System', `${player.nickname} joined.`);

    if (this.state.status === 'waiting') {
      this.startMatch();
    } else if (this.state.variant === 'draw_and_guess' && !this.drawerSessionId) {
      this.drawerSessionId = client.sessionId;
    }
  }

  onLeave(client: Client) {
    const p = this.state.players.get(client.sessionId);
    if (p) {
      this.addChat('System', `${p.nickname} left.`);
      this.state.players.delete(client.sessionId);
    }
    if (this.state.players.size === 0) {
      this.state.status = 'waiting';
    }
  }

  onDispose() {
    if (this.tickHandle) clearInterval(this.tickHandle);
  }

  private nextFreeSeat(): number {
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.seat));
    for (let i = 0; i < this.maxClients; i++) {
      if (!used.has(i)) return i;
    }
    return this.state.players.size;
  }

  private addChat(sender: string, text: string) {
    const clean = text.trim().slice(0, 240);
    if (!clean) return;
    const msg = new ArcadeChatSchema();
    msg.id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    msg.sender = sender;
    msg.text = clean;
    msg.timestamp = Date.now();
    this.state.chat.push(msg);
    while (this.state.chat.length > 60) this.state.chat.shift();
  }

  private registerMessages() {
    this.onMessage('chat', (client, payload: { text?: string }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || !payload?.text) return;
      const text = String(payload.text).trim();
      // In Draw & Guess, chat doubles as guessing!
      if (
        this.state.status === 'playing' &&
        this.state.phase === 'playing' &&
        this.state.variant === 'draw_and_guess' &&
        client.sessionId !== this.drawerSessionId
      ) {
        if (text.toLowerCase() === this.secretAnswer.toLowerCase()) {
          this.handleDrawCorrectGuess(p);
          return;
        }
      }
      this.addChat(p.nickname, text);
    });

    this.onMessage('add_bot', () => {
      if (this.state.players.size >= this.maxClients) return;
      const seat = this.nextFreeSeat();
      const botId = `bot_${seat}_${Date.now().toString(36)}`;
      const bot = new ArcadePlayerSchema();
      bot.sessionId = botId;
      bot.nickname = `Trivia Bot ${seat + 1}`;
      bot.color = SEAT_COLORS[seat % SEAT_COLORS.length];
      bot.seat = seat;
      bot.ready = true;
      bot.score = 0;
      bot.isBot = true;
      this.state.players.set(botId, bot);
      this.addChat('System', `${bot.nickname} joined the match.`);
    });

    this.onMessage('rematch', () => {
      this.startMatch();
      this.addChat('System', 'Rematch started!');
    });

    this.onMessage('switch_game', (client, payload: { gameId?: string; variant?: string }) => {
      const p = this.state.players.get(client.sessionId);
      if (!payload?.gameId) return;
      this.broadcast('switch_game', {
        gameId: payload.gameId,
        variant: payload.variant || payload.gameId,
        roomCode: this.state.roomCode,
        requestedBy: p?.nickname || 'Host',
      });
    });

    this.onMessage('submit', (client, payload: Record<string, unknown>) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.status !== 'playing' || this.state.phase !== 'playing') return;
      this.handleSubmit(p, payload || {});
    });

    this.onMessage('action', (client, payload: Record<string, unknown>) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.status !== 'playing' || this.state.phase !== 'playing') return;
      this.handleSubmit(p, payload || {});
    });

    this.onMessage('stroke', (client, payload: DrawStroke) => {
      if (this.state.variant !== 'draw_and_guess' || client.sessionId !== this.drawerSessionId) return;
      if (!payload || !Array.isArray(payload.points)) return;
      this.strokes.push({
        color: String(payload.color || '#111827'),
        width: Math.max(1, Math.min(24, Number(payload.width || 4))),
        points: payload.points.slice(0, 120),
      });
      if (this.strokes.length > 200) this.strokes.shift();
      this.state.canvasStrokesJson = JSON.stringify(this.strokes);
    });

    this.onMessage('clear_canvas', (client) => {
      if (this.state.variant !== 'draw_and_guess' || client.sessionId !== this.drawerSessionId) return;
      this.strokes = [];
      this.state.canvasStrokesJson = '[]';
    });
  }

  private startMatch() {
    this.state.status = 'playing';
    this.state.winner = '';
    this.state.roundNumber = 1;
    this.usedIndices.clear();
    this.state.players.forEach((p) => {
      p.score = 0;
    });
    this.startRound();
  }

  private startRound() {
    this.state.phase = 'playing';
    this.submissions = {};
    this.strokes = [];
    this.state.canvasStrokesJson = '[]';
    this.state.choicesJson = '[]';
    this.state.maskedWord = '';

    switch (this.state.variant) {
      case 'wordle_duel': {
        const word = this.pickUnique(WORDLE_WORDS);
        this.secretAnswer = word.toUpperCase();
        this.state.timerSec = 90;
        this.state.promptText = `Round ${this.state.roundNumber}/${this.maxRounds}: Crack the 5-letter word!`;
        this.state.maskedWord = '_ _ _ _ _';
        break;
      }
      case 'hangman': {
        const entry = this.pickUnique(HANGMAN_WORDS);
        this.secretAnswer = entry.word.toUpperCase();
        this.hangmanGuessed = [];
        this.hangmanWrong = 0;
        this.state.timerSec = 75;
        this.state.promptText = `Category: ${entry.category} — Hint: ${entry.hint}`;
        this.state.maskedWord = this.buildHangmanMask();
        this.submissions = { guessed: [], wrong: 0, maxWrong: 6 };
        break;
      }
      case 'boggle': {
        this.boggleGrid = BOGGLE_DICE.map((die) => die[Math.floor(Math.random() * die.length)]);
        for (let i = this.boggleGrid.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [this.boggleGrid[i], this.boggleGrid[j]] = [this.boggleGrid[j], this.boggleGrid[i]];
        }
        this.state.timerSec = 90;
        this.state.promptText = 'Find as many connected 3+ letter words as you can!';
        this.state.choicesJson = JSON.stringify(this.boggleGrid);
        break;
      }
      case 'codenames': {
        const pool = [...CODENAMES_WORDS].sort(() => Math.random() - 0.5).slice(0, 25);
        const teams: Array<'red' | 'blue' | 'neutral' | 'assassin'> = [
          ...Array(9).fill('red'),
          ...Array(8).fill('blue'),
          ...Array(7).fill('neutral'),
          'assassin',
        ].sort(() => Math.random() - 0.5);
        this.codenamesCards = pool.map((word, i) => ({ word, team: teams[i], revealed: false }));
        this.codenamesTurn = 'red';
        this.codenamesClue = null;
        this.state.timerSec = 300;
        this.state.promptText = 'Red Team turn — Spymaster give a 1-word clue or pick a card.';
        this.state.choicesJson = JSON.stringify(this.codenamesCards);
        this.submissions = { turn: this.codenamesTurn, clue: null };
        break;
      }
      case 'trivia_general':
      case 'trivia_geography': {
        const filtered =
          this.state.variant === 'trivia_geography'
            ? TRIVIA_QUESTIONS.filter((q) => q.category === 'geography')
            : TRIVIA_QUESTIONS;
        const q = this.pickUnique(filtered.length > 0 ? filtered : TRIVIA_QUESTIONS);
        this.currentTrivia = q;
        this.secretAnswer = String(q.answerIndex);
        this.state.timerSec = 18;
        this.state.promptText = q.question;
        this.state.choicesJson = JSON.stringify(q.choices);
        break;
      }
      case 'math_blitz': {
        const ops = ['+', '-', '*'] as const;
        const op = ops[Math.floor(Math.random() * ops.length)];
        const a = op === '*' ? 3 + Math.floor(Math.random() * 14) : 12 + Math.floor(Math.random() * 75);
        const b = op === '*' ? 2 + Math.floor(Math.random() * 12) : 8 + Math.floor(Math.random() * 65);
        const ans = op === '+' ? a + b : op === '-' ? a - b : a * b;
        this.secretAnswer = String(ans);
        this.state.timerSec = 15;
        this.state.promptText = `Solve: ${a} ${op === '*' ? '×' : op} ${b} = ?`;
        break;
      }
      case 'typing_race': {
        const sentence = this.pickUnique(TYPING_SENTENCES);
        this.secretAnswer = sentence;
        this.state.timerSec = 60;
        this.state.promptText = sentence;
        break;
      }
      case 'anagram_sprint': {
        const entry = this.pickUnique(HANGMAN_WORDS);
        this.secretAnswer = entry.word.toUpperCase();
        const scrambled = this.scrambleWord(this.secretAnswer);
        this.state.timerSec = 30;
        this.state.promptText = `Unscramble: ${scrambled} (${entry.category})`;
        this.state.maskedWord = scrambled.split('').join(' ');
        break;
      }
      case 'draw_and_guess': {
        const prompt = this.pickUnique(DRAW_PROMPTS);
        this.secretAnswer = prompt;
        const playerIds = Array.from(this.state.players.keys()).filter(
          (id) => !this.state.players.get(id)?.isBot
        );
        const allIds = playerIds.length > 0 ? playerIds : Array.from(this.state.players.keys());
        this.drawerSessionId = allIds[(this.state.roundNumber - 1) % Math.max(1, allIds.length)] || '';
        const drawer = this.state.players.get(this.drawerSessionId);
        this.state.timerSec = 65;
        this.state.promptText = `${drawer?.nickname || 'Artist'} is drawing! Type your guess in chat.`;
        this.state.maskedWord = prompt.replace(/[A-Za-z]/g, '_');
        this.submissions = { drawerSessionId: this.drawerSessionId, solvedBy: [] };
        // Send secret word privately to drawer
        const drawerClient = this.clients.find((c) => c.sessionId === this.drawerSessionId);
        if (drawerClient) {
          drawerClient.send('drawer_prompt', { word: prompt });
        }
        break;
      }
      case 'fib_finder': {
        const item = this.pickUnique(FIB_PROMPTS);
        this.fibTruth = item.truth;
        this.secretAnswer = item.truth;
        this.fibStage = 'write';
        this.fibOptions = [];
        this.state.timerSec = 30;
        this.state.promptText = item.prompt;
        this.submissions = { stage: 'write', submittedIds: [] };
        break;
      }
      case 'word_chain': {
        const starter = this.pickUnique(WORDLE_WORDS).toUpperCase();
        this.secretAnswer = starter[starter.length - 1];
        this.state.timerSec = 60;
        this.state.promptText = `Start a word with "${this.secretAnswer}" (after ${starter})`;
        this.submissions = { chain: [starter] };
        break;
      }
      case 'spelling_bee': {
        const center = 'AEIOURSTLN'[Math.floor(Math.random() * 10)];
        const others = 'BCDFGHKLMNPRSTW'.split('').filter((c) => c !== center).sort(() => Math.random() - 0.5).slice(0, 6);
        this.state.timerSec = 75;
        this.state.promptText = `Make 4+ letter words using center letter "${center}"!`;
        this.state.choicesJson = JSON.stringify([center, ...others]);
        this.secretAnswer = center;
        break;
      }
    }

    this.state.submissionsJson = JSON.stringify(this.submissions);
  }

  private handleSubmit(player: ArcadePlayerSchema, payload: Record<string, unknown>) {
    switch (this.state.variant) {
      case 'wordle_duel': {
        const guess = String(payload.guess || payload.text || '').toUpperCase().replace(/[^A-Z]/g, '');
        if (guess.length !== 5) return;
        const list = (this.submissions[player.sessionId] as Array<{ guess: string; marks: string[] }>) || [];
        if (list.length >= 6) return;

        const marks = this.evaluateWordle(guess, this.secretAnswer);
        list.push({ guess, marks });
        this.submissions[player.sessionId] = list;

        if (guess === this.secretAnswer) {
          player.score += 100 + Math.max(0, (6 - list.length) * 15);
          this.addChat('System', `${player.nickname} cracked "${this.secretAnswer}" in ${list.length} tries!`);
          this.enterResultsPhase();
        } else {
          this.state.submissionsJson = JSON.stringify(this.submissions);
        }
        break;
      }

      case 'hangman': {
        const raw = String(payload.letter || payload.guess || payload.text || '').toUpperCase().replace(/[^A-Z]/g, '');
        if (!raw) return;
        if (raw.length > 1) {
          if (raw === this.secretAnswer) {
            player.score += 60;
            this.state.maskedWord = this.secretAnswer.split('').join(' ');
            this.addChat('System', `${player.nickname} solved "${this.secretAnswer}"!`);
            this.enterResultsPhase();
          } else {
            this.hangmanWrong += 1;
          }
        } else {
          if (this.hangmanGuessed.includes(raw)) return;
          this.hangmanGuessed.push(raw);
          if (this.secretAnswer.includes(raw)) {
            player.score += 15;
          } else {
            this.hangmanWrong += 1;
          }
          this.state.maskedWord = this.buildHangmanMask();
          if (!this.state.maskedWord.includes('_')) {
            player.score += 40;
            this.addChat('System', `${player.nickname} completed "${this.secretAnswer}"!`);
            this.enterResultsPhase();
            return;
          }
        }
        this.submissions = { guessed: this.hangmanGuessed, wrong: this.hangmanWrong, maxWrong: 6 };
        this.state.submissionsJson = JSON.stringify(this.submissions);
        if (this.hangmanWrong >= 6) {
          this.addChat('System', `Out of tries! The word was "${this.secretAnswer}".`);
          this.enterResultsPhase();
        }
        break;
      }

      case 'boggle': {
        const word = String(payload.word || payload.text || '').toUpperCase().replace(/[^A-Z]/g, '');
        if (word.length < 3 || !this.canFormOnBoggle(word)) return;
        const found = (this.submissions[player.sessionId] as string[]) || [];
        if (found.includes(word)) return;
        found.push(word);
        this.submissions[player.sessionId] = found;
        const pts = word.length === 3 ? 1 : word.length === 4 ? 2 : word.length === 5 ? 4 : 7;
        player.score += pts;
        this.state.submissionsJson = JSON.stringify(this.submissions);
        break;
      }

      case 'codenames': {
        if (payload.type === 'clue') {
          const clueWord = String(payload.clue || '').trim().split(/\s+/)[0] || '';
          const count = Math.max(1, Math.min(9, Number(payload.count || 1)));
          if (!clueWord) return;
          this.codenamesClue = { word: clueWord.toUpperCase(), count, team: this.codenamesTurn };
          this.state.promptText = `${this.codenamesTurn.toUpperCase()} Clue: ${this.codenamesClue.word} (${count})`;
          this.submissions = { turn: this.codenamesTurn, clue: this.codenamesClue };
          this.state.submissionsJson = JSON.stringify(this.submissions);
          return;
        }
        if (payload.type === 'pass') {
          this.codenamesTurn = this.codenamesTurn === 'red' ? 'blue' : 'red';
          this.codenamesClue = null;
          this.state.promptText = `${this.codenamesTurn.toUpperCase()} Team turn.`;
          this.submissions = { turn: this.codenamesTurn, clue: null };
          this.state.submissionsJson = JSON.stringify(this.submissions);
          return;
        }
        const idx = Number(payload.cardIndex);
        const card = this.codenamesCards[idx];
        if (!card || card.revealed) return;
        card.revealed = true;
        this.state.choicesJson = JSON.stringify(this.codenamesCards);

        if (card.team === 'assassin') {
          const winnerTeam = this.codenamesTurn === 'red' ? 'Blue Team' : 'Red Team';
          this.state.status = 'finished';
          this.state.winner = winnerTeam;
          this.addChat('System', `Assassin hit! ${winnerTeam} wins!`);
          return;
        }
        if (card.team === this.codenamesTurn) {
          player.score += 20;
        } else {
          this.codenamesTurn = this.codenamesTurn === 'red' ? 'blue' : 'red';
          this.codenamesClue = null;
        }
        const redLeft = this.codenamesCards.filter((c) => c.team === 'red' && !c.revealed).length;
        const blueLeft = this.codenamesCards.filter((c) => c.team === 'blue' && !c.revealed).length;
        if (redLeft === 0 || blueLeft === 0) {
          this.state.status = 'finished';
          this.state.winner = redLeft === 0 ? 'Red Team' : 'Blue Team';
          this.addChat('System', `${this.state.winner} found all their agents!`);
          return;
        }
        this.state.promptText = `${this.codenamesTurn.toUpperCase()} Team turn (Red left: ${redLeft}, Blue left: ${blueLeft})`;
        this.submissions = { turn: this.codenamesTurn, clue: this.codenamesClue, redLeft, blueLeft };
        this.state.submissionsJson = JSON.stringify(this.submissions);
        break;
      }

      case 'trivia_general':
      case 'trivia_geography': {
        if (this.submissions[player.sessionId] !== undefined) return;
        const choiceIndex = Number(payload.choiceIndex ?? payload.answer);
        if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex > 3) return;
        const correct = choiceIndex === Number(this.secretAnswer);
        const pts = correct ? 100 + this.state.timerSec * 5 : 0;
        player.score += pts;
        this.submissions[player.sessionId] = { choiceIndex, correct, pts };
        this.state.submissionsJson = JSON.stringify(this.submissions);

        if (Object.keys(this.submissions).length >= this.state.players.size) {
          this.enterResultsPhase();
        }
        break;
      }

      case 'math_blitz': {
        const answer = String(payload.answer ?? payload.text ?? '').trim();
        if (answer === this.secretAnswer) {
          player.score += 50 + this.state.timerSec * 3;
          this.submissions[player.sessionId] = { answer, correct: true };
          this.addChat('System', `${player.nickname} answered ${this.secretAnswer} first!`);
          this.enterResultsPhase();
        }
        break;
      }

      case 'typing_race': {
        const typed = String(payload.typed ?? payload.text ?? '');
        let correctChars = 0;
        for (let i = 0; i < typed.length && i < this.secretAnswer.length; i++) {
          if (typed[i] === this.secretAnswer[i]) correctChars++;
        }
        const pct = Math.round((correctChars / Math.max(1, this.secretAnswer.length)) * 100);
        const elapsed = Math.max(1, 60 - this.state.timerSec);
        const wpm = Math.round((correctChars / 5) / (elapsed / 60));
        this.submissions[player.sessionId] = { pct, wpm };
        this.state.submissionsJson = JSON.stringify(this.submissions);
        if (typed === this.secretAnswer) {
          player.score += 100 + wpm;
          this.addChat('System', `${player.nickname} finished at ${wpm} WPM!`);
          this.enterResultsPhase();
        }
        break;
      }

      case 'anagram_sprint': {
        const guess = String(payload.guess || payload.text || '').toUpperCase().trim();
        if (guess === this.secretAnswer) {
          player.score += 60 + this.state.timerSec * 2;
          this.submissions[player.sessionId] = { guess, correct: true };
          this.addChat('System', `${player.nickname} unscrambled "${this.secretAnswer}"!`);
          this.enterResultsPhase();
        }
        break;
      }

      case 'draw_and_guess': {
        if (player.sessionId === this.drawerSessionId) return;
        const guess = String(payload.guess || payload.text || '').trim();
        if (guess.toLowerCase() === this.secretAnswer.toLowerCase()) {
          this.handleDrawCorrectGuess(player);
        }
        break;
      }

      case 'fib_finder': {
        if (this.fibStage === 'write') {
          const fib = String(payload.fib || payload.text || '').trim().slice(0, 60);
          if (!fib) return;
          if (!this.fibOptions.some((o) => o.authorId === player.sessionId)) {
            this.fibOptions.push({
              id: `fib_${player.sessionId}`,
              text: fib,
              authorId: player.sessionId,
            });
          }
          const submittedIds = this.fibOptions.map((o) => o.authorId);
          this.submissions = { stage: 'write', submittedIds };
          this.state.submissionsJson = JSON.stringify(this.submissions);

          const humanCount = Array.from(this.state.players.values()).filter((p) => !p.isBot).length;
          if (submittedIds.length >= Math.max(1, humanCount)) {
            this.startFibVoting();
          }
        } else if (this.fibStage === 'vote') {
          const optionId = String(payload.optionId || '');
          const chosen = this.fibOptions.find((o) => o.id === optionId);
          if (!chosen) return;
          const votes = ((this.submissions as { votes?: Record<string, string> }).votes) || {};
          if (votes[player.sessionId]) return;
          votes[player.sessionId] = optionId;
          if (chosen.authorId === 'truth') {
            player.score += 100;
          } else {
            const author = this.state.players.get(chosen.authorId);
            if (author && author.sessionId !== player.sessionId) author.score += 50;
          }
          this.submissions = { stage: 'vote', votes };
          this.state.submissionsJson = JSON.stringify(this.submissions);
          if (Object.keys(votes).length >= this.state.players.size) {
            this.enterResultsPhase();
          }
        }
        break;
      }

      case 'word_chain': {
        const word = String(payload.word || payload.text || '').toUpperCase().replace(/[^A-Z]/g, '');
        const chain = (this.submissions.chain as string[]) || [];
        if (word.length >= 3 && word.startsWith(this.secretAnswer) && !chain.includes(word)) {
          chain.push(word);
          this.secretAnswer = word[word.length - 1];
          player.score += word.length * 5;
          this.state.promptText = `Next word must start with "${this.secretAnswer}" (after ${word})`;
          this.submissions = { chain };
          this.state.submissionsJson = JSON.stringify(this.submissions);
        }
        break;
      }

      case 'spelling_bee': {
        const word = String(payload.word || payload.text || '').toUpperCase().replace(/[^A-Z]/g, '');
        const allowed = new Set<string>(JSON.parse(this.state.choicesJson || '[]'));
        if (
          word.length >= 4 &&
          word.includes(this.secretAnswer) &&
          word.split('').every((ch) => allowed.has(ch))
        ) {
          const found = (this.submissions[player.sessionId] as string[]) || [];
          if (!found.includes(word)) {
            found.push(word);
            this.submissions[player.sessionId] = found;
            player.score += word.length === 4 ? 1 : word.length;
            this.state.submissionsJson = JSON.stringify(this.submissions);
          }
        }
        break;
      }
    }
  }

  private handleDrawCorrectGuess(guesser: ArcadePlayerSchema) {
    const solvedBy = ((this.submissions.solvedBy as string[]) || []);
    if (solvedBy.includes(guesser.sessionId)) return;
    solvedBy.push(guesser.sessionId);
    guesser.score += 50 + this.state.timerSec;
    const drawer = this.state.players.get(this.drawerSessionId);
    if (drawer) drawer.score += 35;
    this.addChat('System', `${guesser.nickname} guessed the drawing!`);
    this.submissions = { drawerSessionId: this.drawerSessionId, solvedBy };
    this.state.submissionsJson = JSON.stringify(this.submissions);
    const guessersTotal = Math.max(1, this.state.players.size - 1);
    if (solvedBy.length >= guessersTotal) {
      this.enterResultsPhase();
    }
  }

  private startFibVoting() {
    this.fibStage = 'vote';
    if (this.fibOptions.length < 2) {
      this.fibOptions.push({ id: 'fib_bot', text: 'A parliament of stars', authorId: 'bot' });
    }
    this.fibOptions.push({ id: 'truth', text: this.fibTruth, authorId: 'truth' });
    this.fibOptions.sort(() => Math.random() - 0.5);
    this.state.choicesJson = JSON.stringify(this.fibOptions.map((o) => ({ id: o.id, text: o.text })));
    this.state.timerSec = 20;
    this.submissions = { stage: 'vote', votes: {} };
    this.state.submissionsJson = JSON.stringify(this.submissions);
  }

  private onTick() {
    if (this.state.status !== 'playing') return;
    if (this.state.timerSec > 0) {
      this.state.timerSec -= 1;
    }

    // Bot participation during trivia / fib / math
    if (this.state.phase === 'playing' && this.state.timerSec === 10) {
      this.runBotActions();
    }

    if (this.state.timerSec <= 0) {
      if (this.state.phase === 'playing') {
        if (this.state.variant === 'fib_finder' && this.fibStage === 'write') {
          this.startFibVoting();
        } else {
          this.enterResultsPhase();
        }
      } else {
        // Move to next round or finish
        if (this.state.roundNumber >= this.maxRounds) {
          this.finishMatch();
        } else {
          this.state.roundNumber += 1;
          this.startRound();
        }
      }
    }
  }

  private runBotActions() {
    this.state.players.forEach((p) => {
      if (!p.isBot) return;
      if (this.state.variant === 'trivia_general' || this.state.variant === 'trivia_geography') {
        const correctIdx = Number(this.secretAnswer);
        const pick = Math.random() < 0.65 ? correctIdx : Math.floor(Math.random() * 4);
        this.handleSubmit(p, { choiceIndex: pick });
      } else if (this.state.variant === 'fib_finder' && this.fibStage === 'vote' && this.fibOptions.length > 0) {
        const pick = this.fibOptions[Math.floor(Math.random() * this.fibOptions.length)];
        this.handleSubmit(p, { optionId: pick.id });
      }
    });
  }

  private enterResultsPhase() {
    this.state.phase = 'results';
    this.state.timerSec = 5;
    if (this.state.variant === 'trivia_general' || this.state.variant === 'trivia_geography') {
      const answerText = this.currentTrivia?.choices[this.currentTrivia.answerIndex] || '';
      this.state.maskedWord = `Answer: ${answerText}`;
    } else if (this.secretAnswer && this.state.variant !== 'codenames' && this.state.variant !== 'boggle') {
      this.state.maskedWord = this.secretAnswer;
    }
    this.state.submissionsJson = JSON.stringify({
      ...this.submissions,
      reveal: this.secretAnswer,
    });
  }

  private finishMatch() {
    let bestPlayer: ArcadePlayerSchema | null = null;
    this.state.players.forEach((p) => {
      if (!bestPlayer || p.score > bestPlayer.score) bestPlayer = p;
    });
    this.state.status = 'finished';
    this.state.phase = 'results';
    this.state.winner = bestPlayer ? (bestPlayer as ArcadePlayerSchema).nickname : 'Draw';
    this.addChat('System', `Game over! Winner: ${this.state.winner}`);
  }

  private evaluateWordle(guess: string, target: string): string[] {
    const marks = ['absent', 'absent', 'absent', 'absent', 'absent'];
    const remaining: Record<string, number> = {};
    for (let i = 0; i < 5; i++) {
      if (guess[i] === target[i]) {
        marks[i] = 'correct';
      } else {
        remaining[target[i]] = (remaining[target[i]] || 0) + 1;
      }
    }
    for (let i = 0; i < 5; i++) {
      if (marks[i] === 'correct') continue;
      if (remaining[guess[i]] && remaining[guess[i]] > 0) {
        marks[i] = 'present';
        remaining[guess[i]] -= 1;
      }
    }
    return marks;
  }

  private buildHangmanMask(): string {
    return this.secretAnswer
      .split('')
      .map((ch) => (this.hangmanGuessed.includes(ch) ? ch : '_'))
      .join(' ');
  }

  private canFormOnBoggle(word: string): boolean {
    const visited = new Set<number>();
    const dfs = (idx: number, pos: number): boolean => {
      if (this.boggleGrid[idx] !== word[pos]) return false;
      if (pos === word.length - 1) return true;
      visited.add(idx);
      const r = Math.floor(idx / 4);
      const c = idx % 4;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr >= 4 || nc < 0 || nc >= 4) continue;
          const nIdx = nr * 4 + nc;
          if (!visited.has(nIdx) && dfs(nIdx, pos + 1)) {
            visited.delete(idx);
            return true;
          }
        }
      }
      visited.delete(idx);
      return false;
    };
    for (let i = 0; i < 16; i++) {
      if (dfs(i, 0)) return true;
    }
    return false;
  }

  private scrambleWord(word: string): string {
    const chars = word.split('');
    for (let attempt = 0; attempt < 10; attempt++) {
      for (let i = chars.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [chars[i], chars[j]] = [chars[j], chars[i]];
      }
      if (chars.join('') !== word) break;
    }
    return chars.join('');
  }

  private pickUnique<T>(list: T[]): T {
    if (this.usedIndices.size >= list.length) this.usedIndices.clear();
    let idx = Math.floor(Math.random() * list.length);
    for (let i = 0; i < list.length; i++) {
      const candidate = (idx + i) % list.length;
      if (!this.usedIndices.has(candidate)) {
        idx = candidate;
        break;
      }
    }
    this.usedIndices.add(idx);
    return list[idx];
  }
}

export type GameCategory =
  | 'chess'
  | 'board'
  | 'cards'
  | 'word'
  | 'puzzle'
  | 'strategy'
  | 'party'
  | 'arcade';

export type EngineType =
  | 'chess'
  | 'ludo'
  | 'city_tycoon'
  | 'strategy_grid'
  | 'card_table'
  | 'battleship'
  | 'tabletop_classic'
  | 'word_trivia'
  | 'puzzle_race'
  | 'arcade_2d';

export interface GameDefinition {
  id: string;
  name: string;
  category: GameCategory;
  engine: EngineType;
  variant: string;
  minPlayers: number;
  maxPlayers: number;
  playerBadge: string;
  description: string;
  rulesShort: string;
  accentColor: string;
  popular?: boolean;
}

export interface PlayerProfile {
  id: string;
  nickname: string;
  avatarColor: string;
  wins: number;
  gamesPlayed: number;
}

export interface CategoryInfo {
  id: GameCategory;
  name: string;
  icon: string;
  description: string;
}

export interface HangmanEntry {
  word: string;
  hint: string;
  category: string;
}

export interface TriviaQuestion {
  id: string;
  category: 'general' | 'geography' | 'science' | 'sports' | 'history';
  question: string;
  choices: [string, string, string, string];
  answerIndex: 0 | 1 | 2 | 3;
}

export type CityTileKind =
  | 'start'
  | 'property'
  | 'chance'
  | 'tax'
  | 'jail'
  | 'free_parking';

export type CityColorGroup =
  | 'emerald'
  | 'amber'
  | 'sky'
  | 'rose'
  | 'violet'
  | 'indigo';

export interface CityTile {
  index: number;
  id: string;
  name: string;
  kind: CityTileKind;
  colorGroup?: CityColorGroup;
  colorHex?: string;
  price?: number;
  baseRent?: number;
  upgradeCost?: number;
  taxAmount?: number;
  description: string;
}

export const CATEGORIES: CategoryInfo[] = [
  {
    id: 'chess',
    name: 'Chess',
    icon: '♟',
    description: 'Classical, timed, multi-player, and variant chess boards.',
  },
  {
    id: 'board',
    name: 'Board & Tabletop',
    icon: '🎲',
    description: 'Dice races, property empires, and timeless tabletop classics.',
  },
  {
    id: 'strategy',
    name: 'Abstract Strategy',
    icon: '◈',
    description: 'Pure tactical grids, territory control, and naval deduction.',
  },
  {
    id: 'cards',
    name: 'Card Table',
    icon: '♠',
    description: 'Trick-taking, shedding, bluffing, and casino card staples.',
  },
  {
    id: 'word',
    name: 'Word & Trivia',
    icon: '✎',
    description: 'Vocabulary duels, trivia showdowns, and rapid-fire quizzes.',
  },
  {
    id: 'puzzle',
    name: 'Puzzle Race',
    icon: '⊞',
    description: 'Head-to-head logic sprints, memory grids, and number battles.',
  },
  {
    id: 'party',
    name: 'Party & Social',
    icon: '★',
    description: 'Drawing, bluffing, deduction, and quick group icebreakers.',
  },
  {
    id: 'arcade',
    name: '2D Arcade',
    icon: '⚡',
    description: 'Crisp real-time 2D physics duels, paddles, and arena sports.',
  },
];

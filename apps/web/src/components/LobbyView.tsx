import { useMemo, useRef, useState } from 'react';
import {
  CATEGORIES,
  GAMES_CATALOG,
  type GameCategory,
  type GameDefinition,
  type PlayerProfile,
} from '@omniplay/shared';
import {
  ArrowRight,
  Check,
  Clock,
  Gamepad2,
  Globe,
  Hash,
  Pencil,
  Search,
  Star,
  Users,
  Volume2,
  VolumeX,
  X,
  Smartphone,
  Monitor,
  Compass,
} from 'lucide-react';
import { isMuted, playClick, toggleMute } from '../services/audio';
import {
  AVATAR_COLORS,
  loadFavorites,
  loadRecents,
  recordRecent,
  saveProfile,
  toggleFavorite,
} from '../services/profile';
import { GitHubWebHubModal } from './GitHubWebHubModal';
import type { DeviceMode } from '../hooks/useDeviceMode';

export interface LobbyViewProps {
  profile: PlayerProfile;
  onUpdateProfile: (next: PlayerProfile) => void;
  onCreateRoom: (game: GameDefinition) => void;
  onJoinRoomCode: (roomCode: string, gameId?: string) => void;
  isConnecting?: boolean;
  connectionError?: string | null;
  onClearError?: () => void;
  deviceMode?: DeviceMode;
  onOpenTour?: () => void;
}

type CategoryTab = 'all' | GameCategory;
type PlayerCountFilter = 'all' | '2' | '3' | '4+';

const PLAYER_FILTERS: { id: PlayerCountFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: '2', label: '2 Players' },
  { id: '3', label: '3 Players' },
  { id: '4+', label: '4+ Players' },
];

const CATEGORY_MAP = new Map(CATEGORIES.map((c) => [c.id, c]));

export function LobbyView({
  profile,
  onUpdateProfile,
  onCreateRoom,
  onJoinRoomCode,
  isConnecting = false,
  connectionError = null,
  onClearError,
  deviceMode = 'desktop',
  onOpenTour,
}: LobbyViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<CategoryTab>('all');
  const [playerFilter, setPlayerFilter] = useState<PlayerCountFilter>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  const [favorites, setFavorites] = useState<string[]>(() => loadFavorites());
  const [recents, setRecents] = useState<string[]>(() => loadRecents());
  const [muted, setMutedState] = useState<boolean>(() => isMuted());
  const [hubOpen, setHubOpen] = useState(false);

  // Room code join bar
  const [joinCode, setJoinCode] = useState('');

  // Inline nickname & avatar color editor
  const [editingProfile, setEditingProfile] = useState(false);
  const [draftName, setDraftName] = useState(profile.nickname);
  const [draftColor, setDraftColor] = useState(profile.avatarColor);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

  const recentGames = useMemo(() => {
    const byId = new Map(GAMES_CATALOG.map((g) => [g.id, g]));
    return recents
      .map((id) => byId.get(id))
      .filter((g): g is GameDefinition => Boolean(g))
      .slice(0, 6);
  }, [recents]);

  const filteredGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return GAMES_CATALOG.filter((game) => {
      if (activeCategory !== 'all' && game.category !== activeCategory) {
        return false;
      }
      if (favoritesOnly && !favoriteSet.has(game.id)) {
        return false;
      }
      if (playerFilter === '2' && !(game.minPlayers <= 2 && game.maxPlayers >= 2)) {
        return false;
      }
      if (playerFilter === '3' && !(game.minPlayers <= 3 && game.maxPlayers >= 3)) {
        return false;
      }
      if (playerFilter === '4+' && game.maxPlayers < 4) {
        return false;
      }
      if (!q) return true;
      const catName = CATEGORY_MAP.get(game.category)?.name.toLowerCase() ?? '';
      return (
        game.name.toLowerCase().includes(q) ||
        game.rulesShort.toLowerCase().includes(q) ||
        game.description.toLowerCase().includes(q) ||
        catName.includes(q) ||
        game.variant.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, activeCategory, favoritesOnly, favoriteSet, playerFilter]);

  const handleStartProfileEdit = () => {
    playClick();
    setDraftName(profile.nickname);
    setDraftColor(profile.avatarColor);
    setEditingProfile(true);
    setTimeout(() => nameInputRef.current?.focus(), 0);
  };

  const handleCommitProfile = () => {
    const updated = saveProfile({
      ...profile,
      nickname: draftName.trim() || profile.nickname,
      avatarColor: draftColor,
    });
    onUpdateProfile(updated);
    setEditingProfile(false);
    playClick();
  };

  const handleToggleFavorite = (gameId: string) => {
    playClick();
    setFavorites(toggleFavorite(gameId));
  };

  const handleCreatePrivateRoom = (game: GameDefinition) => {
    playClick();
    setRecents(recordRecent(game.id));
    onCreateRoom(game);
  };

  const handleJoinSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 3) return;
    playClick();
    onJoinRoomCode(cleaned);
  };

  const handleToggleMute = () => {
    setMutedState(toggleMute());
  };

  const resetAllFilters = () => {
    playClick();
    setSearchQuery('');
    setActiveCategory('all');
    setPlayerFilter('all');
    setFavoritesOnly(false);
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100">
      {/* Sticky Top Bar */}
      <header className="glass-bar sticky top-0 z-30">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-500/20">
              <Gamepad2 className="h-5 w-5 text-white" />
            </div>
            <div>
              <span className="block text-sm font-bold tracking-tight text-white">
                OmniPlay Club
              </span>
              <span className="block text-[11px] text-zinc-400">
                100 Private Tabletop &amp; Arcade Rooms
              </span>
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            {/* Inline Nickname & Avatar Color Pill */}
            <div className="relative">
              {!editingProfile ? (
                <button
                  type="button"
                  onClick={handleStartProfileEdit}
                  className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] py-1.5 pl-2 pr-3 text-xs font-medium text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.08]"
                  title="Edit nickname and avatar color"
                >
                  <span
                    className="h-5 w-5 rounded-full ring-2 ring-white/15"
                    style={{ backgroundColor: profile.avatarColor }}
                  />
                  <span className="max-w-[110px] truncate">{profile.nickname}</span>
                  <Pencil className="h-3 w-3 text-zinc-500" />
                </button>
              ) : (
                <div className="flex items-center gap-2 rounded-2xl border border-indigo-500/40 bg-[#14141A] px-2.5 py-1.5 shadow-xl">
                  <div className="flex items-center gap-1">
                    {AVATAR_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setDraftColor(hex)}
                        className={`h-4 w-4 rounded-full transition ${
                          draftColor === hex
                            ? 'scale-110 ring-2 ring-white'
                            : 'opacity-65 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: hex }}
                        aria-label={`Select color ${hex}`}
                      />
                    ))}
                  </div>
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={draftName}
                    maxLength={20}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCommitProfile();
                      if (e.key === 'Escape') setEditingProfile(false);
                    }}
                    className="w-28 rounded-lg border border-white/10 bg-black/50 px-2 py-0.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCommitProfile}
                    className="rounded-lg bg-indigo-500 p-1 text-white hover:bg-indigo-400"
                    aria-label="Save profile"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Join Room Code Form */}
            <form
              onSubmit={handleJoinSubmit}
              className="flex items-center overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] focus-within:border-indigo-500/60 focus-within:ring-2 focus-within:ring-indigo-500/20"
            >
              <span className="pl-2.5 text-zinc-500">
                <Hash className="h-3.5 w-3.5" />
              </span>
              <input
                type="text"
                value={joinCode}
                onChange={(e) =>
                  setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))
                }
                placeholder="XXXX"
                aria-label="Join room code"
                className="w-20 bg-transparent px-1.5 py-1.5 font-mono text-xs font-semibold uppercase tracking-widest text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isConnecting || joinCode.trim().length < 3}
                className="bg-white/[0.08] px-3 py-1.5 text-xs font-semibold text-zinc-100 transition hover:bg-indigo-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                Join
              </button>
            </form>

            {/* GitHub & Web Games Hub Button */}
            <button
              type="button"
              onClick={() => {
                playClick();
                setHubOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-indigo-400/40 hover:bg-indigo-500/15 hover:text-indigo-200"
            >
              <Globe className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">GitHub &amp; Web Games</span>
              <span className="sm:hidden">Web Hub</span>
            </button>

            {/* Auto-Detected Device Pill & Guided Tour */}
            <span
              className="hidden lg:inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-200"
              title="Automatically detected device & controls"
            >
              {deviceMode === 'desktop' ? (
                <Monitor className="h-3.5 w-3.5" />
              ) : (
                <Smartphone className="h-3.5 w-3.5" />
              )}
              <span>{deviceMode === 'phone' ? 'Phone Touch' : deviceMode === 'tablet' ? 'Tablet Touch' : 'PC Mode'}</span>
            </span>

            {onOpenTour && (
              <button
                type="button"
                onClick={() => {
                  playClick();
                  onOpenTour();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-amber-400/40 hover:bg-amber-500/15 hover:text-amber-200"
                title="Take Interactive Tour"
              >
                <Compass className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden sm:inline">Tour</span>
              </button>
            )}

            {/* Mute Toggle */}
            <button
              type="button"
              onClick={handleToggleMute}
              className="rounded-xl border border-white/10 bg-white/[0.03] p-2 text-zinc-400 transition hover:border-white/20 hover:bg-white/[0.08] hover:text-zinc-100"
              aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
              title={muted ? 'Unmute sound effects' : 'Mute sound effects'}
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
        {/* Connection Error Banner */}
        {connectionError && (
          <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            <span>{connectionError}</span>
            {onClearError && (
              <button
                type="button"
                onClick={onClearError}
                className="rounded-lg p-1 text-rose-300 hover:bg-rose-500/20"
                aria-label="Dismiss error"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}

        {/* Hero Quick-Filter Bento Bar */}
        <section className="rounded-3xl border border-white/[0.07] bg-[#111115]/90 p-5 shadow-bento">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                Pick a game, share a 4-letter code.
              </h1>
              <p className="mt-1 text-sm text-zinc-400">
                Zero ads, zero clutter, instant private rooms with friends or built-in AI bots.
              </p>
            </div>

            {/* Instant Search */}
            <div className="relative w-full lg:w-96">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search all 100 games..."
                className="w-full rounded-2xl border border-white/10 bg-[#09090B] py-2.5 pl-10 pr-10 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-zinc-500 hover:text-zinc-200"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* 8 Category Tabs + All {GAMES_CATALOG.length} */}
          <div className="no-scrollbar mt-5 flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                playClick();
                setActiveCategory('all');
              }}
              className={`shrink-0 rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                activeCategory === 'all'
                  ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-100'
                  : 'border-white/[0.07] bg-white/[0.02] text-zinc-400 hover:border-white/15 hover:text-zinc-100'
              }`}
            >
              All {GAMES_CATALOG.length}
            </button>

            {CATEGORIES.map((cat) => {
              const active = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    playClick();
                    setActiveCategory(cat.id);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                    active
                      ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-100'
                      : 'border-white/[0.07] bg-white/[0.02] text-zinc-400 hover:border-white/15 hover:text-zinc-100'
                  }`}
                >
                  <span aria-hidden="true">{cat.icon}</span>
                  <span>{cat.name}</span>
                </button>
              );
            })}
          </div>

          {/* Secondary Filter Row: Player Counts + Favorites Toggle + Result Count */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs text-zinc-500">
                <Users className="h-3.5 w-3.5" />
                Players:
              </span>
              {PLAYER_FILTERS.map((pf) => {
                const active = playerFilter === pf.id;
                return (
                  <button
                    key={pf.id}
                    type="button"
                    onClick={() => {
                      playClick();
                      setPlayerFilter(pf.id);
                    }}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      active
                        ? 'border-white/25 bg-white/15 text-white'
                        : 'border-white/[0.07] bg-transparent text-zinc-400 hover:border-white/15 hover:text-zinc-200'
                    }`}
                  >
                    {pf.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  playClick();
                  setFavoritesOnly((prev) => !prev);
                }}
                className={`ml-1 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
                  favoritesOnly
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                    : 'border-white/[0.07] bg-transparent text-zinc-400 hover:border-white/15 hover:text-zinc-200'
                }`}
              >
                <Star className={`h-3.5 w-3.5 ${favoritesOnly ? 'fill-amber-400 text-amber-400' : ''}`} />
                <span>Favorites</span>
                {favorites.length > 0 && (
                  <span className="font-mono text-[11px] opacity-80">{favorites.length}</span>
                )}
              </button>
            </div>

            <div className="text-xs text-zinc-500">
              Showing <span className="font-mono font-semibold text-zinc-200">{filteredGames.length}</span> of{' '}
              <span className="font-mono">{GAMES_CATALOG.length}</span> games
            </div>
          </div>
        </section>

        {/* Recently Played Quick Strip (only when no filters active) */}
        {recentGames.length > 0 &&
          !searchQuery &&
          activeCategory === 'all' &&
          playerFilter === 'all' &&
          !favoritesOnly && (
            <section className="mt-6">
              <div className="mb-2.5 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-zinc-500">
                <Clock className="h-3.5 w-3.5" />
                <span>Recently Played</span>
              </div>
              <div className="no-scrollbar flex items-center gap-2.5 overflow-x-auto pb-1">
                {recentGames.map((game) => (
                  <button
                    key={game.id}
                    type="button"
                    disabled={isConnecting}
                    onClick={() => handleCreatePrivateRoom(game)}
                    className="inline-flex shrink-0 items-center gap-2.5 rounded-xl border border-white/[0.07] bg-[#111115] px-3.5 py-2 text-left text-xs transition hover:border-white/20 hover:bg-[#17171E]"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: game.accentColor }}
                    />
                    <span className="font-medium text-zinc-200">{game.name}</span>
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                      {game.playerBadge}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

        {/* 100-Game Bento Grid */}
        <section className="mt-6">
          {filteredGames.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-white/10 bg-[#111115]/50 px-6 py-16 text-center">
              <p className="text-base font-medium text-zinc-200">No games match your filters.</p>
              <p className="mt-1 text-sm text-zinc-500">
                Try another keyword, player count, or category.
              </p>
              <button
                type="button"
                onClick={resetAllFilters}
                className="mt-4 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2 text-xs font-semibold text-zinc-100 transition hover:bg-white/[0.1]"
              >
                Show All {GAMES_CATALOG.length} Games
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filteredGames.map((game) => {
                const isFav = favoriteSet.has(game.id);
                const categoryInfo = CATEGORY_MAP.get(game.category);

                return (
                  <article
                    key={game.id}
                    className="bento-card group relative flex flex-col justify-between overflow-hidden p-4"
                  >
                    {/* Subtle top accent hairline */}
                    <div
                      className="pointer-events-none absolute inset-x-0 top-0 h-[2px] opacity-60 transition-opacity group-hover:opacity-100"
                      style={{ backgroundColor: game.accentColor }}
                    />

                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="truncate text-[15px] font-semibold tracking-tight text-zinc-100">
                            {game.name}
                          </h2>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-200">
                              {game.playerBadge}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.06] bg-white/[0.02] px-2 py-0.5 text-[11px] text-zinc-400">
                              <span aria-hidden="true">{categoryInfo?.icon}</span>
                              <span>{categoryInfo?.name ?? game.category}</span>
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleToggleFavorite(game.id)}
                          className={`rounded-lg p-1.5 transition ${
                            isFav
                              ? 'bg-amber-500/15 text-amber-400'
                              : 'text-zinc-600 hover:bg-white/[0.06] hover:text-zinc-300'
                          }`}
                          aria-label={isFav ? `Remove ${game.name} from favorites` : `Favorite ${game.name}`}
                          title={isFav ? 'Remove from favorites' : 'Add to favorites'}
                        >
                          <Star className={`h-4 w-4 ${isFav ? 'fill-amber-400' : ''}`} />
                        </button>
                      </div>

                      <p
                        className="mt-3 line-clamp-2 text-xs leading-relaxed text-zinc-400"
                        title={game.rulesShort}
                      >
                        {game.rulesShort}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isConnecting}
                      onClick={() => handleCreatePrivateRoom(game)}
                      className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-xs font-semibold text-zinc-100 transition hover:border-indigo-400/50 hover:bg-indigo-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span>Create Private Room</span>
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <GitHubWebHubModal isOpen={hubOpen} onClose={() => setHubOpen(false)} />
    </div>
  );
}

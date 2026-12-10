import { useEffect, useMemo, useState } from 'react';
import {
  EXTERNAL_MULTIPLAYER_GAMES,
  type ExternalMultiplayerGame,
} from '@omniplay/shared';
import {
  Code2,
  ExternalLink,
  Globe,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { playClick } from '../services/audio';

export interface GitHubWebHubModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type HubCategoryFilter = 'All' | ExternalMultiplayerGame['category'];

const HUB_CATEGORIES: HubCategoryFilter[] = [
  'All',
  'Board & Chess',
  'Word & Party',
  'Card & Tabletop',
  'Arcade & .io',
  'Open-Source GitHub',
];

export function GitHubWebHubModal({ isOpen, onClose }: GitHubWebHubModalProps) {
  const [selectedCategory, setSelectedCategory] = useState<HubCategoryFilter>('All');
  const [openSourceOnly, setOpenSourceOnly] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    return EXTERNAL_MULTIPLAYER_GAMES.filter((game) => {
      if (selectedCategory !== 'All' && game.category !== selectedCategory) {
        return false;
      }
      if (openSourceOnly && !game.openSource) {
        return false;
      }
      if (!q) return true;
      return (
        game.name.toLowerCase().includes(q) ||
        game.category.toLowerCase().includes(q) ||
        game.howToPlayWithFriends.toLowerCase().includes(q)
      );
    });
  }, [selectedCategory, openSourceOnly, query]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="github-web-hub-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          playClick();
          onClose();
        }
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#101014] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] px-6 py-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-indigo-400">
              <Globe className="h-3.5 w-3.5" />
              <span>Curated External Directory</span>
            </div>
            <h2
              id="github-web-hub-title"
              className="mt-1 text-xl font-semibold tracking-tight text-zinc-100"
            >
              GitHub &amp; Web Multiplayer Hub
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              {EXTERNAL_MULTIPLAYER_GAMES.length} verified browser games &amp; open-source
              repositories you can launch instantly with friends.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              playClick();
              onClose();
            }}
            className="rounded-xl border border-white/10 bg-white/[0.03] p-2 text-zinc-400 transition hover:border-white/20 hover:bg-white/[0.08] hover:text-zinc-100"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Filters */}
        <div className="flex flex-col gap-3 border-b border-white/[0.06] bg-white/[0.015] px-6 py-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search Lichess, Codenames, Poker Now, GitHub repos..."
                className="w-full rounded-xl border border-white/10 bg-[#09090B] py-2 pl-10 pr-4 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                playClick();
                setOpenSourceOnly((prev) => !prev);
              }}
              className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                openSourceOnly
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/20 hover:text-white'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Open Source Only</span>
            </button>
          </div>

          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
            {HUB_CATEGORIES.map((category) => {
              const active = selectedCategory === category;
              const count =
                category === 'All'
                  ? EXTERNAL_MULTIPLAYER_GAMES.length
                  : EXTERNAL_MULTIPLAYER_GAMES.filter((g) => g.category === category).length;

              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => {
                    playClick();
                    setSelectedCategory(category);
                  }}
                  className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-200'
                      : 'border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:border-white/15 hover:text-zinc-200'
                  }`}
                >
                  {category} <span className="ml-1 opacity-65">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Grid */}
        <div className="flex-1 overflow-y-auto p-6">
          {filteredGames.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 py-14 text-center">
              <p className="text-sm font-medium text-zinc-300">No external games match your filter.</p>
              <button
                type="button"
                onClick={() => {
                  playClick();
                  setSelectedCategory('All');
                  setOpenSourceOnly(false);
                  setQuery('');
                }}
                className="mt-3 rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.08]"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredGames.map((game) => (
                <article
                  key={game.id}
                  className="bento-card flex flex-col justify-between p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-semibold text-zinc-100">{game.name}</h3>
                      {game.openSource && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
                          <Sparkles className="h-2.5 w-2.5" />
                          OSS
                        </span>
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-zinc-300">
                        {game.category}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-zinc-400">
                        <Users className="h-3 w-3" />
                        {game.players}
                      </span>
                    </div>

                    <div className="mt-3 rounded-xl border border-white/[0.06] bg-black/30 p-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        How to Play with Friends
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                        {game.howToPlayWithFriends}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center gap-2">
                    <a
                      href={game.liveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => playClick()}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-500 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-400"
                    >
                      <span>Launch Site</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    {game.githubUrl && (
                      <a
                        href={game.githubUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => playClick()}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.09]"
                        title="View GitHub Source Code"
                      >
                        <Code2 className="h-3.5 w-3.5" />
                        <span>GitHub</span>
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

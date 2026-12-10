import { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Gamepad2,
  Globe,
  Keyboard,
  Link2,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tablet,
  X,
} from 'lucide-react';
import type { DeviceMode } from '../hooks/useDeviceMode';
import { playClick } from '../services/audio';

export const TOUR_STORAGE_KEY = 'omniplay_tour_seen_v1';

export function hasSeenTour(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(TOUR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTourSeen(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(TOUR_STORAGE_KEY, '1');
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export interface GuidedTourModalProps {
  isOpen: boolean;
  onClose: () => void;
  deviceMode: DeviceMode;
}

interface TourStep {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  accent: string;
  highlights: string[];
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'device-ready',
    badge: 'Step 1 of 5 · Smart Controls',
    title: 'Auto-Detected Device Ready',
    subtitle:
      'OmniPlay Club adapts to your screen and input hardware automatically—no manual setup required.',
    accent: 'from-indigo-500/20 to-cyan-500/20 border-indigo-400/30',
    highlights: [
      'Phone & Tablet: Floating Swipe Pad, Virtual D-Pad, and thumb-friendly Action button appear automatically in real-time rooms.',
      'PC & Mac: Full keyboard shortcuts (WASD / Arrow keys, Space / Enter to act) and precision mouse controls.',
    ],
  },
  {
    id: '200-games',
    badge: 'Step 2 of 5 · Built-In Library',
    title: '200 Real-World Games',
    subtitle:
      'Every classic and party favorite is built right in and ready to launch in under a second.',
    accent: 'from-emerald-500/20 to-teal-500/20 border-emerald-400/30',
    highlights: [
      'Board & Strategy: Chess, Ludo, Sub City Tycoon, Strategy Grids, Battleship, and Tabletop Classics.',
      'Party & Fast Action: Cards, Word & Trivia, Puzzle Races, and 2D Arcade arenas.',
    ],
  },
  {
    id: 'private-rooms',
    badge: 'Step 3 of 5 · Private Hangouts',
    title: 'Zero-Noise Private Friend Rooms',
    subtitle:
      'No public matchmaking spam, no accounts required, and no noisy lobbies—just your crew.',
    accent: 'from-violet-500/20 to-fuchsia-500/20 border-violet-400/30',
    highlights: [
      'Create a 4-character room code in one tap.',
      'Invite 2, 3, or 8+ friends with a single 1-click invite link.',
    ],
  },
  {
    id: 'bots-switching',
    badge: 'Step 4 of 5 · Seamless Flow',
    title: 'AI Bots, Rematch & Live Game Switching',
    subtitle:
      'Keep the momentum going all night without ever breaking up the room.',
    accent: 'from-amber-500/20 to-orange-500/20 border-amber-400/30',
    highlights: [
      'Add smart AI Bots anytime to fill empty seats or practice solo.',
      'Instant Rematch or switch the whole room to any of the 200 games live—without re-inviting anyone.',
    ],
  },
  {
    id: 'external-hub',
    badge: 'Step 5 of 5 · Open Web Hub',
    title: '25+ External GitHub & Web Multiplayer Games',
    subtitle:
      'Discover curated open-source and browser multiplayer legends right from the Club hub.',
    accent: 'from-sky-500/20 to-blue-500/20 border-sky-400/30',
    highlights: [
      'Direct launch links for Lichess, Codenames, Skribbl, Poker Now, OpenFront, Suroi, and more.',
      'Filtered by category with quick friend-invite tips for every game.',
    ],
  },
];

const DEVICE_META: Record<
  DeviceMode,
  { label: string; description: string }
> = {
  phone: {
    label: 'Phone Detected',
    description: 'Touch Gestures + Floating Swipe/D-Pad enabled',
  },
  tablet: {
    label: 'Tablet Detected',
    description: 'Touch Gestures + Adaptive Split Layout enabled',
  },
  desktop: {
    label: 'Desktop PC Detected',
    description: 'Keyboard (WASD / Arrows) + Mouse Controls active',
  },
};

export function GuidedTourModal({
  isOpen,
  onClose,
  deviceMode,
}: GuidedTourModalProps) {
  const [stepIndex, setStepIndex] = useState<number>(0);

  useEffect(() => {
    if (isOpen) {
      setStepIndex(0);
    }
  }, [isOpen]);

  const handleFinish = useCallback(() => {
    markTourSeen();
    playClick();
    onClose();
  }, [onClose]);

  const handleNext = useCallback(() => {
    playClick();
    if (stepIndex >= TOUR_STEPS.length - 1) {
      markTourSeen();
      onClose();
    } else {
      setStepIndex((prev) => Math.min(TOUR_STEPS.length - 1, prev + 1));
    }
  }, [stepIndex, onClose]);

  const handleBack = useCallback(() => {
    playClick();
    setStepIndex((prev) => Math.max(0, prev - 1));
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleFinish();
      } else if (event.key === 'ArrowRight') {
        handleNext();
      } else if (event.key === 'ArrowLeft') {
        handleBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleFinish, handleNext, handleBack]);

  if (!isOpen) return null;

  const step = TOUR_STEPS[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TOUR_STEPS.length - 1;
  const deviceInfo = DEVICE_META[deviceMode];

  const renderStepIcon = () => {
    switch (step.id) {
      case 'device-ready':
        if (deviceMode === 'phone') return <Smartphone className="h-6 w-6 text-indigo-300" />;
        if (deviceMode === 'tablet') return <Tablet className="h-6 w-6 text-indigo-300" />;
        return <Monitor className="h-6 w-6 text-indigo-300" />;
      case '200-games':
        return <Gamepad2 className="h-6 w-6 text-emerald-300" />;
      case 'private-rooms':
        return <ShieldCheck className="h-6 w-6 text-violet-300" />;
      case 'bots-switching':
        return <RefreshCw className="h-6 w-6 text-amber-300" />;
      case 'external-hub':
        return <Globe className="h-6 w-6 text-sky-300" />;
      default:
        return <Sparkles className="h-6 w-6 text-indigo-300" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guided-tour-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleFinish();
        }
      }}
    >
      <div className="relative w-full max-w-xl overflow-hidden rounded-3xl border border-white/15 bg-[#111116] text-slate-100 shadow-2xl transition-all duration-200">
        {/* Top Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                OmniPlay Club Tour
              </p>
              <p className="text-[11px] text-slate-400">{step.badge}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleFinish}
            aria-label="Close tour"
            className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Animated Step Body */}
        <div key={step.id} className="space-y-5 px-6 py-6 transition-opacity duration-200">
          <div
            className={`flex items-start gap-4 rounded-2xl border bg-gradient-to-br p-4 ${step.accent}`}
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-950/60 border border-white/10">
              {renderStepIcon()}
            </div>
            <div className="space-y-1">
              <h2 id="guided-tour-title" className="text-lg font-bold text-white">
                {step.title}
              </h2>
              <p className="text-sm leading-relaxed text-slate-300">
                {step.subtitle}
              </p>
            </div>
          </div>

          {/* Step 1: Device Comparison Cards */}
          {step.id === 'device-ready' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-3.5 py-2.5 text-xs">
                <span className="font-semibold text-indigo-200">
                  {deviceInfo.label}
                </span>
                <span className="text-slate-300">{deviceInfo.description}</span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div
                  className={`rounded-2xl border p-3.5 transition ${
                    deviceMode === 'phone' || deviceMode === 'tablet'
                      ? 'border-cyan-400/50 bg-cyan-500/10'
                      : 'border-white/10 bg-white/[0.03]'
                  }`}
                >
                  <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-white">
                    <Smartphone className="h-4 w-4 text-cyan-300" />
                    <span>Phone & Tablet</span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-300">
                    4-way Swipe Pad, Virtual D-Pad, and Action button float cleanly at the bottom and collapse into a tiny pill anytime.
                  </p>
                </div>

                <div
                  className={`rounded-2xl border p-3.5 transition ${
                    deviceMode === 'desktop'
                      ? 'border-indigo-400/50 bg-indigo-500/10'
                      : 'border-white/10 bg-white/[0.03]'
                  }`}
                >
                  <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-white">
                    <Keyboard className="h-4 w-4 text-indigo-300" />
                    <span>PC Keyboard & Mouse</span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-300">
                    Use WASD or Arrow keys to move, Space/Enter for quick actions, and mouse click/drag on boards and canvases.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Step 2: Category Pills */}
          {step.id === '200-games' && (
            <div className="flex flex-wrap gap-2">
              {[
                'Chess',
                'Ludo',
                'Sub City Tycoon',
                'Cards',
                'Strategy',
                'Word',
                'Puzzle',
                '2D Arcade',
              ].map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-200"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* Step 3: 4-Char Code Visual */}
          {step.id === 'private-rooms' && (
            <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="rounded-xl border border-violet-400/30 bg-violet-500/15 px-3 py-1.5 font-mono text-sm font-bold tracking-widest text-violet-200">
                  K7Q2
                </span>
                <span className="text-xs text-slate-300">
                  Instant private room for 2, 3, or 8+ friends
                </span>
              </div>
              <span className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-medium text-slate-200">
                <Link2 className="h-3.5 w-3.5 text-violet-300" />
                1-Click Link
              </span>
            </div>
          )}

          {/* Step 4: Bot & Switch Badges */}
          {step.id === 'bots-switching' && (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                <Bot className="mx-auto mb-1 h-4 w-4 text-amber-300" />
                <p className="text-[11px] font-semibold text-white">AI Bots</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                <RefreshCw className="mx-auto mb-1 h-4 w-4 text-amber-300" />
                <p className="text-[11px] font-semibold text-white">1-Tap Rematch</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                <Gamepad2 className="mx-auto mb-1 h-4 w-4 text-amber-300" />
                <p className="text-[11px] font-semibold text-white">Live Switch</p>
              </div>
            </div>
          )}

          {/* Step 5: External Games Pills */}
          {step.id === 'external-hub' && (
            <div className="flex flex-wrap gap-2">
              {[
                'Lichess',
                'Codenames',
                'Skribbl',
                'Poker Now',
                'OpenFront',
                'Suroi',
              ].map((ext) => (
                <span
                  key={ext}
                  className="rounded-full border border-sky-400/25 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-200"
                >
                  {ext}
                </span>
              ))}
            </div>
          )}

          {/* Bullet Highlights */}
          <ul className="space-y-2">
            {step.highlights.map((item) => (
              <li
                key={item}
                className="flex items-start gap-2.5 rounded-xl border border-white/5 bg-white/[0.02] px-3.5 py-2.5 text-xs leading-relaxed text-slate-300"
              >
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Footer Navigation & Progress Dots */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-black/30 px-6 py-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleFinish}
              className="rounded-xl px-3 py-2 text-xs font-medium text-slate-400 transition hover:bg-white/5 hover:text-slate-200"
            >
              Skip
            </button>
          </div>

          {/* Step Progress Dots */}
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Tour steps">
            {TOUR_STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                aria-label={`Go to step ${idx + 1}: ${s.title}`}
                aria-selected={idx === stepIndex}
                onClick={() => {
                  playClick();
                  setStepIndex(idx);
                }}
                className={`h-2 rounded-full transition-all ${
                  idx === stepIndex
                    ? 'w-6 bg-indigo-400'
                    : 'w-2 bg-white/20 hover:bg-white/40'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleBack}
              disabled={isFirst}
              className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
              Back
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:bg-indigo-400 active:scale-95"
            >
              {isLast ? 'Start Playing' : 'Next'}
              {!isLast && <ChevronRight className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

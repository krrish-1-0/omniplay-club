import { useCallback, useEffect, useRef, useState } from 'react';
import type { Room } from 'colyseus.js';
import type { EngineType } from '@omniplay/shared';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Gamepad2,
  Hand,
  Zap,
} from 'lucide-react';
import { useDeviceMode, useSwipeGesture, type DeviceMode } from '../hooks/useDeviceMode';

export const SUPPORTED_TOUCH_ENGINES: ReadonlySet<string> = new Set<string>([
  'arcade_2d',
  'puzzle_race',
  'word_trivia',
  'ludo',
]);

export type DirectionKey = 'up' | 'down' | 'left' | 'right';

export interface TouchGesturePadProps {
  room: Room | null | undefined;
  engineType: EngineType | string;
  deviceMode?: DeviceMode;
  forceVisible?: boolean;
  defaultCollapsed?: boolean;
  onDirection?: (dx: number, dy: number, dir: DirectionKey) => void;
  onAction?: () => void;
}

const DIRECTION_VECTORS: Record<DirectionKey, { dx: number; dy: number }> = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

function triggerHaptic(durationMs = 12): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Ignore vibration permission/support errors
  }
}

export function TouchGesturePad({
  room,
  engineType,
  deviceMode: deviceModeOverride,
  forceVisible = false,
  defaultCollapsed = false,
  onDirection,
  onAction,
}: TouchGesturePadProps) {
  const detected = useDeviceMode();
  const activeDeviceMode = deviceModeOverride ?? detected.deviceMode;

  const isSupportedRoom = SUPPORTED_TOUCH_ENGINES.has(engineType);
  const shouldRender =
    isSupportedRoom &&
    (forceVisible || activeDeviceMode === 'phone' || activeDeviceMode === 'tablet');

  const [isCollapsed, setIsCollapsed] = useState<boolean>(defaultCollapsed);
  const [activeDir, setActiveDir] = useState<DirectionKey | null>(null);
  const [swipeFeedback, setSwipeFeedback] = useState<DirectionKey | null>(null);
  const [actionPulse, setActionPulse] = useState<boolean>(false);

  const swipePadRef = useRef<HTMLDivElement | null>(null);
  const dirTimerRef = useRef<number | null>(null);
  const swipeTimerRef = useRef<number | null>(null);
  const actionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (dirTimerRef.current !== null) window.clearTimeout(dirTimerRef.current);
      if (swipeTimerRef.current !== null) window.clearTimeout(swipeTimerRef.current);
      if (actionTimerRef.current !== null) window.clearTimeout(actionTimerRef.current);
    };
  }, []);

  const emitDirection = useCallback(
    (dir: DirectionKey, source: 'dpad' | 'swipe') => {
      const { dx, dy } = DIRECTION_VECTORS[dir];
      triggerHaptic(10);

      setActiveDir(dir);
      if (dirTimerRef.current !== null) window.clearTimeout(dirTimerRef.current);
      dirTimerRef.current = window.setTimeout(() => setActiveDir(null), 160);

      if (source === 'swipe') {
        setSwipeFeedback(dir);
        if (swipeTimerRef.current !== null) window.clearTimeout(swipeTimerRef.current);
        swipeTimerRef.current = window.setTimeout(() => setSwipeFeedback(null), 260);
      }

      if (room) {
        room.send('input', {
          dx,
          dy,
          dir,
          up: dy < 0,
          down: dy > 0,
          left: dx < 0,
          right: dx > 0,
          source,
        });
      }

      onDirection?.(dx, dy, dir);
    },
    [room, onDirection],
  );

  const emitAction = useCallback(() => {
    triggerHaptic(16);
    setActionPulse(true);
    if (actionTimerRef.current !== null) window.clearTimeout(actionTimerRef.current);
    actionTimerRef.current = window.setTimeout(() => setActionPulse(false), 200);

    if (room) {
      room.send('action', {
        type: 'primary',
        pressed: true,
        source: 'touch_pad',
      });
    }

    onAction?.();
  }, [room, onAction]);

  useSwipeGesture(swipePadRef, {
    onSwipeLeft: () => emitDirection('left', 'swipe'),
    onSwipeRight: () => emitDirection('right', 'swipe'),
    onSwipeUp: () => emitDirection('up', 'swipe'),
    onSwipeDown: () => emitDirection('down', 'swipe'),
  });

  if (!shouldRender) return null;

  if (isCollapsed) {
    return (
      <div className="fixed bottom-4 right-4 z-40 pointer-events-auto">
        <button
          type="button"
          onClick={() => {
            triggerHaptic(8);
            setIsCollapsed(false);
          }}
          aria-label="Expand touch controls"
          className="group flex items-center gap-2 rounded-full border border-white/15 bg-slate-950/80 px-3.5 py-2 text-xs font-semibold text-slate-100 shadow-lg backdrop-blur-md transition-all hover:border-indigo-400/50 hover:bg-slate-900 active:scale-95"
        >
          <Gamepad2 className="h-4 w-4 text-indigo-400 transition-transform group-hover:scale-110" />
          <span>Touch Pad</span>
          <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
        </button>
      </div>
    );
  }

  const dpadBtnClass = (dir: DirectionKey) =>
    `flex h-10 w-10 items-center justify-center rounded-xl border transition-all duration-75 select-none touch-manipulation ${
      activeDir === dir
        ? 'scale-90 border-indigo-400 bg-indigo-500/40 text-white shadow-[0_0_16px_rgba(99,102,241,0.55)]'
        : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 active:scale-90'
    }`;

  return (
    <div
      className="fixed bottom-3 inset-x-3 z-40 flex justify-center pointer-events-none"
      role="region"
      aria-label="Mobile touch gesture controls"
    >
      <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-white/15 bg-slate-950/75 p-3 shadow-2xl backdrop-blur-md">
        <div className="mb-2 flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
            <Gamepad2 className="h-3.5 w-3.5 text-indigo-400" />
            <span>Touch Controls</span>
            <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-slate-400">
              {activeDeviceMode}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              setIsCollapsed(true);
            }}
            aria-label="Minimize touch controls"
            className="flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:bg-white/10 active:scale-95"
          >
            <span>Hide</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3">
          {/* Virtual D-Pad */}
          <div className="grid grid-cols-3 gap-1" aria-label="Virtual D-Pad">
            <div />
            <button
              type="button"
              aria-label="Move Up"
              onPointerDown={() => emitDirection('up', 'dpad')}
              className={dpadBtnClass('up')}
            >
              <ArrowUp className="h-4 w-4" />
            </button>
            <div />

            <button
              type="button"
              aria-label="Move Left"
              onPointerDown={() => emitDirection('left', 'dpad')}
              className={dpadBtnClass('left')}
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/5 bg-white/[0.03]">
              <span className="h-2 w-2 rounded-full bg-indigo-400/50" />
            </div>
            <button
              type="button"
              aria-label="Move Right"
              onPointerDown={() => emitDirection('right', 'dpad')}
              className={dpadBtnClass('right')}
            >
              <ArrowRight className="h-4 w-4" />
            </button>

            <div />
            <button
              type="button"
              aria-label="Move Down"
              onPointerDown={() => emitDirection('down', 'dpad')}
              className={dpadBtnClass('down')}
            >
              <ArrowDown className="h-4 w-4" />
            </button>
            <div />
          </div>

          {/* 4-Way Swipe Pad */}
          <div
            ref={swipePadRef}
            aria-label="Swipe gesture pad"
            className={`relative flex h-28 flex-1 touch-none select-none flex-col items-center justify-center rounded-xl border transition-all ${
              swipeFeedback
                ? 'border-cyan-400/70 bg-cyan-500/15 shadow-[0_0_20px_rgba(34,211,238,0.25)]'
                : 'border-dashed border-white/15 bg-white/[0.04]'
            }`}
          >
            <Hand
              className={`h-5 w-5 transition-transform duration-150 ${
                swipeFeedback ? 'scale-110 text-cyan-300' : 'text-slate-400'
              }`}
            />
            <span className="mt-1 text-[11px] font-medium text-slate-300">
              {swipeFeedback ? `Swiped ${swipeFeedback.toUpperCase()}` : 'Swipe Pad'}
            </span>
            <span className="text-[10px] text-slate-500">4-way gesture</span>
          </div>

          {/* Primary Action Button */}
          <button
            type="button"
            aria-label="Action button"
            onPointerDown={emitAction}
            className={`relative flex h-20 w-20 shrink-0 touch-manipulation select-none flex-col items-center justify-center rounded-full border-2 font-bold transition-all duration-100 ${
              actionPulse
                ? 'scale-90 border-emerald-300 bg-emerald-500/40 text-white shadow-[0_0_24px_rgba(16,185,129,0.65)]'
                : 'border-indigo-400/50 bg-indigo-500/25 text-indigo-100 shadow-lg hover:bg-indigo-500/35 active:scale-90'
            }`}
          >
            {actionPulse && (
              <span className="pointer-events-none absolute inset-0 animate-ping rounded-full border border-emerald-300/60" />
            )}
            <Zap className="h-6 w-6" />
            <span className="mt-0.5 text-[11px] tracking-wider uppercase">Action</span>
          </button>
        </div>
      </div>
    </div>
  );
}

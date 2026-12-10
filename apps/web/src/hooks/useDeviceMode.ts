import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export type DeviceMode = 'phone' | 'tablet' | 'desktop';

export interface DeviceModeState {
  deviceMode: DeviceMode;
  isTouch: boolean;
  screenWidth: number;
}

export interface SwipeHandlers {
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  onSwipeUp?: () => void;
  onSwipeDown?: () => void;
}

export interface SwipeOptions {
  threshold?: number;
  maxDurationMs?: number;
}

function detectDeviceState(): DeviceModeState {
  if (typeof window === 'undefined') {
    return {
      deviceMode: 'desktop',
      isTouch: false,
      screenWidth: 1280,
    };
  }

  const screenWidth = window.innerWidth;
  const hasCoarsePointer =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false;
  const maxTouchPoints =
    typeof navigator !== 'undefined' && typeof navigator.maxTouchPoints === 'number'
      ? navigator.maxTouchPoints
      : 0;
  const isTouch = hasCoarsePointer || maxTouchPoints > 0 || 'ontouchstart' in window;

  let deviceMode: DeviceMode = 'desktop';
  if (screenWidth < 640 || (screenWidth < 768 && isTouch)) {
    deviceMode = 'phone';
  } else if (screenWidth < 1024 || (isTouch && hasCoarsePointer && screenWidth <= 1280)) {
    deviceMode = 'tablet';
  }

  return {
    deviceMode,
    isTouch,
    screenWidth,
  };
}

export function useDeviceMode(): DeviceModeState {
  const [state, setState] = useState<DeviceModeState>(() => detectDeviceState());

  const refresh = useCallback(() => {
    const next = detectDeviceState();
    setState((prev) => {
      if (
        prev.deviceMode === next.deviceMode &&
        prev.isTouch === next.isTouch &&
        prev.screenWidth === next.screenWidth
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    refresh();
    window.addEventListener('resize', refresh, { passive: true });
    window.addEventListener('orientationchange', refresh, { passive: true });

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)')
        : null;

    if (mediaQuery && typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', refresh);
    }

    return () => {
      window.removeEventListener('resize', refresh);
      window.removeEventListener('orientationchange', refresh);
      if (mediaQuery && typeof mediaQuery.removeEventListener === 'function') {
        mediaQuery.removeEventListener('change', refresh);
      }
    };
  }, [refresh]);

  return state;
}

interface PointerOrigin {
  pointerId: number;
  x: number;
  y: number;
  time: number;
}

export function useSwipeGesture<T extends HTMLElement = HTMLElement>(
  ref: RefObject<T | null>,
  handlers: SwipeHandlers,
  options: SwipeOptions = {},
): void {
  const threshold = options.threshold ?? 28;
  const maxDurationMs = options.maxDurationMs ?? 650;

  const handlersRef = useRef<SwipeHandlers>(handlers);
  handlersRef.current = handlers;

  const originRef = useRef<PointerOrigin | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      originRef.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        time: performance.now(),
      };
    };

    const handlePointerUp = (event: PointerEvent) => {
      const origin = originRef.current;
      originRef.current = null;
      if (!origin || origin.pointerId !== event.pointerId) return;

      const elapsed = performance.now() - origin.time;
      if (elapsed > maxDurationMs) return;

      const dx = event.clientX - origin.x;
      const dy = event.clientY - origin.y;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (Math.max(absX, absY) < threshold) return;

      if (absX >= absY) {
        if (dx > 0) {
          handlersRef.current.onSwipeRight?.();
        } else {
          handlersRef.current.onSwipeLeft?.();
        }
      } else if (dy > 0) {
        handlersRef.current.onSwipeDown?.();
      } else {
        handlersRef.current.onSwipeUp?.();
      }
    };

    const handlePointerCancel = () => {
      originRef.current = null;
    };

    el.addEventListener('pointerdown', handlePointerDown, { passive: true });
    el.addEventListener('pointerup', handlePointerUp, { passive: true });
    el.addEventListener('pointercancel', handlePointerCancel, { passive: true });

    return () => {
      el.removeEventListener('pointerdown', handlePointerDown);
      el.removeEventListener('pointerup', handlePointerUp);
      el.removeEventListener('pointercancel', handlePointerCancel);
    };
  }, [ref, threshold, maxDurationMs]);
}

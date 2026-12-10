const MUTE_STORAGE_KEY = 'omniplay_club_muted';

let audioCtx: AudioContext | null = null;
let mutedCache: boolean | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {
      // Ignore autoplay resume errors prior to user gesture
    });
  }
  return audioCtx;
}

export function isMuted(): boolean {
  if (mutedCache !== null) return mutedCache;
  if (typeof window === 'undefined') return false;
  try {
    mutedCache = window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    mutedCache = false;
  }
  return mutedCache;
}

export function setMuted(muted: boolean): void {
  mutedCache = muted;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function toggleMute(): boolean {
  const next = !isMuted();
  setMuted(next);
  if (!next) {
    playClick();
  }
  return next;
}

function playTone(
  frequency: number,
  durationSec: number,
  options: {
    type?: OscillatorType;
    volume?: number;
    endFrequency?: number;
    delaySec?: number;
  } = {}
): void {
  if (isMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const {
    type = 'sine',
    volume = 0.08,
    endFrequency,
    delaySec = 0,
  } = options;

  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(frequency, now);
  if (endFrequency !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), now + durationSec);
  }

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.012, durationSec * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.01);
}

function playNoiseBurst(durationSec: number, volume = 0.05, delaySec = 0, filterFreq = 1800): void {
  if (isMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i += 1) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.45));
  }

  const now = ctx.currentTime + delaySec;
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(filterFreq, now);
  filter.Q.setValueAtTime(1.2, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  source.start(now);
}

/** Crisp tactile UI click */
export function playClick(): void {
  playTone(680, 0.045, { type: 'triangle', volume: 0.055, endFrequency: 420 });
}

/** Soft wooden/ceramic piece placement */
export function playMove(): void {
  playTone(320, 0.075, { type: 'sine', volume: 0.09, endFrequency: 210 });
  playNoiseBurst(0.025, 0.03, 0, 1200);
}

/** Deeper resonant capture/takedown thud */
export function playCapture(): void {
  playTone(210, 0.11, { type: 'triangle', volume: 0.11, endFrequency: 95 });
  playNoiseBurst(0.045, 0.055, 0, 900);
  playTone(520, 0.06, { type: 'sine', volume: 0.04, endFrequency: 260, delaySec: 0.015 });
}

/** Light cascading dice rattle */
export function playDice(): void {
  const offsets = [0, 0.045, 0.095, 0.15];
  const freqs = [1500, 1950, 1650, 2200];
  offsets.forEach((delay, idx) => {
    playNoiseBurst(0.035, 0.05, delay, freqs[idx]);
    playTone(340 + idx * 65, 0.03, {
      type: 'triangle',
      volume: 0.035,
      endFrequency: 220,
      delaySec: delay,
    });
  });
}

/** Crisp paper card flick */
export function playCard(): void {
  playNoiseBurst(0.055, 0.06, 0, 2600);
  playTone(540, 0.045, { type: 'sine', volume: 0.04, endFrequency: 780 });
}

/** Warm ascending victory arpeggio */
export function playWin(): void {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    playTone(freq, 0.24, {
      type: 'triangle',
      volume: 0.085,
      delaySec: idx * 0.085,
    });
  });
}

/** Gentle two-tone notification chime */
export function playNotify(): void {
  playTone(587.33, 0.1, { type: 'sine', volume: 0.065 });
  playTone(880, 0.14, { type: 'sine', volume: 0.065, delaySec: 0.085 });
}

export const sfx = {
  isMuted,
  setMuted,
  toggleMute,
  playClick,
  playMove,
  playCapture,
  playDice,
  playCard,
  playWin,
  playNotify,
};

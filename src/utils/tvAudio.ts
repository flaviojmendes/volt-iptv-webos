/**
 * Minimalist Synthesized 10-Foot TV UI Audio Engine (Web Audio API)
 * Zero external audio files, Chromium 53+ / LG webOS 4.0+ compatible.
 * Produces whisper-soft, tactile focus/select/back feedback cues and
 * automatically stays silent when disabled or during unprompted background updates.
 */

const LS_UI_SOUNDS = 'volt_ui_sounds_v1';

let audioCtx: AudioContext | null = null;
let unlocked = false;

export function isUiSoundsEnabled(): boolean {
  try {
    const val = localStorage.getItem(LS_UI_SOUNDS);
    return val === null ? true : val === '1';
  } catch {
    return true;
  }
}

export function setUiSoundsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(LS_UI_SOUNDS, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockTvAudio(): void {
  unlocked = true;
  getAudioContext();
}

function playTone(
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  peakGain: number,
  type: OscillatorType = 'triangle'
): void {
  if (!unlocked || !isUiSoundsEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.005);
  } catch {
    // Never break UI navigation if audio hardware is busy
  }
}

/** Whisper-soft tactile tick when moving D-Pad focus */
export function playFocusTick(): void {
  playTone(540, 380, 0.018, 0.035, 'triangle');
}

/** Crisp confirmation click when pressing OK / Enter */
export function playSelectClick(): void {
  playTone(720, 960, 0.028, 0.055, 'sine');
}

/** Subtle muted low tone when pressing Back */
export function playBackTick(): void {
  playTone(340, 220, 0.032, 0.045, 'triangle');
}

import type { CueKind } from '@tabletop/game-codenames/core';

const SOUND_MUTE_KEY = 'codenames-sound-muted-v1';
const CHAT_SOUND_MUTE_KEY = 'codenames-chat-sound-muted-v1';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

export function loadSoundMuted(): boolean {
  try {
    return window.localStorage.getItem(SOUND_MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveSoundMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(SOUND_MUTE_KEY, muted ? '1' : '0');
  } catch {
    return;
  }
}

export function loadChatSoundMuted(): boolean {
  try {
    return window.localStorage.getItem(CHAT_SOUND_MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveChatSoundMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(CHAT_SOUND_MUTE_KEY, muted ? '1' : '0');
  } catch {
    return;
  }
}

interface ToneStep {
  freq: number;
  delay: number;
  duration: number;
  gain: number;
  type?: OscillatorType;
}

function playTones(steps: readonly ToneStep[]): void {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }

  const startAt = ctx.currentTime;
  for (const step of steps) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = step.type ?? 'sine';
    osc.frequency.setValueAtTime(step.freq, startAt + step.delay);

    amp.gain.setValueAtTime(0.0001, startAt + step.delay);
    amp.gain.exponentialRampToValueAtTime(step.gain, startAt + step.delay + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, startAt + step.delay + step.duration);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(startAt + step.delay);
    osc.stop(startAt + step.delay + step.duration + 0.02);
  }
}

export function playCueSound(kind: CueKind, muted: boolean): void {
  if (muted) {
    return;
  }

  switch (kind) {
    case 'clue_submitted':
      playTones([
        { freq: 440, delay: 0, duration: 0.1, gain: 0.07, type: 'triangle' },
        { freq: 587.33, delay: 0.09, duration: 0.14, gain: 0.08, type: 'triangle' },
      ]);
      break;
    case 'captain_clue_edited':
      // Quick distinct chirp signaling captain's 10s typo fix
      playTones([
        { freq: 659.25, delay: 0, duration: 0.07, gain: 0.07, type: 'triangle' },
        { freq: 880, delay: 0.07, duration: 0.08, gain: 0.08, type: 'triangle' },
        { freq: 659.25, delay: 0.15, duration: 0.1, gain: 0.06, type: 'sine' },
      ]);
      break;
    case 'host_clue_edited':
      // Authoritative low-mid double chime for Host clue edit
      playTones([
        { freq: 329.63, delay: 0, duration: 0.11, gain: 0.08, type: 'square' },
        { freq: 493.88, delay: 0.11, duration: 0.16, gain: 0.07, type: 'triangle' },
      ]);
      break;
    case 'card_own':
      playTones([
        { freq: 523.25, delay: 0, duration: 0.08, gain: 0.07, type: 'sine' },
        { freq: 659.25, delay: 0.07, duration: 0.12, gain: 0.08, type: 'sine' },
      ]);
      break;
    case 'card_miss':
      playTones([
        { freq: 220, delay: 0, duration: 0.11, gain: 0.07, type: 'triangle' },
        { freq: 164.81, delay: 0.1, duration: 0.16, gain: 0.06, type: 'triangle' },
      ]);
      break;
    case 'card_assassin':
      playTones([
        { freq: 146.83, delay: 0, duration: 0.35, gain: 0.09, type: 'sawtooth' },
        { freq: 155.56, delay: 0.02, duration: 0.35, gain: 0.07, type: 'sawtooth' },
        { freq: 110, delay: 0.15, duration: 0.4, gain: 0.09, type: 'triangle' },
      ]);
      break;
    case 'dispute_filed':
      playTones([
        { freq: 783.99, delay: 0, duration: 0.1, gain: 0.08, type: 'sine' },
        { freq: 987.77, delay: 0.1, duration: 0.18, gain: 0.09, type: 'sine' },
      ]);
      break;
    case 'dispute_upheld':
      playTones([
        { freq: 440, delay: 0, duration: 0.12, gain: 0.07, type: 'triangle' },
        { freq: 311.13, delay: 0.11, duration: 0.2, gain: 0.08, type: 'triangle' },
      ]);
      break;
    case 'dispute_rejected':
      playTones([
        { freq: 392, delay: 0, duration: 0.09, gain: 0.05, type: 'sine' },
        { freq: 440, delay: 0.08, duration: 0.12, gain: 0.06, type: 'sine' },
      ]);
      break;
    case 'bonus_revealed':
      playTones([
        { freq: 587.33, delay: 0, duration: 0.08, gain: 0.07, type: 'triangle' },
        { freq: 783.99, delay: 0.08, duration: 0.09, gain: 0.08, type: 'triangle' },
        { freq: 987.77, delay: 0.16, duration: 0.15, gain: 0.08, type: 'sine' },
      ]);
      break;
    case 'game_won':
      playTones([
        { freq: 523.25, delay: 0, duration: 0.1, gain: 0.07, type: 'triangle' },
        { freq: 659.25, delay: 0.1, duration: 0.1, gain: 0.07, type: 'triangle' },
        { freq: 783.99, delay: 0.2, duration: 0.12, gain: 0.08, type: 'triangle' },
        { freq: 1046.5, delay: 0.31, duration: 0.28, gain: 0.09, type: 'sine' },
      ]);
      break;
  }
}

export function playUrgentTick(muted: boolean): void {
  if (muted) {
    return;
  }
  playTones([{ freq: 880, delay: 0, duration: 0.04, gain: 0.03, type: 'sine' }]);
}

export function playChatSendSound(muted: boolean): void {
  if (muted) {
    return;
  }
  playTones([
    { freq: 587.33, delay: 0, duration: 0.045, gain: 0.045, type: 'sine' },
    { freq: 783.99, delay: 0.035, duration: 0.06, gain: 0.04, type: 'sine' },
  ]);
}

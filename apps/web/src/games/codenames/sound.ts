import type { CueKind } from '@tabletop/game-codenames/core';

const SOUND_MUTE_KEY = 'codenames-sound-muted-v1';
const SOUND_VOLUME_KEY = 'codenames-sound-volume-v1';
const CHAT_SOUND_MUTE_KEY = 'codenames-chat-sound-muted-v1';

export type SoundId =
  | CueKind
  | 'urgent_tick'
  | 'card_pick'
  | 'end_turn_vote'
  | 'chat_send'
  | 'chat_receive'
  | 'ui_tap'
  | 'ui_open'
  | 'ui_close'
  | 'ui_confirm'
  | 'ui_error'
  | 'ui_pause'
  | 'ui_resume';

export type UiSoundKind =
  | 'tap'
  | 'open'
  | 'close'
  | 'confirm'
  | 'error'
  | 'pause'
  | 'resume';

interface SoundAsset {
  src: string;
  volume: number;
}

// 3 balanced tiers under the hood: quiet (0.24-0.34), medium (0.52-0.65), accent (0.72-0.85)
const SOUND_ASSETS: Record<SoundId, SoundAsset> = {
  // Digital / UI cues
  clue_submitted: { src: '/sounds/clue_submitted.mp3', volume: 0.55 },
  captain_clue_edited: { src: '/sounds/captain_clue_edited.mp3', volume: 0.55 },
  host_clue_edited: { src: '/sounds/host_clue_edited.mp3', volume: 0.65 },
  overtime_started: { src: '/sounds/overtime_started.mp3', volume: 0.62 },
  dispute_filed: { src: '/sounds/dispute_filed.mp3', volume: 0.80 },
  dispute_upheld: { src: '/sounds/dispute_upheld.mp3', volume: 0.72 },
  dispute_rejected: { src: '/sounds/dispute_rejected.mp3', volume: 0.55 },
  game_won: { src: '/sounds/game_won.mp3', volume: 0.85 },
  card_assassin: { src: '/sounds/card_assassin.mp3', volume: 0.85 },

  // Tactile card & table cues
  card_own: { src: '/sounds/card_own.mp3', volume: 0.62 },
  card_miss: { src: '/sounds/card_miss.mp3', volume: 0.58 },
  bonus_revealed: { src: '/sounds/bonus_revealed.mp3', volume: 0.65 },
  turn_passed: { src: '/sounds/turn_passed.mp3', volume: 0.52 },
  game_reshuffled: { src: '/sounds/game_reshuffled.mp3', volume: 0.62 },

  // Quiet / frequent UI cues (Tier 1)
  urgent_tick: { src: '/sounds/urgent_tick.mp3', volume: 0.24 },
  card_pick: { src: '/sounds/card_pick.mp3', volume: 0.30 },
  end_turn_vote: { src: '/sounds/end_turn_vote.mp3', volume: 0.34 },
  chat_send: { src: '/sounds/chat_send.mp3', volume: 0.28 },
  chat_receive: { src: '/sounds/chat_receive.mp3', volume: 0.30 },
  ui_tap: { src: '/sounds/ui_tap.mp3', volume: 0.22 },
  ui_open: { src: '/sounds/ui_open.mp3', volume: 0.20 },
  ui_close: { src: '/sounds/ui_close.mp3', volume: 0.20 },
  ui_confirm: { src: '/sounds/ui_confirm.mp3', volume: 0.26 },
  ui_error: { src: '/sounds/ui_error.mp3', volume: 0.28 },
  ui_pause: { src: '/sounds/ui_pause.mp3', volume: 0.30 },
  ui_resume: { src: '/sounds/ui_resume.mp3', volume: 0.30 },
};

let audioCtx: AudioContext | null = null;
let masterVolume = loadMasterVolume();
let soundMutedState = loadSoundMuted();
const bufferCache = new Map<SoundId, AudioBuffer>();
const pendingLoads = new Map<SoundId, Promise<AudioBuffer | null>>();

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

async function loadBuffer(id: SoundId): Promise<AudioBuffer | null> {
  const cached = bufferCache.get(id);
  if (cached) {
    return cached;
  }
  const existing = pendingLoads.get(id);
  if (existing) {
    return existing;
  }
  const ctx = getAudioContext();
  if (!ctx || typeof fetch !== 'function') {
    return null;
  }

  const task = fetch(SOUND_ASSETS[id].src)
    .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
    .then((buf) => ctx.decodeAudioData(buf))
    .then((decoded) => {
      bufferCache.set(id, decoded);
      pendingLoads.delete(id);
      return decoded;
    })
    .catch(() => {
      pendingLoads.delete(id);
      return null;
    });

  pendingLoads.set(id, task);
  return task;
}

export function preloadSounds(): void {
  if (typeof window === 'undefined') {
    return;
  }
  for (const id of Object.keys(SOUND_ASSETS) as SoundId[]) {
    void loadBuffer(id);
  }
}

function playSound(id: SoundId, muted: boolean, volumeScale = 1): void {
  if (muted || masterVolume <= 0 || typeof window === 'undefined') {
    return;
  }

  const asset = SOUND_ASSETS[id];
  const effectiveVolume = Math.max(0, Math.min(1, asset.volume * masterVolume * volumeScale));
  if (effectiveVolume <= 0) {
    return;
  }

  const ctx = getAudioContext();
  if (!ctx) {
    try {
      const audio = new Audio(asset.src);
      audio.volume = effectiveVolume;
      void audio.play().catch(() => undefined);
    } catch {
      return;
    }
    return;
  }

  const cached = bufferCache.get(id);
  if (cached) {
    playDecodedBuffer(ctx, cached, effectiveVolume);
    return;
  }

  void loadBuffer(id).then((decoded) => {
    if (decoded) {
      playDecodedBuffer(ctx, decoded, effectiveVolume);
    }
  });
}

function playDecodedBuffer(ctx: AudioContext, buffer: AudioBuffer, volume: number): void {
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  source.buffer = buffer;
  gain.gain.value = volume;
  source.connect(gain);
  gain.connect(ctx.destination);
  source.start(0);
}

export function loadSoundMuted(): boolean {
  try {
    return window.localStorage.getItem(SOUND_MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveSoundMuted(muted: boolean): void {
  soundMutedState = muted;
  try {
    window.localStorage.setItem(SOUND_MUTE_KEY, muted ? '1' : '0');
  } catch {
    return;
  }
}

export function loadMasterVolume(): number {
  if (typeof window === 'undefined') {
    return 0.8;
  }
  try {
    const raw = window.localStorage.getItem(SOUND_VOLUME_KEY);
    if (raw === null) {
      return 0.8;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      return 0.8;
    }
    return Math.max(0, Math.min(1, parsed));
  } catch {
    return 0.8;
  }
}

export function saveMasterVolume(volume: number): void {
  const clamped = Math.max(0, Math.min(1, volume));
  masterVolume = clamped;
  try {
    window.localStorage.setItem(SOUND_VOLUME_KEY, String(clamped));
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

export function playCueSound(kind: CueKind, muted: boolean): void {
  playSound(kind, muted);
}

export function playUrgentTick(muted: boolean): void {
  playSound('urgent_tick', muted);
}

export function playCardPickSound(muted: boolean, scale = 1): void {
  playSound('card_pick', muted, scale);
}

export function playEndTurnVoteSound(muted: boolean): void {
  playSound('end_turn_vote', muted);
}

export function playChatSendSound(muted: boolean): void {
  playSound('chat_send', muted);
}

export function playChatReceiveSound(muted: boolean): void {
  playSound('chat_receive', muted);
}

const UI_SOUND_MAP: Record<UiSoundKind, SoundId> = {
  tap: 'ui_tap',
  open: 'ui_open',
  close: 'ui_close',
  confirm: 'ui_confirm',
  error: 'ui_error',
  pause: 'ui_pause',
  resume: 'ui_resume',
};

export function playUiSound(kind: UiSoundKind, muted = soundMutedState): void {
  playSound(UI_SOUND_MAP[kind], muted);
}

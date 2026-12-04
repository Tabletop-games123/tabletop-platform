export interface SoundAssetSpec {
  src: string;
  volume: number;
  pitchJitter?: number;
  debounceMs?: number;
  replacePrevious?: boolean;
}

export interface PlaySoundOptions {
  muted?: boolean;
  volumeScale?: number;
}

const SOUND_MUTE_KEY = 'tabletop-sound-muted-v1';
const SOUND_VOLUME_KEY = 'tabletop-sound-volume-v1';
const CHAT_SOUND_MUTE_KEY = 'tabletop-chat-sound-muted-v1';

const LEGACY_SOUND_MUTE_KEY = 'codenames-sound-muted-v1';
const LEGACY_SOUND_VOLUME_KEY = 'codenames-sound-volume-v1';
const LEGACY_CHAT_SOUND_MUTE_KEY = 'codenames-chat-sound-muted-v1';

const DEFAULT_DEBOUNCE_MS = 45;
const DEFAULT_VOLUME = 0.8;

const registry = new Map<string, SoundAssetSpec>();
const bufferCache = new Map<string, AudioBuffer>();
const pendingLoads = new Map<string, Promise<AudioBuffer | null>>();
const lastPlayedAt = new Map<string, number>();
const activeSources = new Map<string, AudioBufferSourceNode>();

let audioCtx: AudioContext | null = null;
let masterVolume = loadMasterVolume();
let soundMutedState = loadSoundMuted();

function readWithMigration(newKey: string, legacyKey: string): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const current = window.localStorage.getItem(newKey);
    if (current !== null) {
      return current;
    }
    const legacy = window.localStorage.getItem(legacyKey);
    if (legacy !== null) {
      window.localStorage.setItem(newKey, legacy);
      return legacy;
    }
    return null;
  } catch {
    return null;
  }
}

export function registerSoundAssets(assets: Record<string, SoundAssetSpec>): void {
  for (const [id, spec] of Object.entries(assets)) {
    registry.set(id, spec);
  }
}

export function getRegisteredSoundAsset(id: string): SoundAssetSpec | undefined {
  return registry.get(id);
}

export function getAllRegisteredSoundAssets(): Record<string, SoundAssetSpec> {
  return Object.fromEntries(registry.entries());
}

export function loadSoundMuted(): boolean {
  const val = readWithMigration(SOUND_MUTE_KEY, LEGACY_SOUND_MUTE_KEY);
  return val === '1';
}

export function saveSoundMuted(muted: boolean): void {
  soundMutedState = muted;
  try {
    window.localStorage.setItem(SOUND_MUTE_KEY, muted ? '1' : '0');
    window.localStorage.setItem(LEGACY_SOUND_MUTE_KEY, muted ? '1' : '0');
  } catch {
    return;
  }
}

export function isSoundMuted(): boolean {
  return soundMutedState;
}

export function loadMasterVolume(): number {
  if (typeof window === 'undefined') {
    return DEFAULT_VOLUME;
  }
  const raw = readWithMigration(SOUND_VOLUME_KEY, LEGACY_SOUND_VOLUME_KEY);
  if (raw === null) {
    return DEFAULT_VOLUME;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_VOLUME;
  }
  return Math.max(0, Math.min(1, parsed));
}

export function saveMasterVolume(volume: number): void {
  const clamped = Math.max(0, Math.min(1, volume));
  masterVolume = clamped;
  try {
    window.localStorage.setItem(SOUND_VOLUME_KEY, String(clamped));
    window.localStorage.setItem(LEGACY_SOUND_VOLUME_KEY, String(clamped));
  } catch {
    return;
  }
}

export function loadChatSoundMuted(): boolean {
  const val = readWithMigration(CHAT_SOUND_MUTE_KEY, LEGACY_CHAT_SOUND_MUTE_KEY);
  return val === '1';
}

export function saveChatSoundMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(CHAT_SOUND_MUTE_KEY, muted ? '1' : '0');
    window.localStorage.setItem(LEGACY_CHAT_SOUND_MUTE_KEY, muted ? '1' : '0');
  } catch {
    return;
  }
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function isJsdomEnvironment(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const Ctor = window.AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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

async function loadBuffer(id: string): Promise<AudioBuffer | null> {
  const cached = bufferCache.get(id);
  if (cached) {
    return cached;
  }
  const existing = pendingLoads.get(id);
  if (existing) {
    return existing;
  }
  const spec = registry.get(id);
  const ctx = getAudioContext();
  if (!spec || !ctx || typeof fetch !== 'function') {
    return null;
  }

  const task = fetch(spec.src)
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

export function preloadAudioAssets(ids?: readonly string[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  const list = ids ?? Array.from(registry.keys());
  for (const id of list) {
    void loadBuffer(id);
  }
}

export function computePitchRate(jitter = 0): number {
  if (!jitter || jitter <= 0) {
    return 1;
  }
  return 1 + (Math.random() * 2 - 1) * jitter;
}

function playDecodedBuffer(
  id: string,
  ctx: AudioContext,
  buffer: AudioBuffer,
  volume: number,
  playbackRate: number,
  replacePrevious = false,
): void {
  if (replacePrevious) {
    const prev = activeSources.get(id);
    if (prev) {
      try {
        prev.stop();
      } catch {
        // Ignore if already stopped
      }
      activeSources.delete(id);
    }
  }
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  source.buffer = buffer;
  source.playbackRate.value = playbackRate;
  gain.gain.value = volume;
  source.connect(gain);
  gain.connect(ctx.destination);
  if (replacePrevious) {
    activeSources.set(id, source);
    source.onended = () => {
      if (activeSources.get(id) === source) {
        activeSources.delete(id);
      }
    };
  }
  source.start(0);
}

export function playAudioAsset(id: string, options: PlaySoundOptions = {}): boolean {
  const muted = options.muted ?? soundMutedState;
  const volumeScale = options.volumeScale ?? 1;

  if (muted || masterVolume <= 0 || typeof window === 'undefined') {
    return false;
  }

  const asset = registry.get(id);
  if (!asset) {
    return false;
  }

  const effectiveVolume = Math.max(0, Math.min(1, asset.volume * masterVolume * volumeScale));
  if (effectiveVolume <= 0) {
    return false;
  }

  const debounceMs = asset.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const now = nowMs();
  const prev = lastPlayedAt.get(id);
  if (prev !== undefined && now - prev < debounceMs) {
    return false;
  }
  lastPlayedAt.set(id, now);

  const rate = computePitchRate(asset.pitchJitter);
  const ctx = getAudioContext();
  if (!ctx) {
    if (isJsdomEnvironment()) {
      return true;
    }
    try {
      const audio = new Audio(asset.src);
      audio.volume = effectiveVolume;
      if (rate !== 1) {
        audio.playbackRate = rate;
      }
      void audio.play().catch(() => undefined);
    } catch {
      return false;
    }
    return true;
  }

  const cached = bufferCache.get(id);
  if (cached) {
    playDecodedBuffer(id, ctx, cached, effectiveVolume, rate, asset.replacePrevious);
    return true;
  }

  void loadBuffer(id).then((decoded) => {
    if (decoded) {
      playDecodedBuffer(id, ctx, decoded, effectiveVolume, rate, asset.replacePrevious);
    }
  });
  return true;
}

export function resetAudioEngineForTests(): void {
  lastPlayedAt.clear();
  activeSources.clear();
  bufferCache.clear();
  pendingLoads.clear();
  audioCtx = null;
  masterVolume = loadMasterVolume();
  soundMutedState = loadSoundMuted();
}

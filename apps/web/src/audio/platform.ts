import { isSoundMuted, playAudioAsset, registerSoundAssets, type SoundAssetSpec } from './engine';
import sources from './resolved-sources.json';

export type PlatformSoundId =
  | 'ui_tap'
  | 'ui_switch'
  | 'ui_error'
  | 'timer_urgent_tick'
  | 'timer_overtime'
  | 'chat_send'
  | 'chat_receive'
  | 'chat_mention'
  | 'chat_roll'
  | 'chat_flip';

export type UiSoundKind =
  | 'tap'
  | 'switch'
  | 'error';

export const PLATFORM_SOUND_ASSETS: Record<PlatformSoundId, SoundAssetSpec> = {
  // Tier 1: Quiet / frequent UI cues (0.12 - 0.18)
  ui_tap: { src: sources.ui_tap, volume: 0.12, pitchJitter: 0.04, debounceMs: 45 },
  ui_switch: { src: sources.ui_switch, volume: 0.13, debounceMs: 45 },
  ui_error: { src: sources.ui_error, volume: 0.16, debounceMs: 50 },
  timer_urgent_tick: {
    src: sources.timer_urgent_tick,
    volume: 0.14,
    pitchJitter: 0.03,
    debounceMs: 50,
    replacePrevious: true,
  },
  chat_send: { src: sources.chat_send, volume: 0.16, debounceMs: 45 },
  chat_receive: { src: sources.chat_receive, volume: 0.17, debounceMs: 50 },

  // Tier 2: Medium platform & chat events (0.28 - 0.38)
  timer_overtime: { src: sources.timer_overtime, volume: 0.36, debounceMs: 50 },
  chat_mention: { src: sources.chat_mention, volume: 0.30, debounceMs: 50 },
  chat_roll: { src: sources.chat_roll, volume: 0.30, debounceMs: 50 },
  chat_flip: { src: sources.chat_flip, volume: 0.28, debounceMs: 50 },
};

registerSoundAssets(PLATFORM_SOUND_ASSETS);

const UI_SOUND_MAP: Record<UiSoundKind, PlatformSoundId> = {
  tap: 'ui_tap',
  switch: 'ui_switch',
  error: 'ui_error',
};

export function playUiSound(kind: UiSoundKind, muted = isSoundMuted()): boolean {
  return playAudioAsset(UI_SOUND_MAP[kind], { muted });
}

export function playUrgentTick(muted = isSoundMuted()): boolean {
  return playAudioAsset('timer_urgent_tick', { muted });
}

export function playTimerOvertimeSound(muted = isSoundMuted()): boolean {
  return playAudioAsset('timer_overtime', { muted });
}

export function playChatSendSound(muted = isSoundMuted()): boolean {
  return playAudioAsset('chat_send', { muted });
}

export function playChatReceiveSound(muted = isSoundMuted()): boolean {
  return playAudioAsset('chat_receive', { muted });
}

export function playChatMentionSound(muted = isSoundMuted()): boolean {
  return playAudioAsset('chat_mention', { muted });
}

export function playChatRollSound(muted = isSoundMuted()): boolean {
  return playAudioAsset('chat_roll', { muted });
}

export function playChatFlipSound(muted = isSoundMuted()): boolean {
  return playAudioAsset('chat_flip', { muted });
}

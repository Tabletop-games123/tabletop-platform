import {
  loadChatSoundMuted,
  loadMasterVolume,
  loadSoundMuted,
  preloadAudioAssets,
  saveChatSoundMuted,
  saveMasterVolume,
  saveSoundMuted,
  playAudioAsset,
  resetAudioEngineForTests,
  computePitchRate,
  getRegisteredSoundAsset,
  getAllRegisteredSoundAssets,
  type PlaySoundOptions,
  type SoundAssetSpec,
} from './engine';
import {
  PLATFORM_SOUND_ASSETS,
  playChatFlipSound,
  playChatMentionSound,
  playChatReceiveSound,
  playChatRollSound,
  playChatSendSound,
  playTimerOvertimeSound,
  playUiSound,
  playUrgentTick,
  type PlatformSoundId,
  type UiSoundKind,
} from './platform';
import {
  CODENAMES_SOUND_ASSETS,
  playCardPickSound,
  playCueSound,
  type CodenamesSoundId,
} from './codenames';

export type SoundId = PlatformSoundId | CodenamesSoundId;

export const SOUND_ASSETS: Record<SoundId, SoundAssetSpec> = {
  ...PLATFORM_SOUND_ASSETS,
  ...CODENAMES_SOUND_ASSETS,
};

export function preloadSounds(): void {
  preloadAudioAssets(Object.keys(SOUND_ASSETS));
}

export {
  computePitchRate,
  getAllRegisteredSoundAssets,
  getRegisteredSoundAsset,
  loadChatSoundMuted,
  loadMasterVolume,
  loadSoundMuted,
  playAudioAsset,
  playCardPickSound,
  playChatFlipSound,
  playChatMentionSound,
  playChatReceiveSound,
  playChatRollSound,
  playChatSendSound,
  playCueSound,
  playTimerOvertimeSound,
  playUiSound,
  playUrgentTick,
  resetAudioEngineForTests,
  saveChatSoundMuted,
  saveMasterVolume,
  saveSoundMuted,
  PLATFORM_SOUND_ASSETS,
  CODENAMES_SOUND_ASSETS,
};
export type { CodenamesSoundId, PlatformSoundId, PlaySoundOptions, SoundAssetSpec, UiSoundKind };

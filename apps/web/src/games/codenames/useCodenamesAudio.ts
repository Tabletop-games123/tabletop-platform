import { useEffect, useRef } from 'react';
import {
  getRemainingTimerMs,
  isTimerPaused,
  type CodenamesView,
  type Team,
} from '@tabletop/game-codenames/core';
import type { ChatMentionsDTO } from '@tabletop/shared';
import {
  playCardPickSound,
  playChatFlipSound,
  playChatMentionSound,
  playChatReceiveSound,
  playChatRollSound,
  playCueSound,
  playUiSound,
  playUrgentTick,
  preloadSounds,
} from '../../audio';
import { isMessageMentioningMe } from '../../chat/mentions';

interface AudioChatMessage {
  id?: string;
  kind?: 'text' | 'claim' | 'system' | 'dice_roll' | 'coin_flip';
  senderId?: string | null;
  mentions?: ChatMentionsDTO | undefined;
}

interface UseCodenamesAudioOptions {
  view: CodenamesView | null;
  currentPlayerId: string | null | undefined;
  currentTeam?: Team | 'spectator' | null;
  soundMuted: boolean;
  chatSoundMuted: boolean;
  chatEnabled: boolean;
  chatOpen: boolean;
  messages: readonly AudioChatMessage[];
  mutedIds: readonly string[];
  errorCode: string | null;
  /** Пропустить первую синхронизацию при входе в существующую сетевую комнату. */
  skipInitialSnapshot?: boolean;
}

export function useCodenamesAudio({
  view,
  currentPlayerId,
  currentTeam = null,
  soundMuted,
  chatSoundMuted,
  chatEnabled,
  chatOpen,
  messages,
  mutedIds,
  errorCode,
  skipInitialSnapshot = false,
}: UseCodenamesAudioOptions): void {
  const initializedViewRef = useRef(!skipInitialSnapshot);
  const lastPlayedCueSeqRef = useRef<number>(0);
  const seenPingIdsRef = useRef<Set<string>>(new Set());
  const prevManualPausedRef = useRef<boolean | null>(null);
  const lastSeenMessageIdRef = useRef<string | null>(
    skipInitialSnapshot ? (messages[messages.length - 1]?.id ?? null) : null,
  );
  const prevErrorRef = useRef<string | null>(null);
  const lastUrgentSecRef = useRef<number>(-1);

  useEffect(() => {
    preloadSounds();
  }, []);

  // Фиксируем базовый снапшот при первом подключении к активной сетевой комнате,
  // чтобы не проигрывать старые события из истории.
  useEffect(() => {
    if (!view || initializedViewRef.current) {
      return;
    }
    initializedViewRef.current = true;
    lastPlayedCueSeqRef.current = view.lastCue?.seq ?? 0;
    for (const event of view.recentPingEvents) {
      seenPingIdsRef.current.add(event.id);
    }
    prevManualPausedRef.current = view.timer.manualPaused;
    lastSeenMessageIdRef.current = messages[messages.length - 1]?.id ?? null;
  }, [view, messages]);

  // Игровые события ядра (ход, шифр, спор, победа, решафл, овертайм)
  useEffect(() => {
    if (!initializedViewRef.current) {
      return;
    }
    if (!view?.lastCue) {
      lastPlayedCueSeqRef.current = 0;
      return;
    }
    if (view.lastCue.seq === lastPlayedCueSeqRef.current) {
      return;
    }
    lastPlayedCueSeqRef.current = view.lastCue.seq;
    playCueSound(view.lastCue.kind, soundMuted);
  }, [view?.lastCue, soundMuted]);

  // Тихий пинг/пик от тиммейта (чужие пинги соперников без звука)
  useEffect(() => {
    if (!view || !initializedViewRef.current) {
      return;
    }
    let hasTeammatePing = false;
    for (const event of view.recentPingEvents) {
      if (!seenPingIdsRef.current.has(event.id)) {
        seenPingIdsRef.current.add(event.id);
        if (!event.isOpponent && event.playerId !== currentPlayerId) {
          hasTeammatePing = true;
        }
      }
    }
    if (hasTeammatePing) {
      playCardPickSound(soundMuted, view.phase === 'clue' ? 0.5 : 1);
    }
  }, [view?.recentPingEvents, view?.phase, currentPlayerId, soundMuted, view]);

  // Постановка/снятие таймера с паузы
  useEffect(() => {
    if (!view || !initializedViewRef.current) {
      return;
    }
    const prev = prevManualPausedRef.current;
    const curr = view.timer.manualPaused;
    prevManualPausedRef.current = curr;
    if (prev !== null && prev !== curr) {
      playUiSound('switch', soundMuted);
    }
  }, [view?.timer.manualPaused, soundMuted, view]);

  // Ошибка правила / невалидный ввод
  useEffect(() => {
    const prev = prevErrorRef.current;
    prevErrorRef.current = errorCode;
    if (errorCode && errorCode !== prev) {
      playUiSound('error', soundMuted);
    }
  }, [errorCode, soundMuted]);

  // События чата: /roll, /flip, @упоминания и входящие при закрытом окне чата
  useEffect(() => {
    const lastId = lastSeenMessageIdRef.current;
    const latestId = messages[messages.length - 1]?.id ?? null;
    if (!initializedViewRef.current || !chatEnabled) {
      lastSeenMessageIdRef.current = latestId;
      return;
    }
    if (latestId === lastId) {
      return;
    }

    const lastIdx = lastId ? messages.findIndex((message) => message.id === lastId) : -1;
    const added = lastIdx >= 0 ? messages.slice(lastIdx + 1) : messages.slice(-1);
    lastSeenMessageIdRef.current = latestId;

    const audioMuted = soundMuted || chatSoundMuted;
    if (audioMuted || added.length === 0) {
      return;
    }

    const fresh = added.filter(
      (message) => !message.senderId || !mutedIds.includes(message.senderId),
    );
    if (fresh.length === 0) {
      return;
    }

    if (fresh.some((message) => message.kind === 'dice_roll' && message.senderId === currentPlayerId)) {
      playChatRollSound(false);
      return;
    }
    if (fresh.some((message) => message.kind === 'coin_flip' && message.senderId === currentPlayerId)) {
      playChatFlipSound(false);
      return;
    }

    const incoming = fresh.filter((message) => message.senderId !== currentPlayerId);
    if (incoming.length === 0) {
      return;
    }

    const hasMention = Boolean(
      currentPlayerId
      && incoming.some((message) => (
        message.kind === 'text'
        && isMessageMentioningMe(message.mentions, currentPlayerId, currentTeam)
      )),
    );
    if (hasMention) {
      playChatMentionSound(false);
      return;
    }

    if (!chatOpen) {
      playChatReceiveSound(false);
    }
  }, [messages, currentPlayerId, currentTeam, mutedIds, chatEnabled, chatOpen, soundMuted, chatSoundMuted]);

  // Финальный тик последних 10 секунд
  useEffect(() => {
    if (!view || soundMuted || isTimerPaused(view.timer, view.phase)) {
      lastUrgentSecRef.current = -1;
      return;
    }
    const interval = window.setInterval(() => {
      const remMs = getRemainingTimerMs(view.timer, Date.now());
      const sec = Math.ceil(remMs / 1000);
      if (sec >= 1 && sec <= 10 && sec !== lastUrgentSecRef.current) {
        lastUrgentSecRef.current = sec;
        playUrgentTick(soundMuted);
      }
    }, 250);
    return () => window.clearInterval(interval);
  }, [view?.timer, view?.phase, soundMuted, view]);
}

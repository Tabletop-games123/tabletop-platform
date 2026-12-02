import { useEffect, useRef } from 'react';
import {
  getRemainingTimerMs,
  isTimerPaused,
  type CodenamesView,
} from '@tabletop/game-codenames/core';
import {
  playCardPickSound,
  playChatReceiveSound,
  playCueSound,
  playEndTurnVoteSound,
  playUiSound,
  playUrgentTick,
  preloadSounds,
} from './sound';

interface AudioChatMessage {
  senderId?: string | null;
}

interface UseCodenamesAudioOptions {
  view: CodenamesView | null;
  currentPlayerId: string | null | undefined;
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
  const prevEndTurnVotesRef = useRef<readonly string[]>([]);
  const prevManualPausedRef = useRef<boolean | null>(null);
  const prevMessageCountRef = useRef<number>(skipInitialSnapshot ? messages.length : 0);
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
    prevEndTurnVotesRef.current = view.endTurnVotes;
    prevManualPausedRef.current = view.timer.manualPaused;
    prevMessageCountRef.current = messages.length;
  }, [view, messages.length]);

  // Игровые события ядра (ход, шифр, спор, победа, решафл, овертайм)
  useEffect(() => {
    if (!view?.lastCue || !initializedViewRef.current) {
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

  // Голосование тиммейтов за завершение хода
  useEffect(() => {
    if (!view || !initializedViewRef.current) {
      return;
    }
    const prev = prevEndTurnVotesRef.current;
    const curr = view.endTurnVotes;
    prevEndTurnVotesRef.current = curr;

    if (view.phase !== 'guess') {
      return;
    }
    const addedByOther = curr.some((id) => !prev.includes(id) && id !== currentPlayerId);
    const removedByOther = prev.some((id) => !curr.includes(id) && id !== currentPlayerId && curr.length > 0);
    if (addedByOther || removedByOther) {
      playEndTurnVoteSound(soundMuted);
    }
  }, [view?.endTurnVotes, view?.phase, currentPlayerId, soundMuted, view]);

  // Постановка/снятие таймера с паузы
  useEffect(() => {
    if (!view || !initializedViewRef.current) {
      return;
    }
    const prev = prevManualPausedRef.current;
    const curr = view.timer.manualPaused;
    prevManualPausedRef.current = curr;
    if (prev !== null && prev !== curr) {
      playUiSound(curr ? 'pause' : 'resume', soundMuted);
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

  // Входящее сообщение в чат при закрытом окне чата
  useEffect(() => {
    const prevCount = prevMessageCountRef.current;
    prevMessageCountRef.current = messages.length;
    if (!initializedViewRef.current || messages.length <= prevCount) {
      return;
    }
    const newest = messages[messages.length - 1];
    if (
      newest
      && newest.senderId !== currentPlayerId
      && !mutedIds.includes(newest.senderId ?? '')
      && chatEnabled
      && !chatOpen
    ) {
      playChatReceiveSound(soundMuted || chatSoundMuted);
    }
  }, [messages, currentPlayerId, mutedIds, chatEnabled, chatOpen, soundMuted, chatSoundMuted]);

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

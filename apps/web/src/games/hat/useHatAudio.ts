import { useEffect, useRef } from 'react';
import type { HatView } from '@tabletop/game-hat/core';
import { playCardPickSound, playUiSound, playUrgentTick, preloadSounds } from '../codenames/sound';

interface UseHatAudioOptions {
  view: HatView | null;
  /** Флаг общего звука из RoomShell (учитывается для каждого события). */
  soundMuted: boolean;
  /** Пропустить первую синхронизацию при входе в существующую сетевую комнату. */
  skipInitialSnapshot?: boolean;
}

/** Озвучка «Шляпы»: события ядра и мягкий тик последних 5 секунд таймера. */
export function useHatAudio({ view, soundMuted, skipInitialSnapshot = false }: UseHatAudioOptions): void {
  const initializedRef = useRef(!skipInitialSnapshot);
  const lastCueSeqRef = useRef(0);
  const lastTickSecRef = useRef(-1);

  useEffect(() => {
    preloadSounds();
  }, []);

  // Фиксируем базовый снапшот при входе в активную партию, чтобы не проигрывать старый lastCue.
  useEffect(() => {
    if (!view || initializedRef.current) {
      return;
    }
    initializedRef.current = true;
    lastCueSeqRef.current = view.lastCue?.seq ?? 0;
  }, [view]);

  // Игровые события ядра.
  useEffect(() => {
    if (!initializedRef.current || !view?.lastCue) {
      return;
    }
    if (view.lastCue.seq === lastCueSeqRef.current) {
      return;
    }
    lastCueSeqRef.current = view.lastCue.seq;

    switch (view.lastCue.kind) {
      case 'turn_started':
        playUiSound('tap', soundMuted);
        break;
      case 'word_guessed':
        playCardPickSound(soundMuted);
        break;
      case 'word_skipped':
        playUiSound('tap', soundMuted);
        break;
      case 'turn_timeout':
      case 'turn_finished':
      case 'round_changed':
      case 'game_finished':
        playUiSound('switch', soundMuted);
        break;
      case 'game_reshuffled':
        playUiSound('tap', soundMuted);
        break;
    }
  }, [view?.lastCue, soundMuted]);

  // Последние 5 секунд таймера — мягкий тик.
  useEffect(() => {
    if (!view || view.phase !== 'explaining' || view.timer.paused || soundMuted) {
      lastTickSecRef.current = -1;
      return;
    }
    const interval = window.setInterval(() => {
      const remainingMs = Math.max(0, view.timer.endsAt - Date.now());
      const sec = Math.ceil(remainingMs / 1000);
      if (sec >= 1 && sec <= 5 && sec !== lastTickSecRef.current) {
        lastTickSecRef.current = sec;
        playUrgentTick(soundMuted);
      }
    }, 250);
    return () => window.clearInterval(interval);
  }, [view?.timer, view?.phase, soundMuted, view]);
}

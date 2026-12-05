// @vitest-environment jsdom
import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import * as audioEngine from '../src/audio/engine';
import {
  CODENAMES_SOUND_ASSETS,
  PLATFORM_SOUND_ASSETS,
  SOUND_ASSETS,
  computePitchRate,
  loadChatSoundMuted,
  loadMasterVolume,
  loadSoundMuted,
  playAudioAsset,
  playUiSound,
  resetAudioEngineForTests,
  saveMasterVolume,
  saveSoundMuted,
} from '../src/audio';
import {
  Accordion,
  UiButton,
  UiCheckbox,
  UiIconButton,
  UiModal,
  UiSwitch,
} from '../src/components/ui';
import { UiPopover } from '../src/components/UiPopover';

function createMockAudioContext() {
  const started: Array<{ playbackRate: number; volume: number }> = [];
  const fakeCtx = {
    state: 'running',
    destination: {},
    resume: vi.fn(async () => undefined),
    decodeAudioData: vi.fn(async () => ({ duration: 0.2 } as AudioBuffer)),
    createBufferSource: vi.fn(() => {
      const node = {
        buffer: null as AudioBuffer | null,
        playbackRate: { value: 1 },
        connect: vi.fn(),
        start: vi.fn(() => {
          started.push({ playbackRate: node.playbackRate.value, volume: lastGainValue });
        }),
      };
      return node;
    }),
    createGain: vi.fn(() => {
      const gainNode = {
        gain: {
          set value(v: number) {
            lastGainValue = v;
          },
          get value() {
            return lastGainValue;
          },
        },
        connect: vi.fn(),
      };
      return gainNode;
    }),
  };
  let lastGainValue = 1;
  return { fakeCtx, started };
}

beforeEach(() => {
  window.localStorage.clear();
  resetAudioEngineForTests();
  saveSoundMuted(false);
  saveMasterVolume(0.8);
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Audio registry & platform architecture', () => {
  it('все пути из SOUND_ASSETS физически существуют в public/sounds (без 404)', () => {
    const publicDir = path.resolve(import.meta.dirname, '../public');
    for (const [id, spec] of Object.entries(SOUND_ASSETS)) {
      const fullPath = path.join(publicDir, spec.src.replace(/^\//, ''));
      expect(existsSync(fullPath), `${id} -> ${spec.src}`).toBe(true);
    }
  });

  it('соблюдает 3 яруса громкости для платформенных и игровых слотов', () => {
    const tier1 = [
      'ui_tap', 'ui_switch', 'ui_error',
      'timer_urgent_tick', 'chat_send', 'chat_receive',
      'captain_clue_edited', 'host_clue_edited',
    ] as const;
    const tier2 = [
      'timer_overtime', 'chat_mention', 'chat_roll', 'chat_flip',
      'card_pick', 'card_own', 'card_neutral', 'card_enemy', 'bonus_revealed', 'game_reshuffled',
      'clue_submitted', 'turn_passed', 'dispute_rejected',
    ] as const;
    const tier3 = ['card_assassin', 'game_won', 'dispute_filed', 'dispute_upheld'] as const;

    expect(Object.keys(PLATFORM_SOUND_ASSETS)).toHaveLength(10);
    expect(Object.keys(CODENAMES_SOUND_ASSETS)).toHaveLength(15);

    for (const id of tier1) {
      expect(SOUND_ASSETS[id].volume, id).toBeGreaterThanOrEqual(0.12);
      expect(SOUND_ASSETS[id].volume, id).toBeLessThanOrEqual(0.18);
    }
    for (const id of tier2) {
      expect(SOUND_ASSETS[id].volume, id).toBeGreaterThanOrEqual(0.28);
      expect(SOUND_ASSETS[id].volume, id).toBeLessThanOrEqual(0.38);
    }
    for (const id of tier3) {
      expect(SOUND_ASSETS[id].volume, id).toBeGreaterThanOrEqual(0.45);
      expect(SOUND_ASSETS[id].volume, id).toBeLessThanOrEqual(0.54);
    }
  });

  it('мягко мигрирует старые ключи localStorage codenames-*', () => {
    window.localStorage.clear();
    window.localStorage.setItem('codenames-sound-muted-v1', '1');
    window.localStorage.setItem('codenames-sound-volume-v1', '0.45');
    window.localStorage.setItem('codenames-chat-sound-muted-v1', '1');

    expect(loadSoundMuted()).toBe(true);
    expect(loadMasterVolume()).toBe(0.45);
    expect(loadChatSoundMuted()).toBe(true);
    expect(window.localStorage.getItem('tabletop-sound-muted-v1')).toBe('1');
    expect(window.localStorage.getItem('tabletop-sound-volume-v1')).toBe('0.45');
    expect(window.localStorage.getItem('tabletop-chat-sound-muted-v1')).toBe('1');
  });

  it('применяет debounce (45 мс) и pitch jitter в пределах ±3–5%', () => {
    let fakeNow = 100;
    vi.spyOn(performance, 'now').mockImplementation(() => fakeNow);

    expect(playAudioAsset('ui_tap')).toBe(true);
    expect(playAudioAsset('ui_tap')).toBe(false);
    fakeNow += 20;
    expect(playAudioAsset('ui_tap')).toBe(false);
    fakeNow += 30;
    expect(playAudioAsset('ui_tap')).toBe(true);

    for (let i = 0; i < 25; i += 1) {
      const rate = computePitchRate(0.04);
      expect(rate).toBeGreaterThanOrEqual(0.96);
      expect(rate).toBeLessThanOrEqual(1.04);
    }
  });

  it('при наличии AudioContext воспроизводит буфер с playbackRate', async () => {
    const { fakeCtx, started } = createMockAudioContext();
    vi.stubGlobal('AudioContext', vi.fn(() => fakeCtx));
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(8),
    })));
    resetAudioEngineForTests();

    expect(playUiSound('error', false)).toBe(true);
    await vi.waitFor(() => expect(started.length).toBe(1));
    expect(started[0]?.playbackRate).toBe(1);
    expect(started[0]?.volume).toBeCloseTo(0.16 * 0.8, 3);
  });
});

describe('UI kit built-in sounds and silent prop', () => {
  it('UiButton, UiIconButton, UiSwitch, UiCheckbox, Accordion играют звуки и уважают silent', () => {
    let fakeNow = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => {
      fakeNow += 100;
      return fakeNow;
    });
    const spy = vi.spyOn(audioEngine, 'playAudioAsset');

    const onChangeSwitch = vi.fn();
    const onChangeCheck = vi.fn();
    const onButton = vi.fn();

    render(
      <>
        <UiButton onClick={onButton}>Кнопка</UiButton>
        <UiButton silent onClick={onButton}>Тихая кнопка</UiButton>
        <UiIconButton aria-label="Иконка"><span>I</span></UiIconButton>
        <UiIconButton silent aria-label="Тихая иконка"><span>S</span></UiIconButton>
        <UiSwitch
          options={[{ id: 'a', label: 'Один' }, { id: 'b', label: 'Два' }]}
          value="a"
          onChange={onChangeSwitch}
          ariaLabel="Вкладки"
        />
        <UiSwitch
          silent
          options={[{ id: 'x', label: 'Три' }, { id: 'y', label: 'Четыре' }]}
          value="x"
          onChange={onChangeSwitch}
          ariaLabel="Тихие вкладки"
        />
        <UiCheckbox checked={false} onChange={onChangeCheck} label="Чек" />
        <UiCheckbox silent checked={false} onChange={onChangeCheck} label="Тихий чек" />
        <Accordion items={[{ id: '1', title: 'Секция', content: <p>Текст</p> }]} />
      </>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Кнопка' }));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenLastCalledWith('ui_tap', { muted: false });

    fireEvent.click(screen.getByRole('button', { name: 'Тихая кнопка' }));
    expect(spy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Иконка' }));
    expect(spy).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Тихая иконка' }));
    expect(spy).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('tab', { name: 'Два' }));
    expect(spy).toHaveBeenCalledTimes(3);
    expect(spy).toHaveBeenLastCalledWith('ui_switch', { muted: false });

    fireEvent.click(screen.getByRole('tab', { name: 'Четыре' }));
    expect(spy).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByLabelText('Чек'));
    expect(spy).toHaveBeenCalledTimes(4);
    expect(spy).toHaveBeenLastCalledWith('ui_tap', { muted: false });

    fireEvent.click(screen.getByLabelText('Тихий чек'));
    expect(spy).toHaveBeenCalledTimes(4);

    fireEvent.click(screen.getByRole('button', { name: /Секция/ }));
    expect(spy).toHaveBeenCalledTimes(5);
    expect(spy).toHaveBeenLastCalledWith('ui_tap', { muted: false });
  });

  it('UiModal и UiPopover не играют автозвуков на открытие/закрытие, а крестик модалки даёт тихий ui_tap', () => {
    let fakeNow = 5000;
    vi.spyOn(performance, 'now').mockImplementation(() => {
      fakeNow += 100;
      return fakeNow;
    });
    const spy = vi.spyOn(audioEngine, 'playAudioAsset');

    const onClose = vi.fn();
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);

    const { rerender } = render(
      <>
        <UiModal open title="Модал" ariaLabel="Модал" onClose={onClose}>
          <p>Тело</p>
        </UiModal>
        <UiPopover open={false} onClose={onClose} anchor={anchor} ariaLabel="Поповер">
          <p>Поповер</p>
        </UiPopover>
      </>,
    );

    expect(spy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('ui_tap', { muted: false });
    spy.mockClear();

    rerender(
      <>
        <UiModal open={false} title="Модал" ariaLabel="Модал" onClose={onClose}>
          <p>Тело</p>
        </UiModal>
        <UiPopover open onClose={onClose} anchor={anchor} ariaLabel="Поповер">
          <p>Поповер</p>
        </UiPopover>
      </>,
    );
    expect(spy).not.toHaveBeenCalled();

    rerender(
      <>
        <UiModal open={false} title="Модал" ariaLabel="Модал" onClose={onClose}>
          <p>Тело</p>
        </UiModal>
        <UiPopover open={false} onClose={onClose} anchor={anchor} ariaLabel="Поповер">
          <p>Поповер</p>
        </UiPopover>
      </>,
    );
    expect(spy).not.toHaveBeenCalled();
    anchor.remove();
  });
});

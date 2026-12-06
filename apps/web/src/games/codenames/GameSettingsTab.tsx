import { useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { DEFAULT_TIMER_CONFIG, normalizeBoardLayout, normalizeTimerConfig } from '@tabletop/game-codenames/core';
import type { BoardLayoutConfig, GameMode, TimerConfig } from '@tabletop/game-codenames/core';
import { DEFAULT_BOARD_LAYOUT } from '@tabletop/shared';

import { UiPopover } from '../../components/UiPopover';
import { Stepper, Tooltip, UiButton, UiToggle } from '../../components/ui';
import type { RoomSettings } from './lobby';

function areTimerConfigsEqual(a: TimerConfig, b: TimerConfig): boolean {
  const left = normalizeTimerConfig(a);
  const right = normalizeTimerConfig(b);
  if (left.enabled !== right.enabled) {
    return false;
  }
  if (!left.enabled) {
    return true;
  }
  return (
    left.firstCaptainSeconds === right.firstCaptainSeconds
    && left.captainSeconds === right.captainSeconds
    && left.guessSeconds === right.guessSeconds
    && left.correctBonusSeconds === right.correctBonusSeconds
  );
}

function areBoardLayoutsEqual(a: BoardLayoutConfig, b: BoardLayoutConfig): boolean {
  const left = normalizeBoardLayout(a);
  const right = normalizeBoardLayout(b);
  return left.starting === right.starting && left.second === right.second;
}

function TimerField({
  label,
  value,
  onChange,
  min,
  max,
  presets,
  prefix,
  ariaLabel,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
  min: number;
  max: number;
  presets: number[];
  prefix?: string;
  ariaLabel: string;
}) {
  return (
    <div className="demo-timer-field">
      <div className="demo-timer-field__head">
        <span>{label}</span>
        <Stepper
          value={value}
          onChange={onChange}
          min={min}
          max={max}
          step={5}
          suffix="с"
          size="sm"
          {...(prefix ? { prefix } : {})}
          ariaLabel={ariaLabel}
        />
      </div>
      <div className="demo-timer-presets">
        {presets.map((preset) => (
          <button
            key={preset}
            type="button"
            className={'ui-stepper__preset' + (value === preset ? ' is-selected' : '')}
            onClick={() => onChange(preset)}
          >
            {prefix && preset > 0 ? prefix + preset : preset} с
          </button>
        ))}
      </div>
    </div>
  );
}

export interface CodenamesGameSettingsTabProps {
  settings: RoomSettings;
  onChangeMode: (mode: GameMode) => void;
  onApplyTimerConfig: (config: TimerConfig) => void;
  onApplyBoardLayout: (layout: BoardLayoutConfig) => void;
}

/** Вкладка «Игра» для Кодика: режим, таймеры и раскладка (черновик + явное применение). */
export function CodenamesGameSettingsTab({
  settings,
  onChangeMode,
  onApplyTimerConfig,
  onApplyBoardLayout,
}: CodenamesGameSettingsTabProps) {
  const [timerDraft, setTimerDraft] = useState<TimerConfig>(settings.timerConfig);
  const [layoutDraft, setLayoutDraft] = useState<BoardLayoutConfig>(() => normalizeBoardLayout(settings.boardLayout));
  const [confirmMode, setConfirmMode] = useState<GameMode | null>(null);
  const casualBtnRef = useRef<HTMLButtonElement | null>(null);
  const advancedBtnRef = useRef<HTMLButtonElement | null>(null);

  const timerDirty = !areTimerConfigsEqual(timerDraft, settings.timerConfig);
  const isDefaultTimer = areTimerConfigsEqual(timerDraft, DEFAULT_TIMER_CONFIG);
  const currentLayout = normalizeBoardLayout(settings.boardLayout);
  const layoutDirty = !areBoardLayoutsEqual(layoutDraft, currentLayout);
  const isDefaultLayout = areBoardLayoutsEqual(layoutDraft, DEFAULT_BOARD_LAYOUT);
  const draftNeutralCount = Math.max(0, 24 - layoutDraft.starting - layoutDraft.second);

  const handleTimerSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!timerDirty) {
      return;
    }
    onApplyTimerConfig(normalizeTimerConfig(timerDraft));
  };

  const handleLayoutSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!layoutDirty) {
      return;
    }
    onApplyBoardLayout(normalizeBoardLayout(layoutDraft));
  };

  return (
    <>
      <div className="demo-modal__section ui-divider">
        <span className="demo-modal__caption">Режим игры</span>
        <div className="demo-admin-grid">
          <UiButton
            ref={casualBtnRef}
            selected={settings.mode === 'casual'}
            className="demo-mode-btn--casual"
            disabled={settings.mode === 'casual'}
            onClick={() => setConfirmMode('casual')}
          >
            Casual
          </UiButton>
          <UiButton
            ref={advancedBtnRef}
            selected={settings.mode === 'advanced'}
            className="demo-mode-btn--advanced"
            disabled={settings.mode === 'advanced'}
            onClick={() => setConfirmMode('advanced')}
          >
            Advanced
          </UiButton>
        </div>
        <UiPopover
          open={confirmMode !== null}
          onClose={() => setConfirmMode(null)}
          anchor={confirmMode === 'casual' ? casualBtnRef.current : advancedBtnRef.current}
          mobileMode="popover"
          ariaLabel="Подтвердить смену режима игры"
        >
          <div className="member-menu-confirm">
            <p className="member-menu-confirm__text">
              Переключить режим на {confirmMode === 'casual' ? 'Casual' : 'Advanced'}?
            </p>
            <div className="member-menu-confirm__actions">
              <UiButton size="sm" onClick={() => setConfirmMode(null)}>
                Отмена
              </UiButton>
              <UiButton
                size="sm"
                variant="primary"
                onClick={() => {
                  if (confirmMode) {
                    onChangeMode(confirmMode);
                  }
                  setConfirmMode(null);
                }}
              >
                Переключить
              </UiButton>
            </div>
          </div>
        </UiPopover>
      </div>

      <form className="demo-modal__section ui-divider" onSubmit={handleTimerSubmit}>
        <div className="demo-modal__caption-row">
          <span className="demo-modal__caption">Таймер</span>
          <UiToggle
            checked={timerDraft.enabled}
            ariaLabel="Таймер"
            onChange={(enabled) => setTimerDraft((curr) => ({ ...curr, enabled }))}
          />
        </div>

        {timerDraft.enabled && (
          <div className="demo-timer-grid">
            <TimerField
              label="Первый ход"
              value={timerDraft.firstCaptainSeconds}
              onChange={(next) => setTimerDraft((curr) => ({ ...curr, firstCaptainSeconds: next }))}
              min={10}
              max={600}
              presets={[30, 60, 90, 120]}
              ariaLabel="Первый ход"
            />
            <TimerField
              label="Капитан"
              value={timerDraft.captainSeconds}
              onChange={(next) => setTimerDraft((curr) => ({ ...curr, captainSeconds: next }))}
              min={10}
              max={600}
              presets={[30, 60, 90, 120]}
              ariaLabel="Время капитана"
            />
            <TimerField
              label="Команда"
              value={timerDraft.guessSeconds}
              onChange={(next) => setTimerDraft((curr) => ({ ...curr, guessSeconds: next }))}
              min={10}
              max={600}
              presets={[30, 60, 90, 120]}
              ariaLabel="Время команды"
            />
            <TimerField
              label="Бонус"
              value={timerDraft.correctBonusSeconds}
              onChange={(next) => setTimerDraft((curr) => ({ ...curr, correctBonusSeconds: next }))}
              min={0}
              max={120}
              presets={[0, 15, 30, 60]}
              prefix="+"
              ariaLabel="Бонусное время"
            />
          </div>
        )}

        <div className="demo-admin-grid demo-timer-actions">
          <Tooltip content="Стандартные таймеры">
            <UiButton
              disabled={isDefaultTimer}
              onClick={() => setTimerDraft(DEFAULT_TIMER_CONFIG)}
            >
              Сбросить
            </UiButton>
          </Tooltip>
          <UiButton
            variant="primary"
            type="submit"
            disabled={!timerDirty}
          >
            Применить
          </UiButton>
        </div>
      </form>

      <form className="demo-modal__section ui-divider" onSubmit={handleLayoutSubmit}>
        <div className="demo-modal__caption-row">
          <span className="demo-modal__caption">Раскладка карт</span>
          <span className="demo-rule-tags__counter">
            {layoutDraft.starting} · {layoutDraft.second} · {draftNeutralCount} · 1
          </span>
        </div>

        <div className="demo-timer-grid">
          <div className="demo-timer-field">
            <div className="demo-timer-field__head">
              <span>Первая</span>
              <Stepper
                value={layoutDraft.starting}
                onChange={(starting) => setLayoutDraft((curr) => ({ ...curr, starting }))}
                min={1}
                max={24 - layoutDraft.second}
                step={1}
                size="sm"
                ariaLabel="Слов первой команды"
              />
            </div>
          </div>
          <div className="demo-timer-field">
            <div className="demo-timer-field__head">
              <span>Вторая</span>
              <Stepper
                value={layoutDraft.second}
                onChange={(second) => setLayoutDraft((curr) => ({ ...curr, second }))}
                min={1}
                max={24 - layoutDraft.starting}
                step={1}
                size="sm"
                ariaLabel="Слов второй команды"
              />
            </div>
          </div>
        </div>

        <div className="demo-layout-summary">
          <span>Белых: <strong>{draftNeutralCount}</strong></span>
          <span>Чёрная: <strong>1</strong></span>
          <span>Всего: <strong>25</strong></span>
        </div>

        <div className="demo-admin-grid demo-timer-actions">
          <Tooltip content="Стандартная раскладка 10 / 9 / 5 / 1">
            <UiButton
              disabled={isDefaultLayout}
              onClick={() => setLayoutDraft(DEFAULT_BOARD_LAYOUT)}
            >
              Сбросить
            </UiButton>
          </Tooltip>
          <UiButton
            variant="primary"
            type="submit"
            disabled={!layoutDirty}
          >
            Применить
          </UiButton>
        </div>
      </form>
    </>
  );
}

export interface CodenamesRoomInfoGameSectionProps {
  settings: RoomSettings;
}

/** Игровая секция параметров в RoomInfoPopover для Кодика (таймеры и раскладка). */
export function CodenamesRoomInfoGameSection({ settings }: CodenamesRoomInfoGameSectionProps) {
  const timer = normalizeTimerConfig(settings.timerConfig);
  const layout = normalizeBoardLayout(settings.boardLayout);
  const neutralCount = Math.max(0, 24 - layout.starting - layout.second);

  return (
    <>
      <div className="demo-room-info__section">
        <span className="demo-room-info__caption">Таймеры</span>
        {timer.enabled ? (
          <div className="demo-room-info__timers">
            <div className="demo-room-info__tile">
              <span>1-й ход</span>
              <strong>{timer.firstCaptainSeconds}с</strong>
            </div>
            <div className="demo-room-info__tile">
              <span>Капитан</span>
              <strong>{timer.captainSeconds}с</strong>
            </div>
            <div className="demo-room-info__tile">
              <span>Команда</span>
              <strong>{timer.guessSeconds}с</strong>
            </div>
            <div className="demo-room-info__tile">
              <span>Бонус</span>
              <strong>+{timer.correctBonusSeconds}с</strong>
            </div>
          </div>
        ) : (
          <div className="demo-room-info__row">
            <span>Режим времени</span>
            <strong>Без таймера</strong>
          </div>
        )}
      </div>

      <div className="demo-room-info__section ui-divider">
        <span className="demo-room-info__caption">Карты на столе</span>
        <div className="demo-room-info__timers">
          <div className="demo-room-info__tile">
            <span>1-я команда</span>
            <strong>{layout.starting}</strong>
          </div>
          <div className="demo-room-info__tile">
            <span>2-я команда</span>
            <strong>{layout.second}</strong>
          </div>
          <div className="demo-room-info__tile">
            <span>Белые</span>
            <strong>{neutralCount}</strong>
          </div>
          <div className="demo-room-info__tile">
            <span>Чёрная</span>
            <strong>1</strong>
          </div>
        </div>
      </div>
    </>
  );
}

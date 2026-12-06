import { useRef, useState } from 'react';
import { DEFAULT_HAT_CONFIG, type HatConfig } from '@tabletop/game-hat/core';

import { UiPopover } from '../../components/UiPopover';
import { Stepper, UiButton } from '../../components/ui';

function HatField({
  label,
  value,
  onChange,
  min,
  max,
  presets,
  suffix = '',
  ariaLabel,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
  min: number;
  max: number;
  presets: number[];
  suffix?: string;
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
          suffix={suffix}
          size="sm"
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
            {preset}{suffix}
          </button>
        ))}
      </div>
    </div>
  );
}

export interface HatGameSettingsTabProps {
  config: HatConfig;
  gameInProgress: boolean;
  onApply: (config: HatConfig) => void;
  close: () => void;
}

/** Вкладка «Игра» для «Шляпы»: черновик настроек + явное применение (без пересоздания партии по клику). */
export function HatGameSettingsTab({ config, gameInProgress, onApply, close }: HatGameSettingsTabProps) {
  const [draft, setDraft] = useState<HatConfig>(config);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const applyBtnRef = useRef<HTMLButtonElement>(null);

  const isDefault = draft.teamCount === DEFAULT_HAT_CONFIG.teamCount
    && draft.turnSeconds === DEFAULT_HAT_CONFIG.turnSeconds
    && draft.hatSize === DEFAULT_HAT_CONFIG.hatSize
    && draft.targetScore === DEFAULT_HAT_CONFIG.targetScore
    && draft.skipPenalty === DEFAULT_HAT_CONFIG.skipPenalty
    && draft.roundsMode === DEFAULT_HAT_CONFIG.roundsMode;

  const dirty = draft.teamCount !== config.teamCount
    || draft.turnSeconds !== config.turnSeconds
    || draft.hatSize !== config.hatSize
    || draft.targetScore !== config.targetScore
    || draft.skipPenalty !== config.skipPenalty
    || draft.roundsMode !== config.roundsMode;

  const apply = () => {
    if (gameInProgress) {
      setConfirmOpen(true);
      return;
    }
    onApply(draft);
    close();
  };

  return (
    <>
      <div className="demo-modal__section ui-divider">
        <span className="demo-modal__caption">Режим игры</span>
        <div className="demo-admin-grid">
          <UiButton
            selected={draft.roundsMode === 'classic_3'}
            onClick={() => setDraft((d) => ({ ...d, roundsMode: 'classic_3' }))}
          >
            3 раунда
          </UiButton>
          <UiButton
            selected={draft.roundsMode === 'free_score'}
            onClick={() => setDraft((d) => ({ ...d, roundsMode: 'free_score' }))}
          >
            До цели
          </UiButton>
        </div>
      </div>

      <div className="demo-modal__section ui-divider">
        <span className="demo-modal__caption">Команды</span>
        <div className="demo-admin-grid">
          {([2, 3, 4] as const).map((n) => (
            <UiButton
              key={n}
              selected={draft.teamCount === n}
              onClick={() => setDraft((d) => ({ ...d, teamCount: n }))}
            >
              {n}
            </UiButton>
          ))}
        </div>
      </div>

      <div className="demo-modal__section ui-divider">
        <div className="demo-timer-grid">
          <HatField
            label="Время хода"
            value={draft.turnSeconds}
            onChange={(next) => setDraft((d) => ({ ...d, turnSeconds: next }))}
            min={20}
            max={120}
            presets={[30, 45, 60, 90]}
            suffix="с"
            ariaLabel="Время хода"
          />
          <HatField
            label="Слов в шляпе"
            value={draft.hatSize}
            onChange={(next) => setDraft((d) => ({ ...d, hatSize: next }))}
            min={15}
            max={80}
            presets={[15, 30, 45, 60]}
            ariaLabel="Слов в шляпе"
          />
          <HatField
            label="Цель очков"
            value={draft.targetScore}
            onChange={(next) => setDraft((d) => ({ ...d, targetScore: next }))}
            min={10}
            max={100}
            presets={[20, 30, 45, 60]}
            ariaLabel="Цель очков"
          />
        </div>
      </div>

      <div className="demo-modal__section ui-divider">
        <span className="demo-modal__caption">Штраф за пропуск</span>
        <div className="demo-admin-grid">
          {([-1, 0] as const).map((p) => (
            <UiButton
              key={p}
              selected={draft.skipPenalty === p}
              onClick={() => setDraft((d) => ({ ...d, skipPenalty: p }))}
            >
              {p}
            </UiButton>
          ))}
        </div>
      </div>

      <div className="demo-admin-grid demo-timer-actions">
        <UiButton disabled={isDefault} onClick={() => setDraft(DEFAULT_HAT_CONFIG)}>
          Сбросить
        </UiButton>
        <UiButton ref={applyBtnRef} variant="primary" disabled={!dirty} onClick={apply}>
          Применить
        </UiButton>
      </div>

      <UiPopover
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        anchor={applyBtnRef.current}
        mobileMode="popover"
        className="ui-popover--host-confirm"
        ariaLabel="Подтвердить новую партию"
      >
        <div className="host-confirm">
          <strong className="host-confirm__title">Применить и начать новую партию?</strong>
          <div className="host-confirm__actions">
            <UiButton size="sm" variant="ghost" onClick={() => setConfirmOpen(false)}>
              Отмена
            </UiButton>
            <UiButton
              size="sm"
              variant="primary"
              onClick={() => {
                setConfirmOpen(false);
                onApply(draft);
                close();
              }}
            >
              Применить
            </UiButton>
          </div>
        </div>
      </UiPopover>
    </>
  );
}

export interface HatRoomInfoGameSectionProps {
  config: HatConfig;
}

/** Игровая секция параметров в RoomInfoPopover для «Шляпы». */
export function HatRoomInfoGameSection({ config }: HatRoomInfoGameSectionProps) {
  return (
    <div className="demo-room-info__section">
      <span className="demo-room-info__caption">Шляпа</span>
      <div className="demo-room-info__timers">
        <div className="demo-room-info__tile">
          <span>Режим</span>
          <strong>{config.roundsMode === 'classic_3' ? '3 раунда' : 'До ' + config.targetScore}</strong>
        </div>
        <div className="demo-room-info__tile">
          <span>Команды</span>
          <strong>{config.teamCount}</strong>
        </div>
        <div className="demo-room-info__tile">
          <span>Время хода</span>
          <strong>{config.turnSeconds}с</strong>
        </div>
        <div className="demo-room-info__tile">
          <span>Слов</span>
          <strong>{config.hatSize}</strong>
        </div>
        <div className="demo-room-info__tile">
          <span>Цель</span>
          <strong>{config.targetScore}</strong>
        </div>
        <div className="demo-room-info__tile">
          <span>Пропуск</span>
          <strong>{config.skipPenalty}</strong>
        </div>
      </div>
    </div>
  );
}

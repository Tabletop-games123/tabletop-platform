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
  step = 5,
  presets,
  suffix = '',
  ariaLabel,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
  min: number;
  max: number;
  step?: number;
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
          step={step}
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
  onApply: (config: Omit<HatConfig, 'variant'>) => void;
  close: () => void;
}

/** Вкладка «Игра» для «Шляпы»: черновик настроек + явное применение. */
export function HatGameSettingsTab({ config, gameInProgress, onApply, close }: HatGameSettingsTabProps) {
  const [draft, setDraft] = useState<HatConfig>(config);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const applyBtnRef = useRef<HTMLButtonElement>(null);

  const isDefault = draft.teamCount === DEFAULT_HAT_CONFIG.teamCount
    && draft.turnSeconds === DEFAULT_HAT_CONFIG.turnSeconds
    && draft.targetScore === DEFAULT_HAT_CONFIG.targetScore
    && draft.skipPenalty === DEFAULT_HAT_CONFIG.skipPenalty
    && draft.freeSkipsPerTurn === DEFAULT_HAT_CONFIG.freeSkipsPerTurn;

  const dirty = draft.teamCount !== config.teamCount
    || draft.turnSeconds !== config.turnSeconds
    || draft.targetScore !== config.targetScore
    || draft.skipPenalty !== config.skipPenalty
    || draft.freeSkipsPerTurn !== config.freeSkipsPerTurn;

  const emitApply = () => {
    onApply({
      teamCount: draft.teamCount,
      turnSeconds: draft.turnSeconds,
      targetScore: draft.targetScore,
      skipPenalty: draft.skipPenalty,
      freeSkipsPerTurn: draft.freeSkipsPerTurn,
    });
    close();
  };

  const apply = () => {
    if (gameInProgress) {
      setConfirmOpen(true);
      return;
    }
    emitApply();
  };

  return (
    <>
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
            label="Цель очков"
            value={draft.targetScore}
            onChange={(next) => setDraft((d) => ({ ...d, targetScore: next }))}
            min={10}
            max={100}
            step={5}
            presets={[20, 30, 45, 60]}
            ariaLabel="Цель очков"
          />
          <HatField
            label="Время хода"
            value={draft.turnSeconds}
            onChange={(next) => setDraft((d) => ({ ...d, turnSeconds: next }))}
            min={20}
            max={120}
            step={5}
            presets={[30, 45, 60, 90]}
            suffix="с"
            ariaLabel="Время хода"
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

      {draft.skipPenalty === 0 && (
        <div className="demo-modal__section ui-divider">
          <HatField
            label="Бесплатных пропусков за ход"
            value={draft.freeSkipsPerTurn}
            onChange={(next) => setDraft((d) => ({ ...d, freeSkipsPerTurn: next }))}
            min={1}
            max={10}
            step={1}
            presets={[2, 3, 5, 7]}
            ariaLabel="Бесплатных пропусков за ход"
          />
        </div>
      )}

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
                emitApply();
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
          <span>Команды</span>
          <strong>{config.teamCount}</strong>
        </div>
        <div className="demo-room-info__tile">
          <span>Цель</span>
          <strong>{config.targetScore}</strong>
        </div>
        <div className="demo-room-info__tile">
          <span>Время хода</span>
          <strong>{config.turnSeconds}с</strong>
        </div>
        <div className="demo-room-info__tile">
          <span>Пропуск</span>
          <strong>{config.skipPenalty}</strong>
        </div>
        {config.skipPenalty === 0 && (
          <div className="demo-room-info__tile">
            <span>Лимит пропусков</span>
            <strong>{config.freeSkipsPerTurn}</strong>
          </div>
        )}
      </div>
    </div>
  );
}

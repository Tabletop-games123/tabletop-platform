import { useRef, useState } from 'react';
import { DEFAULT_HAT_CONFIG, type HatConfig } from '@tabletop/game-hat/core';

import { UiPopover } from '../../components/UiPopover';
import { Stepper, UiButton, UiToggle } from '../../components/ui';

function pluralRounds(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} раунд`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} раунда`;
  return `${n} раундов`;
}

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
  gameFinished: boolean;
  onApply: (config: Omit<HatConfig, 'variant'>) => void;
  onEndGame?: () => void;
  close: () => void;
}

/** Вкладка «Игра» для «Шляпы»: формат, бесконечный режим, условия завершения, время и пропуски. */
export function HatGameSettingsTab({
  config,
  gameInProgress,
  gameFinished,
  onApply,
  onEndGame,
  close,
}: HatGameSettingsTabProps) {
  const [draft, setDraft] = useState<HatConfig>(config);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const applyBtnRef = useRef<HTMLButtonElement>(null);
  const endBtnRef = useRef<HTMLButtonElement>(null);

  const isDefault = draft.format === DEFAULT_HAT_CONFIG.format
    && draft.endless === DEFAULT_HAT_CONFIG.endless
    && draft.goalMode === DEFAULT_HAT_CONFIG.goalMode
    && draft.teamCount === DEFAULT_HAT_CONFIG.teamCount
    && draft.targetScore === DEFAULT_HAT_CONFIG.targetScore
    && draft.targetRounds === DEFAULT_HAT_CONFIG.targetRounds
    && draft.turnSeconds === DEFAULT_HAT_CONFIG.turnSeconds
    && draft.skipPenalty === DEFAULT_HAT_CONFIG.skipPenalty
    && draft.freeSkipsPerTurn === DEFAULT_HAT_CONFIG.freeSkipsPerTurn;

  const dirty = draft.format !== config.format
    || draft.endless !== config.endless
    || draft.goalMode !== config.goalMode
    || draft.teamCount !== config.teamCount
    || draft.targetScore !== config.targetScore
    || draft.targetRounds !== config.targetRounds
    || draft.turnSeconds !== config.turnSeconds
    || draft.skipPenalty !== config.skipPenalty
    || draft.freeSkipsPerTurn !== config.freeSkipsPerTurn;

  const emitApply = () => {
    onApply({
      format: draft.format,
      endless: draft.endless,
      goalMode: draft.goalMode,
      teamCount: draft.teamCount,
      targetScore: draft.targetScore,
      targetRounds: draft.targetRounds,
      turnSeconds: draft.turnSeconds,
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
        <span className="demo-modal__caption">Формат игры</span>
        <div className="demo-admin-grid">
          <UiButton
            selected={draft.format === 'teams'}
            onClick={() => setDraft((d) => ({ ...d, format: 'teams' }))}
          >
            Команды
          </UiButton>
          <UiButton
            selected={draft.format === 'solo'}
            onClick={() => setDraft((d) => ({ ...d, format: 'solo' }))}
          >
            Соло
          </UiButton>
        </div>
      </div>

      {draft.format === 'teams' && (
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
      )}

      <div className="demo-modal__section ui-divider">
        <div className="demo-modal__caption-row">
          <span className="demo-modal__caption">Бесконечный режим</span>
          <UiToggle
            checked={draft.endless}
            ariaLabel="Бесконечный режим"
            onChange={(endless) => setDraft((d) => ({ ...d, endless }))}
          />
        </div>

        {!draft.endless && (
          <>
            <div className="demo-admin-grid" style={{ marginTop: 8 }}>
              <UiButton
                selected={draft.goalMode === 'score'}
                onClick={() => setDraft((d) => ({ ...d, goalMode: 'score' }))}
              >
                До цели
              </UiButton>
              <UiButton
                selected={draft.goalMode === 'rounds'}
                onClick={() => setDraft((d) => ({ ...d, goalMode: 'rounds' }))}
              >
                {draft.format === 'solo' ? 'Полный круг' : 'По раундам'}
              </UiButton>
            </div>

            {draft.goalMode === 'score' ? (
              <div style={{ marginTop: 10 }}>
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
              </div>
            ) : draft.format === 'teams' ? (
              <div style={{ marginTop: 10 }}>
                <HatField
                  label="Число раундов"
                  value={draft.targetRounds}
                  onChange={(next) => setDraft((d) => ({ ...d, targetRounds: next }))}
                  min={2}
                  max={10}
                  step={1}
                  presets={[2, 3, 5, 7]}
                  ariaLabel="Число раундов"
                />
              </div>
            ) : (
              <p className="demo-modal__hint" style={{ marginTop: 8 }}>
                Каждый игрок объяснит каждому по 1 разу.
              </p>
            )}
          </>
        )}
      </div>

      <div className="demo-modal__section ui-divider">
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

        {draft.skipPenalty === 0 && (
          <div style={{ marginTop: 10 }}>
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
      </div>

      {onEndGame && !gameFinished && (
        <div className="demo-modal__section ui-divider">
          <UiButton
            ref={endBtnRef}
            variant="screen-danger"
            fullWidth
            onClick={() => setConfirmEndOpen(true)}
          >
            Завершить партию и подвести итоги
          </UiButton>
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

      <UiPopover
        open={confirmEndOpen}
        onClose={() => setConfirmEndOpen(false)}
        anchor={endBtnRef.current}
        mobileMode="popover"
        className="ui-popover--host-confirm"
        ariaLabel="Подтвердить завершение партии"
      >
        <div className="host-confirm">
          <strong className="host-confirm__title">Завершить партию сейчас?</strong>
          <div className="host-confirm__actions">
            <UiButton size="sm" variant="ghost" onClick={() => setConfirmEndOpen(false)}>
              Отмена
            </UiButton>
            <UiButton
              size="sm"
              variant="screen-danger"
              onClick={() => {
                setConfirmEndOpen(false);
                onEndGame?.();
                close();
              }}
            >
              Завершить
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
  const goalLabel = config.endless
    ? 'Бесконечный'
    : config.goalMode === 'score'
      ? `До ${config.targetScore}`
      : config.format === 'solo'
        ? 'Полный круг'
        : pluralRounds(config.targetRounds);

  return (
    <div className="demo-room-info__section">
      <span className="demo-room-info__caption">Шляпа</span>
      <div className="demo-room-info__timers">
        <div className="demo-room-info__tile">
          <span>Формат</span>
          <strong>{config.format === 'solo' ? 'Соло' : 'Команды'}</strong>
        </div>
        <div className="demo-room-info__tile">
          <span>Условие</span>
          <strong>{goalLabel}</strong>
        </div>
        {config.format === 'teams' && (
          <div className="demo-room-info__tile">
            <span>Команды</span>
            <strong>{config.teamCount}</strong>
          </div>
        )}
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

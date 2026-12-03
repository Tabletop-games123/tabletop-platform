import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { playUiSound } from './sound';

import { DEFAULT_TIMER_CONFIG, normalizeTimerConfig } from '@tabletop/game-codenames/core';
import type { GameMode, TimerConfig } from '@tabletop/game-codenames/core';
import {
  RULE_TAG_MAX_LENGTH,
  RULE_TAG_PRESETS,
  RULE_TAGS_MAX_COUNT,
  normalizeRuleTags,
} from '@tabletop/shared';

import { UiPopover } from '../../components/UiPopover';
import { UiSwitch } from '../../components/UiSwitch';
import {
  Stepper,
  Tooltip,
  UiButton,
  UiChip,
  UiInput,
  UiModal,
  UiModeBadge,
  UiStatusDot,
  UiToggle,
} from '../../components/ui';
import { UiCheckIcon, UiLinkIcon } from '../../components/UiIcons';
import { JournalIcon } from './icons';
import type { RoomJournalItem, RoomMember, RoomSettings } from './lobby';

type SettingsTabId = 'game' | 'room';

const SETTINGS_TABS: readonly { id: SettingsTabId; label: string }[] = [
  { id: 'game', label: 'Игра' },
  { id: 'room', label: 'Комната и права' },
];

interface HostSettingsProps {
  settings: RoomSettings;
  viewerIsHost: boolean;
  members: RoomMember[];
  bannedMembers: RoomMember[];
  journalEntries?: RoomJournalItem[];
  currentPlayerId: string;
  onChangeSettings: (patch: Partial<RoomSettings>) => void;
  onChangeMode: (mode: GameMode) => void;
  onApplyTimerConfig: (config: TimerConfig) => void;
  onReshuffleWords: () => void;
  onNewGame: () => void;
  onTransferHost: (memberId: string) => void;
  onUnban: (memberId: string) => void;
  onClose: () => void;
}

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

function formatTimerSummary(config: TimerConfig): string {
  const normalized = normalizeTimerConfig(config);
  if (!normalized.enabled) {
    return 'Без таймера';
  }
  return `${normalized.firstCaptainSeconds} / ${normalized.captainSeconds} / ${normalized.guessSeconds} / +${normalized.correctBonusSeconds}с`;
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
            className={`ui-stepper__preset${value === preset ? ' is-selected' : ''}`}
            onClick={() => {
              if (value !== preset) playUiSound('tap');
              onChange(preset);
            }}
          >
            {prefix && preset > 0 ? `${prefix}${preset}` : preset} с
          </button>
        ))}
      </div>
    </div>
  );
}

interface RoomInfoPopoverProps {
  open: boolean;
  anchor: HTMLElement | null;
  settings: RoomSettings;
  members: RoomMember[];
  currentPlayerId: string;
  onClose: () => void;
}

/** Хук копирования ссылки комнаты с временным подтверждением и звуком. */
export function useCopyRoomLink() {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(id);
  }, [copied]);

  const handleCopyLink = () => {
    if (typeof window === 'undefined') return;
    const copy = async (text: string): Promise<boolean> => {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          return true;
        } catch {
          // HTTP/LAN не даёт Clipboard API — используем legacy-путь ниже.
        }
      }
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        return document.execCommand('copy');
      } catch {
        return false;
      } finally {
        area.remove();
      }
    };

    void copy(window.location.href).then((ok) => {
      if (ok) {
        playUiSound('confirm');
        setCopied(true);
      }
    });
  };

  return { copied, handleCopyLink };
}

export function RoomInfoPopover({
  open,
  anchor,
  settings,
  members,
  currentPlayerId,
  onClose,
}: RoomInfoPopoverProps) {
  const { copied, handleCopyLink } = useCopyRoomLink();
  const timer = normalizeTimerConfig(settings.timerConfig);
  const currentHost = members.find((member) => member.isHost) ?? null;

  return (
    <UiPopover
      open={open}
      onClose={onClose}
      anchor={anchor}
      placement="bottom-end"
      ariaLabel="Параметры комнаты"
      id="room-info-popover"
      className="ui-popover--room-info"
    >
      <header className="demo-spectators-popover__header">
        <div className="demo-popover-title-wrap">
          <strong>Параметры комнаты</strong>
        </div>
      </header>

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
        <div className="demo-room-info__row">
          <span>Хост комнаты</span>
          <strong>{currentHost ? `${currentHost.name}${currentHost.id === currentPlayerId ? ' (вы)' : ''}` : '—'}</strong>
        </div>
      </div>

      {settings.ruleTags.length > 0 && (
        <div className="demo-room-info__section ui-divider">
          <span className="demo-room-info__caption">Правила компании</span>
          <div className="demo-rule-tags">
            {settings.ruleTags.map((tag) => (
              <UiChip key={tag} size="sm" selected>
                {tag}
              </UiChip>
            ))}
          </div>
        </div>
      )}

      <div className="demo-room-info__section ui-divider">
        <UiButton
          fullWidth
          size="sm"
          className="demo-room-info__copy"
          onClick={handleCopyLink}
        >
          {copied ? <><UiCheckIcon /> Скопировано</> : <><UiLinkIcon /> Скопировать ссылку</>}
        </UiButton>
      </div>
    </UiPopover>
  );
}

export function HostSettings({
  settings,
  viewerIsHost,
  members,
  bannedMembers,
  journalEntries = [],
  currentPlayerId,
  onChangeSettings,
  onChangeMode,
  onApplyTimerConfig,
  onReshuffleWords,
  onNewGame,
  onUnban,
  onClose,
}: HostSettingsProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>('game');
  const [journalViewOpen, setJournalViewOpen] = useState(false);
  const [timerDraft, setTimerDraft] = useState<TimerConfig>(settings.timerConfig);
  const [confirmMode, setConfirmMode] = useState<GameMode | null>(null);
  const [customTagInput, setCustomTagInput] = useState('');
  const casualBtnRef = useRef<HTMLButtonElement | null>(null);
  const advancedBtnRef = useRef<HTMLButtonElement | null>(null);
  const { copied, handleCopyLink } = useCopyRoomLink();

  useEffect(() => {
    setTimerDraft(settings.timerConfig);
  }, [settings.timerConfig]);

  useEffect(() => {
    if (!viewerIsHost && journalViewOpen) {
      setJournalViewOpen(false);
    }
  }, [viewerIsHost, journalViewOpen]);

  useEffect(() => {
    if (!journalViewOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setJournalViewOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [journalViewOpen]);

  const timerDirty = !areTimerConfigsEqual(timerDraft, settings.timerConfig);
  const isDefaultTimer = areTimerConfigsEqual(timerDraft, DEFAULT_TIMER_CONFIG);

  const handleTimerSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!viewerIsHost || !timerDirty) {
      return;
    }
    playUiSound('confirm');
    onApplyTimerConfig(normalizeTimerConfig(timerDraft));
  };

  return (
    <UiModal
      onClose={onClose}
      closeOnEscape={!journalViewOpen}
      title={journalViewOpen ? 'Журнал партии' : 'Настройки комнаты'}
      ariaLabel={journalViewOpen ? 'Журнал партии' : 'Настройки комнаты'}
      className="demo-settings-modal"
      hideClose={journalViewOpen}
      headerExtra={journalViewOpen ? (
        <UiButton size="sm" autoFocus onClick={() => setJournalViewOpen(false)}>
          ← Назад
        </UiButton>
      ) : viewerIsHost ? (
        <UiButton size="sm" variant="secondary" className="demo-settings-copy" onClick={handleCopyLink}>
          {copied ? <><UiCheckIcon /> Скопировано</> : <><UiLinkIcon /> Скопировать ссылку</>}
        </UiButton>
      ) : undefined}
    >
      {viewerIsHost && journalViewOpen ? (
        <div className="demo-modal__section ui-divider">
          <div className="demo-journal-list">
            {journalEntries.length === 0 ? (
              <span className="demo-modal__hint">Событий пока нет.</span>
            ) : (
              journalEntries.map((entry) => (
                <div className="demo-journal-row" key={entry.id}>
                  <time>
                    {new Date(entry.ts).toLocaleTimeString('ru-RU', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </time>
                  <span>{entry.text}</span>
                </div>
              ))
            )}
          </div>
        </div>
      ) : viewerIsHost ? (
        <>
          <UiSwitch
            options={SETTINGS_TABS}
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel="Разделы настроек"
            className="demo-settings-tabs"
          />

          {activeTab === 'game' ? (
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
                  <Tooltip content="Сбросить к стандарту: 120 / 60 / 60 / +15с">
                    <UiButton
                      disabled={isDefaultTimer}
                      onClick={() => setTimerDraft(DEFAULT_TIMER_CONFIG)}
                    >
                      Сбросить
                    </UiButton>
                  </Tooltip>
                  <Tooltip content="Применить таймеры и начать новую партию">
                    <UiButton
                      variant="primary"
                      type="submit"
                      disabled={!timerDirty}
                    >
                      Применить
                    </UiButton>
                  </Tooltip>
                </div>
              </form>
            </>
          ) : (
            <>
              <div className="demo-modal__section ui-divider">
                <span className="demo-modal__caption">Управление</span>
                <div className="demo-setting">
                  <span>Текстовый чат</span>
                  <UiToggle
                    checked={settings.chatEnabled}
                    ariaLabel="Текстовый чат"
                    onChange={(chatEnabled) => onChangeSettings({ chatEnabled })}
                  />
                </div>
              </div>

              <div className="demo-modal__section ui-divider">
                <div className="demo-modal__caption-row">
                  <span className="demo-modal__caption">Правила компании</span>
                  <span className="demo-rule-tags__counter">
                    {settings.ruleTags.length} / {RULE_TAGS_MAX_COUNT}
                  </span>
                </div>
                {settings.ruleTags.length > 0 && (
                  <div className="demo-rule-tags">
                    {settings.ruleTags.map((tag) => (
                      <UiChip
                        key={tag}
                        size="sm"
                        selected
                        removeLabel={`Убрать тег «${tag}»`}
                        onRemove={() => {
                          onChangeSettings({
                            ruleTags: settings.ruleTags.filter((item) => item !== tag),
                          });
                        }}
                      >
                        {tag}
                      </UiChip>
                    ))}
                  </div>
                )}
                <div className="demo-rule-tags demo-rule-tags--presets">
                  {RULE_TAG_PRESETS.filter(
                    (preset) => !settings.ruleTags.some((t) => t.toLocaleLowerCase('ru-RU') === preset.toLocaleLowerCase('ru-RU')),
                  ).map((preset) => (
                    <UiChip
                      key={preset}
                      size="sm"
                      disabled={settings.ruleTags.length >= RULE_TAGS_MAX_COUNT}
                      onClick={() => {
                        const next = normalizeRuleTags([...settings.ruleTags, preset]);
                        onChangeSettings({ ruleTags: next });
                      }}
                    >
                      + {preset}
                    </UiChip>
                  ))}
                </div>
                <form
                  className="demo-rule-tags__form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const next = normalizeRuleTags([...settings.ruleTags, customTagInput]);
                    if (next.length !== settings.ruleTags.length) {
                      onChangeSettings({ ruleTags: next });
                    }
                    setCustomTagInput('');
                  }}
                >
                  <UiInput
                    size="sm"
                    value={customTagInput}
                    maxLength={RULE_TAG_MAX_LENGTH}
                    disabled={settings.ruleTags.length >= RULE_TAGS_MAX_COUNT}
                    placeholder="Своё правило…"
                    aria-label="Своё правило компании"
                    onChange={(event) => setCustomTagInput(event.target.value)}
                  />
                  <UiButton
                    type="submit"
                    size="sm"
                    disabled={
                      settings.ruleTags.length >= RULE_TAGS_MAX_COUNT
                      || customTagInput.trim().length === 0
                    }
                  >
                    Добавить
                  </UiButton>
                </form>
              </div>

              <div className="demo-modal__section ui-divider">
                <span className="demo-modal__caption">Партия</span>
                <div className="demo-admin-grid">
                  <Tooltip content="Обновить 25 слов на столе, сохранив команды">
                    <UiButton onClick={onReshuffleWords}>
                      Новые слова
                    </UiButton>
                  </Tooltip>
                  <Tooltip content="Перемешать игроков и слова на столе">
                    <UiButton onClick={onNewGame}>
                      Новая партия
                    </UiButton>
                  </Tooltip>
                </div>
              </div>

              <div className="demo-modal__section ui-divider">
                <span className="demo-modal__caption">Журнал</span>
                <UiButton
                  className="demo-journal-trigger"
                  onClick={() => setJournalViewOpen(true)}
                >
                  <span className="demo-journal-trigger__left">
                    <JournalIcon />
                    <span>Открыть журнал</span>
                  </span>
                  <span className="demo-journal-trigger__count">{journalEntries.length}</span>
                </UiButton>
              </div>

              {bannedMembers.length > 0 && (
                <div className="demo-modal__section ui-divider">
                  <span className="demo-modal__caption">Бан-лист</span>
                  {bannedMembers.map((member) => (
                    <div className="demo-ban-row" key={member.id}>
                      <span>{member.name}</span>
                      <UiButton size="sm" onClick={() => onUnban(member.id)}>Разбанить</UiButton>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      ) : (
        <div className="demo-modal__section ui-divider">
          <span className="demo-modal__caption">Параметры комнаты</span>
          <div className="demo-readonly-grid">
            <div className="demo-readonly-card">
              <span className="demo-readonly-card__label">Режим</span>
              <UiModeBadge mode={settings.mode} />
            </div>
            <div className="demo-readonly-card">
              <span className="demo-readonly-card__label">Таймеры</span>
              <strong className="demo-readonly-card__value">{formatTimerSummary(settings.timerConfig)}</strong>
            </div>
            <div className="demo-readonly-card">
              <span className="demo-readonly-card__label">Чат</span>
              <UiStatusDot
                status={settings.chatEnabled ? 'online' : 'muted'}
                label={settings.chatEnabled ? 'Включён' : 'Отключён'}
              />
            </div>
            <div className="demo-readonly-card">
              <span className="demo-readonly-card__label">Правила компании</span>
              {settings.ruleTags.length > 0 ? (
                <div className="demo-rule-tags">
                  {settings.ruleTags.map((tag) => (
                    <UiChip key={tag} size="sm" selected>
                      {tag}
                    </UiChip>
                  ))}
                </div>
              ) : (
                <strong className="demo-readonly-card__value">Стандартные</strong>
              )}
            </div>
          </div>
        </div>
      )}
    </UiModal>
  );
}

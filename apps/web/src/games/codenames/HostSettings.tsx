import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';

import { DEFAULT_TIMER_CONFIG, normalizeTimerConfig } from '@tabletop/game-codenames/core';
import type { GameMode, TimerConfig } from '@tabletop/game-codenames/core';

import { UiPopover } from '../../components/UiPopover';
import { UiSwitch } from '../../components/UiSwitch';
import { Stepper, Tooltip } from '../../components/ui';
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

interface RoomInfoPopoverProps {
  open: boolean;
  anchor: HTMLElement | null;
  settings: RoomSettings;
  members: RoomMember[];
  currentPlayerId: string;
  onClose: () => void;
}

/** Компактная плашка параметров комнаты для всех игроков, кроме Хоста. */
export function RoomInfoPopover({
  open,
  anchor,
  settings,
  members,
  currentPlayerId,
  onClose,
}: RoomInfoPopoverProps) {
  const [copied, setCopied] = useState(false);
  const timer = normalizeTimerConfig(settings.timerConfig);
  const currentHost = members.find((member) => member.isHost) ?? null;

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(id);
  }, [copied]);

  const handleCopyLink = () => {
    if (typeof window === 'undefined') return;
    navigator.clipboard?.writeText(window.location.href).then(
      () => setCopied(true),
      () => undefined,
    );
  };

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

      <div className="demo-room-info__section ui-divider">
        <button
          type="button"
          className="demo-modal__action ui-button demo-room-info__copy"
          onClick={handleCopyLink}
        >
          {copied ? 'Ссылка скопирована' : 'Скопировать ссылку'}
        </button>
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
  onTransferHost,
  onUnban,
  onClose,
}: HostSettingsProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>('game');
  const [journalViewOpen, setJournalViewOpen] = useState(false);
  const [timerDraft, setTimerDraft] = useState<TimerConfig>(settings.timerConfig);
  const [transferTargetId, setTransferTargetId] = useState('');

  useEffect(() => {
    setTimerDraft(settings.timerConfig);
  }, [settings.timerConfig]);

  useEffect(() => {
    if (!viewerIsHost && journalViewOpen) {
      setJournalViewOpen(false);
    }
  }, [viewerIsHost, journalViewOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      if (journalViewOpen) {
        setJournalViewOpen(false);
        return;
      }
      onClose();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [journalViewOpen, onClose]);

  const timerDirty = !areTimerConfigsEqual(timerDraft, settings.timerConfig);
  const isDefaultTimer = areTimerConfigsEqual(timerDraft, DEFAULT_TIMER_CONFIG);
  const currentHost = members.find((member) => member.isHost) ?? null;
  const transferableMembers = members.filter((member) => !member.isHost && member.id !== currentPlayerId);
  const effectiveTransferId = transferableMembers.some((member) => member.id === transferTargetId)
    ? transferTargetId
    : (transferableMembers[0]?.id ?? '');

  const handleTimerSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!viewerIsHost || !timerDirty) {
      return;
    }
    onApplyTimerConfig(normalizeTimerConfig(timerDraft));
  };

  return (
    <div className="demo-modal-backdrop" onClick={onClose}>
      <div
        className="demo-modal demo-settings-modal ui-surface"
        role="dialog"
        aria-modal="true"
        aria-label={journalViewOpen ? 'Журнал партии' : 'Настройки комнаты'}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="demo-modal__header">
          <div>
            <strong>{journalViewOpen ? 'Журнал партии' : 'Настройки комнаты'}</strong>
          </div>
          {journalViewOpen ? (
            <button
              className="demo-settings-back"
              type="button"
              onClick={() => setJournalViewOpen(false)}
              autoFocus
            >
              ← Назад
            </button>
          ) : (
            <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
          )}
        </header>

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
                    <button
                      className={`demo-modal__action ui-button demo-mode-btn--casual${settings.mode === 'casual' ? ' is-selected' : ''}`}
                      type="button"
                      disabled={settings.mode === 'casual'}
                      onClick={() => onChangeMode('casual')}
                    >
                      Casual
                    </button>
                    <button
                      className={`demo-modal__action ui-button demo-mode-btn--advanced${settings.mode === 'advanced' ? ' is-selected' : ''}`}
                      type="button"
                      disabled={settings.mode === 'advanced'}
                      onClick={() => onChangeMode('advanced')}
                    >
                      Advanced
                    </button>
                  </div>
                </div>

                <form className="demo-modal__section ui-divider" onSubmit={handleTimerSubmit}>
                  <span className="demo-modal__caption">Таймеры</span>
                  <label className="demo-setting demo-setting--toggle">
                    <span>Таймеры хода</span>
                    <input
                      type="checkbox"
                      checked={timerDraft.enabled}
                      onChange={(event) => setTimerDraft((curr) => ({ ...curr, enabled: event.target.checked }))}
                    />
                  </label>

                  {timerDraft.enabled && (
                    <div className="demo-timer-grid">
                      <div className="demo-timer-field">
                        <span>Первый ход</span>
                        <Stepper
                          value={timerDraft.firstCaptainSeconds}
                          onChange={(next) => setTimerDraft((curr) => ({ ...curr, firstCaptainSeconds: next }))}
                          min={10}
                          max={600}
                          step={5}
                          suffix="с"
                          presets={[30, 60, 90, 120]}
                          size="sm"
                          ariaLabel="Первый ход"
                        />
                      </div>
                      <div className="demo-timer-field">
                        <span>Капитан</span>
                        <Stepper
                          value={timerDraft.captainSeconds}
                          onChange={(next) => setTimerDraft((curr) => ({ ...curr, captainSeconds: next }))}
                          min={10}
                          max={600}
                          step={5}
                          suffix="с"
                          presets={[30, 60, 90, 120]}
                          size="sm"
                          ariaLabel="Время капитана"
                        />
                      </div>
                      <div className="demo-timer-field">
                        <span>Команда</span>
                        <Stepper
                          value={timerDraft.guessSeconds}
                          onChange={(next) => setTimerDraft((curr) => ({ ...curr, guessSeconds: next }))}
                          min={10}
                          max={600}
                          step={5}
                          suffix="с"
                          presets={[30, 60, 90, 120]}
                          size="sm"
                          ariaLabel="Время команды"
                        />
                      </div>
                      <div className="demo-timer-field">
                        <span>Бонус</span>
                        <Stepper
                          value={timerDraft.correctBonusSeconds}
                          onChange={(next) => setTimerDraft((curr) => ({ ...curr, correctBonusSeconds: next }))}
                          min={0}
                          max={120}
                          step={5}
                          suffix="с"
                          presets={[0, 15, 30, 60]}
                          size="sm"
                          ariaLabel="Бонусное время"
                        />
                      </div>
                    </div>
                  )}

                  <div className="demo-admin-grid">
                    <Tooltip content="Сбросить к стандарту: 120 / 60 / 60 / +15с">
                      <button
                        className="demo-modal__action ui-button"
                        type="button"
                        disabled={isDefaultTimer}
                        onClick={() => setTimerDraft(DEFAULT_TIMER_CONFIG)}
                      >
                        Сбросить
                      </button>
                    </Tooltip>
                    <Tooltip content="Применить таймеры и начать новую партию">
                      <button
                        className="demo-modal__action ui-button demo-modal__action--accent"
                        type="submit"
                        disabled={!timerDirty}
                      >
                        Применить
                      </button>
                    </Tooltip>
                  </div>
                </form>
              </>
            ) : (
              <>
                <div className="demo-modal__section ui-divider">
                  <span className="demo-modal__caption">Управление</span>
                  <label className="demo-setting demo-setting--toggle">
                    <span>Текстовый чат</span>
                    <input
                      type="checkbox"
                      checked={settings.chatEnabled}
                      onChange={(event) => onChangeSettings({ chatEnabled: event.target.checked })}
                    />
                  </label>
                </div>

                <div className="demo-modal__section ui-divider">
                  <span className="demo-modal__caption">Партия</span>
                  <div className="demo-admin-grid">
                    <Tooltip content="Обновить 25 слов на столе, сохранив команды">
                      <button className="demo-modal__action ui-button" type="button" onClick={onReshuffleWords}>
                        Новые слова
                      </button>
                    </Tooltip>
                    <Tooltip content="Перемешать игроков и слова на столе">
                      <button className="demo-modal__action ui-button" type="button" onClick={onNewGame}>
                        Новая партия
                      </button>
                    </Tooltip>
                  </div>
                </div>

                <div className="demo-modal__section ui-divider">
                  <span className="demo-modal__caption">Журнал</span>
                  <button
                    className="demo-modal__action ui-button demo-journal-trigger"
                    type="button"
                    onClick={() => setJournalViewOpen(true)}
                  >
                    <span className="demo-journal-trigger__left">
                      <JournalIcon />
                      <span>Открыть журнал</span>
                    </span>
                    <span className="demo-journal-trigger__count">{journalEntries.length}</span>
                  </button>
                </div>

                {bannedMembers.length > 0 && (
                  <div className="demo-modal__section ui-divider">
                    <span className="demo-modal__caption">Бан-лист</span>
                    {bannedMembers.map((member) => (
                      <div className="demo-ban-row" key={member.id}>
                        <span>{member.name}</span>
                        <button className="demo-modal__action ui-button" type="button" onClick={() => onUnban(member.id)}>Разбанить</button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <div className="demo-modal__section ui-divider">
              <span className="demo-modal__caption">Параметры комнаты</span>
              <div className="demo-readonly-grid">
                <div className="demo-readonly-card">
                  <span className="demo-readonly-card__label">Режим</span>
                  <span className={`demo-mode-badge demo-mode-badge--${settings.mode}`}>
                    {settings.mode === 'advanced' ? 'Advanced' : 'Casual'}
                  </span>
                </div>
                <div className="demo-readonly-card">
                  <span className="demo-readonly-card__label">Таймеры</span>
                  <strong className="demo-readonly-card__value">{formatTimerSummary(settings.timerConfig)}</strong>
                </div>
                <div className="demo-readonly-card">
                  <span className="demo-readonly-card__label">Чат</span>
                  <span className={`demo-status-tag ${settings.chatEnabled ? 'is-on' : 'is-off'}`}>
                    {settings.chatEnabled ? 'Включён' : 'Отключён'}
                  </span>
                </div>
                <div className="demo-readonly-card">
                  <span className="demo-readonly-card__label">Слоты</span>
                  <span className={`demo-status-tag ${settings.rolesLocked ? 'is-warn' : 'is-on'}`}>
                    {settings.rolesLocked ? 'Закрыты' : 'Открыты'}
                  </span>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

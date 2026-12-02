import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';

import { DEFAULT_TIMER_CONFIG, normalizeTimerConfig } from '@tabletop/game-codenames/core';
import type { GameMode, TimerConfig } from '@tabletop/game-codenames/core';

import { UiSwitch } from '../../components/UiSwitch';
import { UI_THEME_OPTIONS, useUiTheme } from '../../styles/theme';
import { JournalIcon } from './icons';
import type { RoomJournalItem, RoomMember, RoomSettings } from './lobby';

type SettingsTabId = 'game' | 'room';

const SETTINGS_TABS: readonly { id: SettingsTabId; label: string }[] = [
  { id: 'game', label: 'Игра и тема' },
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
  onChangeGenerationMode: (mode: RoomSettings['generationMode']) => void;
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

export function HostSettings({
  settings,
  viewerIsHost,
  members,
  bannedMembers,
  journalEntries = [],
  currentPlayerId,
  onChangeSettings,
  onChangeMode,
  onChangeGenerationMode,
  onApplyTimerConfig,
  onReshuffleWords,
  onNewGame,
  onTransferHost,
  onUnban,
  onClose,
}: HostSettingsProps) {
  const [uiTheme, setUiTheme] = useUiTheme();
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

  const themeSection = (
    <div className="demo-modal__section ui-divider">
      <span className="demo-modal__caption">Тема оформления</span>
      <div className="demo-theme-grid" role="radiogroup" aria-label="Тема оформления">
        {UI_THEME_OPTIONS.map((option) => (
          <button
            key={option.id}
            className={`demo-modal__action ui-button demo-theme-option${uiTheme === option.id ? ' is-selected' : ''}`}
            type="button"
            role="radio"
            aria-checked={uiTheme === option.id}
            onClick={() => setUiTheme(option.id)}
          >
            <span className="demo-theme-option__swatches" aria-hidden="true">
              {option.swatches.map((color) => (
                <span
                  key={color}
                  className="demo-theme-option__swatch"
                  style={{ backgroundColor: color }}
                />
              ))}
            </span>
            <span className="demo-theme-option__text">
              <strong>{option.label}</strong>
              <span>{option.description}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );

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
            <span>
              {journalViewOpen
                ? 'Ключевые события и действия хоста'
                : viewerIsHost
                  ? 'Настройка комнаты'
                  : 'Тема и параметры'}
            </span>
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
                {themeSection}

                <div className="demo-modal__section ui-divider">
                  <span className="demo-modal__caption">Режим генерации</span>
                  <div className="demo-admin-grid">
                    <button
                      className={`demo-modal__action ui-button${settings.generationMode === 'casual' ? ' is-selected' : ''}`}
                      type="button"
                      disabled={settings.generationMode === 'casual'}
                      onClick={() => onChangeGenerationMode('casual')}
                    >
                      Обычный
                    </button>
                    <button
                      className={`demo-modal__action ui-button${settings.generationMode === 'advanced' ? ' is-selected' : ''}`}
                      type="button"
                      disabled={settings.generationMode === 'advanced'}
                      onClick={() => onChangeGenerationMode('advanced')}
                    >
                      Профи
                    </button>
                  </div>
                  <span className="demo-modal__hint">
                    Обычный балансирует кластеры, Профи использует чистый случайный расклад.
                  </span>
                </div>

                <div className="demo-modal__section ui-divider">
                  <span className="demo-modal__caption">Режим игры</span>
                  <div className="demo-admin-grid">
                    <button
                      className={`demo-modal__action ui-button${settings.mode === 'casual' ? ' is-selected' : ''}`}
                      type="button"
                      disabled={settings.mode === 'casual'}
                      onClick={() => onChangeMode('casual')}
                    >
                      Casual
                    </button>
                    <button
                      className={`demo-modal__action ui-button${settings.mode === 'advanced' ? ' is-selected' : ''}`}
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
                      <label className="demo-timer-field">
                        <span>Первый ход</span>
                        <span className="demo-timer-field__input">
                          <input
                            type="number"
                            min={10}
                            max={600}
                            step={5}
                            value={timerDraft.firstCaptainSeconds}
                            onChange={(event) => setTimerDraft((curr) => ({ ...curr, firstCaptainSeconds: Number(event.target.value) }))}
                          />
                          <span>с</span>
                        </span>
                      </label>
                      <label className="demo-timer-field">
                        <span>Капитан</span>
                        <span className="demo-timer-field__input">
                          <input
                            type="number"
                            min={10}
                            max={600}
                            step={5}
                            value={timerDraft.captainSeconds}
                            onChange={(event) => setTimerDraft((curr) => ({ ...curr, captainSeconds: Number(event.target.value) }))}
                          />
                          <span>с</span>
                        </span>
                      </label>
                      <label className="demo-timer-field">
                        <span>Команда</span>
                        <span className="demo-timer-field__input">
                          <input
                            type="number"
                            min={10}
                            max={600}
                            step={5}
                            value={timerDraft.guessSeconds}
                            onChange={(event) => setTimerDraft((curr) => ({ ...curr, guessSeconds: Number(event.target.value) }))}
                          />
                          <span>с</span>
                        </span>
                      </label>
                      <label className="demo-timer-field">
                        <span>Бонус</span>
                        <span className="demo-timer-field__input">
                          <input
                            type="number"
                            min={0}
                            max={120}
                            step={5}
                            value={timerDraft.correctBonusSeconds}
                            onChange={(event) => setTimerDraft((curr) => ({ ...curr, correctBonusSeconds: Number(event.target.value) }))}
                          />
                          <span>с</span>
                        </span>
                      </label>
                    </div>
                  )}

                  <div className="demo-admin-grid">
                    <button
                      className="demo-modal__action ui-button"
                      type="button"
                      disabled={isDefaultTimer}
                      title="Сбросить к стандарту: 120 / 60 / 60 / +15с"
                      onClick={() => setTimerDraft(DEFAULT_TIMER_CONFIG)}
                    >
                      Сбросить
                    </button>
                    <button
                      className="demo-modal__action ui-button demo-modal__action--accent"
                      type="submit"
                      disabled={!timerDirty}
                      title="Применить таймеры и начать новую партию"
                    >
                      Применить
                    </button>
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
                  <label className="demo-setting demo-setting--toggle">
                    <span>Закрыть слоты</span>
                    <input
                      type="checkbox"
                      checked={settings.rolesLocked}
                      onChange={(event) => onChangeSettings({ rolesLocked: event.target.checked })}
                    />
                  </label>
                </div>

                <div className="demo-modal__section ui-divider">
                  <span className="demo-modal__caption">Партия</span>
                  <div className="demo-admin-grid">
                    <button
                      className="demo-modal__action ui-button"
                      type="button"
                      title="Обновить 25 слов на столе, сохранив команды"
                      onClick={onReshuffleWords}
                    >
                      Новые слова
                    </button>
                    <button
                      className="demo-modal__action ui-button"
                      type="button"
                      title="Перемешать игроков и слова на столе"
                      onClick={onNewGame}
                    >
                      Новая партия
                    </button>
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

                <div className="demo-modal__section ui-divider">
                  <span className="demo-modal__caption">Хост</span>
                  <div className="demo-settings-readonly__row">
                    <span>Сейчас</span>
                    <strong>{currentHost ? `${currentHost.name}${currentHost.id === currentPlayerId ? ' (вы)' : ''}` : '—'}</strong>
                  </div>
                  {transferableMembers.length > 0 ? (
                    <div className="demo-host-transfer">
                      <select
                        aria-label="Кому передать права хоста"
                        value={effectiveTransferId}
                        onChange={(event) => setTransferTargetId(event.target.value)}
                      >
                        {transferableMembers.map((member) => (
                          <option key={member.id} value={member.id}>
                            {member.name}
                          </option>
                        ))}
                      </select>
                      <button
                        className="demo-modal__action ui-button"
                        type="button"
                        disabled={!effectiveTransferId}
                        onClick={() => onTransferHost(effectiveTransferId)}
                      >
                        Передать
                      </button>
                    </div>
                  ) : (
                    <span className="demo-modal__hint">Нет других игроков.</span>
                  )}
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
            {themeSection}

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

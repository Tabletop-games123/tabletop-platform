import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { playUiSound } from './sound';

import { DEFAULT_TIMER_CONFIG, normalizeTimerConfig } from '@tabletop/game-codenames/core';
import type { GameMode, TimerConfig } from '@tabletop/game-codenames/core';

import { UiPopover } from '../../components/UiPopover';
import { UiSwitch } from '../../components/UiSwitch';
import {
  Stepper,
  Tooltip,
  UiButton,
  UiCheckbox,
  UiModal,
  UiModeBadge,
  UiStatusDot,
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

interface RoomInfoPopoverProps {
  open: boolean;
  anchor: HTMLElement | null;
  settings: RoomSettings;
  members: RoomMember[];
  currentPlayerId: string;
  onClose: () => void;
}

/** Компактная плашка параметров комнаты для всех игроков, кроме Хоста. */
function useCopyRoomLink() {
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

      <div className="demo-room-info__section ui-divider">
        <UiButton
          fullWidth
          size="sm"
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
                    selected={settings.mode === 'casual'}
                    className="demo-mode-btn--casual"
                    disabled={settings.mode === 'casual'}
                    onClick={() => onChangeMode('casual')}
                  >
                    Casual
                  </UiButton>
                  <UiButton
                    selected={settings.mode === 'advanced'}
                    className="demo-mode-btn--advanced"
                    disabled={settings.mode === 'advanced'}
                    onClick={() => onChangeMode('advanced')}
                  >
                    Advanced
                  </UiButton>
                </div>
              </div>

              <form className="demo-modal__section ui-divider" onSubmit={handleTimerSubmit}>
                <span className="demo-modal__caption">Таймеры</span>
                <div className="demo-setting">
                  <span>Таймеры хода</span>
                  <UiCheckbox
                    checked={timerDraft.enabled}
                    ariaLabel="Таймеры хода"
                    onChange={(enabled) => setTimerDraft((curr) => ({ ...curr, enabled }))}
                  />
                </div>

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
                  <UiCheckbox
                    checked={settings.chatEnabled}
                    ariaLabel="Текстовый чат"
                    onChange={(chatEnabled) => onChangeSettings({ chatEnabled })}
                  />
                </div>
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
              <span className="demo-readonly-card__label">Слоты</span>
              <UiStatusDot
                status={settings.rolesLocked ? 'warn' : 'online'}
                label={settings.rolesLocked ? 'Закрыты' : 'Открыты'}
              />
            </div>
          </div>
        </div>
      )}
    </UiModal>
  );
}

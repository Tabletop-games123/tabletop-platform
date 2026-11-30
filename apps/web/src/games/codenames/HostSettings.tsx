import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';

import { DEFAULT_TIMER_CONFIG, normalizeTimerConfig } from '@tabletop/game-codenames/core';
import type { GameMode, TimerConfig } from '@tabletop/game-codenames/core';

import { UI_THEME_OPTIONS, useUiTheme } from '../../styles/theme';
import type { RoomMember, RoomSettings } from './lobby';

interface HostSettingsProps {
  settings: RoomSettings;
  noRandomGuess: boolean;
  viewerIsHost: boolean;
  viewerIsCaptain: boolean;
  members: RoomMember[];
  bannedMembers: RoomMember[];
  currentPlayerId: string;
  onChangeSettings: (patch: Partial<RoomSettings>) => void;
  onChangeMode: (mode: GameMode) => void;
  onToggleNoRandomGuess: () => void;
  onApplyTimerConfig: (config: TimerConfig) => void;
  onReshuffleWords: () => void;
  onNewGame: () => void;
  onTransferHost: (memberId: string) => void;
  onUnban: (memberId: string) => void;
  onClose: () => void;
}

export function HostSettings({
  settings,
  noRandomGuess,
  viewerIsHost,
  viewerIsCaptain,
  members,
  bannedMembers,
  currentPlayerId,
  onChangeSettings,
  onChangeMode,
  onToggleNoRandomGuess,
  onApplyTimerConfig,
  onReshuffleWords,
  onNewGame,
  onTransferHost,
  onUnban,
  onClose,
}: HostSettingsProps) {
  const [uiTheme, setUiTheme] = useUiTheme();
  const [timerDraft, setTimerDraft] = useState<TimerConfig>(settings.timerConfig);

  useEffect(() => {
    setTimerDraft(settings.timerConfig);
  }, [settings.timerConfig]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleTimerSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!viewerIsHost) {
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
        aria-label="Настройки комнаты"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="demo-modal__header">
          <div>
            <strong>Настройки комнаты</strong>
            <span>{viewerIsHost ? 'Тема, правила и управление комнатой' : 'Выбор темы и параметры комнаты'}</span>
          </div>
          <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
        </header>

        <div className="demo-modal__section ui-divider">
          <span className="demo-modal__caption">Тема оформления (для вас)</span>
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

        <div className="demo-modal__section ui-divider">
          <span className="demo-modal__caption">Режим правил</span>
          <div className="demo-admin-grid">
            <button
              className={`demo-modal__action ui-button${settings.mode === 'casual' ? ' is-selected' : ''}`}
              type="button"
              disabled={!viewerIsHost || settings.mode === 'casual'}
              onClick={() => onChangeMode('casual')}
            >
              Casual
            </button>
            <button
              className={`demo-modal__action ui-button${settings.mode === 'advanced' ? ' is-selected' : ''}`}
              type="button"
              disabled={!viewerIsHost || settings.mode === 'advanced'}
              onClick={() => onChangeMode('advanced')}
            >
              Advanced
            </button>
          </div>
          {!viewerIsHost && (
            <span className="demo-modal__hint">Переключение режима доступно только хосту (начинает новую партию).</span>
          )}
        </div>

        <div className="demo-modal__section ui-divider">
          <span className="demo-modal__caption">Игровая опция</span>
          <label className="demo-setting demo-setting--toggle">
            <span>Не тыкать наугад</span>
            <input
              type="checkbox"
              checked={noRandomGuess}
              disabled={!viewerIsCaptain}
              onChange={onToggleNoRandomGuess}
            />
          </label>
          <span className="demo-modal__hint">
            Включается автоматически после «Новой партии». Переключать может любой капитан (мастер).
          </span>
        </div>

        <form className="demo-modal__section ui-divider" onSubmit={handleTimerSubmit}>
          <span className="demo-modal__caption">Таймеры хода</span>
          <label className="demo-setting demo-setting--toggle">
            <span>Таймеры включены (снять = Без таймера)</span>
            <input
              type="checkbox"
              checked={timerDraft.enabled}
              disabled={!viewerIsHost}
              onChange={(event) => setTimerDraft((curr) => ({ ...curr, enabled: event.target.checked }))}
            />
          </label>

          {timerDraft.enabled && (
            <>
              <label className="demo-setting">
                <span>1-й ход 1-го капитана (сек)</span>
                <input
                  type="number"
                  min={10}
                  max={600}
                  step={5}
                  disabled={!viewerIsHost}
                  value={timerDraft.firstCaptainSeconds}
                  onChange={(event) => setTimerDraft((curr) => ({ ...curr, firstCaptainSeconds: Number(event.target.value) }))}
                />
              </label>
              <label className="demo-setting">
                <span>Последующие ходы капитана (сек)</span>
                <input
                  type="number"
                  min={10}
                  max={600}
                  step={5}
                  disabled={!viewerIsHost}
                  value={timerDraft.captainSeconds}
                  onChange={(event) => setTimerDraft((curr) => ({ ...curr, captainSeconds: Number(event.target.value) }))}
                />
              </label>
              <label className="demo-setting">
                <span>Отгадывание команды (сек)</span>
                <input
                  type="number"
                  min={10}
                  max={600}
                  step={5}
                  disabled={!viewerIsHost}
                  value={timerDraft.guessSeconds}
                  onChange={(event) => setTimerDraft((curr) => ({ ...curr, guessSeconds: Number(event.target.value) }))}
                />
              </label>
              <label className="demo-setting">
                <span>Бонус за своё слово (сек)</span>
                <input
                  type="number"
                  min={0}
                  max={120}
                  step={5}
                  disabled={!viewerIsHost}
                  value={timerDraft.correctBonusSeconds}
                  onChange={(event) => setTimerDraft((curr) => ({ ...curr, correctBonusSeconds: Number(event.target.value) }))}
                />
              </label>
            </>
          )}

          {viewerIsHost && (
            <div className="demo-admin-grid">
              <button
                className="demo-modal__action ui-button"
                type="button"
                onClick={() => setTimerDraft(DEFAULT_TIMER_CONFIG)}
              >
                Сбросить (120/60/60/+15)
              </button>
              <button className="demo-modal__action demo-modal__action--accent" type="submit">
                Применить и начать заново
              </button>
            </div>
          )}
        </form>

        {viewerIsHost && (
          <>
            <div className="demo-modal__section ui-divider">
              <span className="demo-modal__caption">Управление комнатой (Хост)</span>
              <label className="demo-setting demo-setting--toggle">
                <span>Текстовый чат в комнате</span>
                <input
                  type="checkbox"
                  checked={settings.chatEnabled}
                  onChange={(event) => onChangeSettings({ chatEnabled: event.target.checked })}
                />
              </label>
              <label className="demo-setting demo-setting--toggle">
                <span>Слоты закрыты (переходы запрещены)</span>
                <input
                  type="checkbox"
                  checked={settings.rolesLocked}
                  onChange={(event) => onChangeSettings({ rolesLocked: event.target.checked })}
                />
              </label>
            </div>

            <div className="demo-modal__section ui-divider">
              <span className="demo-modal__caption">Партия и составы</span>
              <div className="demo-admin-grid">
                <button className="demo-modal__action ui-button" type="button" onClick={onReshuffleWords}>
                  Решафл слов (сохранить составы)
                </button>
                <button className="demo-modal__action ui-button" type="button" onClick={onNewGame}>
                  Новая партия (перемешать всё)
                </button>
              </div>
            </div>

            <div className="demo-modal__section ui-divider">
              <span className="demo-modal__caption">Права хоста</span>
              {members.map((member) => (
                <div className="demo-ban-row" key={member.id}>
                  <span>{member.name}{member.id === currentPlayerId ? ' (вы)' : ''}</span>
                  {member.isHost ? (
                    <span className="demo-modal__caption">Текущий хост</span>
                  ) : (
                    <button className="demo-modal__action ui-button" type="button" onClick={() => onTransferHost(member.id)}>
                      Передать хоста
                    </button>
                  )}
                </div>
              ))}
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
      </div>
    </div>
  );
}

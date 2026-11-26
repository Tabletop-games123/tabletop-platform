import { useEffect } from 'react';

import type { RoomMember, RoomSettings } from './lobby';

interface HostSettingsProps {
  settings: RoomSettings;
  members: RoomMember[];
  bannedMembers: RoomMember[];
  currentPlayerId: string;
  onChange: (patch: Partial<RoomSettings>) => void;
  onShuffleWords: () => void;
  onShuffleTeams: () => void;
  onTransferHost: (memberId: string) => void;
  onUnban: (memberId: string) => void;
  onClose: () => void;
}

export function HostSettings({
  settings,
  members,
  bannedMembers,
  currentPlayerId,
  onChange,
  onShuffleWords,
  onShuffleTeams,
  onTransferHost,
  onUnban,
  onClose,
}: HostSettingsProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="demo-modal-backdrop" onClick={onClose}>
      <div
        className="demo-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Настройки лобби"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="demo-modal__header">
          <div>
            <strong>Настройки лобби</strong>
            <span>Доступно только хосту</span>
          </div>
          <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
        </header>

        <div className="demo-modal__section">
          <span className="demo-modal__caption">Таймеры (секунды)</span>
          <label className="demo-setting">
            <span>На подсказку</span>
            <input
              type="number"
              min={15}
              max={300}
              step={15}
              value={settings.clueSeconds}
              onChange={(event) => onChange({ clueSeconds: Number(event.target.value) })}
            />
          </label>
          <label className="demo-setting">
            <span>На отгадывание</span>
            <input
              type="number"
              min={15}
              max={300}
              step={15}
              value={settings.guessSeconds}
              onChange={(event) => onChange({ guessSeconds: Number(event.target.value) })}
            />
          </label>
        </div>

        <div className="demo-modal__section">
          <label className="demo-setting demo-setting--toggle">
            <span>Чат включён</span>
            <input
              type="checkbox"
              checked={settings.chatEnabled}
              onChange={(event) => onChange({ chatEnabled: event.target.checked })}
            />
          </label>
          <label className="demo-setting demo-setting--toggle">
            <span>Слоты закрыты (роли меняет только хост)</span>
            <input
              type="checkbox"
              checked={settings.rolesLocked}
              onChange={(event) => onChange({ rolesLocked: event.target.checked })}
            />
          </label>
        </div>

        <div className="demo-modal__section">
          <span className="demo-modal__caption">Действия</span>
          <button className="demo-modal__action" type="button" onClick={onShuffleWords}>Перемешать слова (новая партия)</button>
          <button className="demo-modal__action" type="button" onClick={onShuffleTeams}>Перемешать команды</button>
        </div>

        <div className="demo-modal__section">
          <span className="demo-modal__caption">Права хоста</span>
          {members.map((member) => (
            <div className="demo-ban-row" key={member.id}>
              <span>{member.name}{member.id === currentPlayerId ? ' (вы)' : ''}</span>
              {member.isHost ? (
                <span className="demo-modal__caption">Текущий хост</span>
              ) : (
                <button className="demo-modal__action" type="button" onClick={() => onTransferHost(member.id)}>
                  Передать хоста
                </button>
              )}
            </div>
          ))}
        </div>

        {bannedMembers.length > 0 && (
          <div className="demo-modal__section">
            <span className="demo-modal__caption">Бан-лист</span>
            {bannedMembers.map((member) => (
              <div className="demo-ban-row" key={member.id}>
                <span>{member.name}</span>
                <button className="demo-modal__action" type="button" onClick={() => onUnban(member.id)}>Разбанить</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

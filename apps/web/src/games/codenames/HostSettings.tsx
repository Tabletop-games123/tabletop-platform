import type { RoomMember, RoomSettings } from './lobby';

interface HostSettingsProps {
  settings: RoomSettings;
  bannedMembers: RoomMember[];
  onChange: (patch: Partial<RoomSettings>) => void;
  onShuffleWords: () => void;
  onShuffleTeams: () => void;
  onUnban: (memberId: string) => void;
  onClose: () => void;
}

export function HostSettings({
  settings,
  bannedMembers,
  onChange,
  onShuffleWords,
  onShuffleTeams,
  onUnban,
  onClose,
}: HostSettingsProps) {
  return (
    <div className="demo-modal-backdrop" onClick={onClose}>
      <div className="demo-modal" role="dialog" aria-label="Настройки лобби" onClick={(event) => event.stopPropagation()}>
        <header className="demo-modal__header">
          <div>
            <strong>Настройки лобби</strong>
            <span>Доступно только хосту</span>
          </div>
          <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть">×</button>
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

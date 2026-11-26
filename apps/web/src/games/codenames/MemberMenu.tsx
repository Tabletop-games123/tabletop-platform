import type { RoomMember, RoomRole } from './lobby';

interface MemberMenuProps {
  member: RoomMember;
  isSelf: boolean;
  viewerIsHost: boolean;
  rolesLocked: boolean;
  muted: boolean;
  onClose: () => void;
  onRole: (role: RoomRole) => void;
  onTeam: (team: 'red' | 'blue') => void;
  onMute: () => void;
  onWatch: () => void;
  onKick: () => void;
  onBan: () => void;
  onTransferHost: () => void;
}

export function MemberMenu({
  member,
  isSelf,
  viewerIsHost,
  rolesLocked,
  muted,
  onClose,
  onRole,
  onTeam,
  onMute,
  onWatch,
  onKick,
  onBan,
  onTransferHost,
}: MemberMenuProps) {
  const canEditRoles = viewerIsHost || (isSelf && !rolesLocked);
  const roleLabel = member.role === 'captain' ? 'Капитан' : member.role === 'operative' ? 'Отгадывающий' : 'Зритель';
  const teamLabel = member.team === 'red' ? 'Красные' : member.team === 'blue' ? 'Синие' : 'Без команды';

  return (
    <div className="demo-modal-backdrop" onClick={onClose}>
      <div className="demo-modal" role="dialog" aria-label={`Участник ${member.name}`} onClick={(event) => event.stopPropagation()}>
        <header className="demo-modal__header">
          <div>
            <strong>{member.name}</strong>
            <span>{roleLabel} · {teamLabel}{member.isHost ? ' · Хост' : ''}</span>
          </div>
          <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть">×</button>
        </header>

        <div className="demo-modal__section">
          <button className="demo-modal__action" type="button" onClick={onWatch}>Смотреть от этого игрока</button>
          <button className="demo-modal__action" type="button" onClick={onMute}>
            {muted ? 'Вернуть голос в чате' : 'Заглушить в чате'}
          </button>
        </div>

        {canEditRoles && (
          <div className="demo-modal__section">
            <span className="demo-modal__caption">Роль и команда</span>
            {member.role !== 'captain' && (
              <button className="demo-modal__action" type="button" onClick={() => onRole('captain')}>Сделать капитаном</button>
            )}
            {member.role !== 'operative' && (
              <button className="demo-modal__action" type="button" onClick={() => onRole('operative')}>В отгадывающие</button>
            )}
            {member.role !== 'spectator' && (
              <button className="demo-modal__action" type="button" onClick={() => onRole('spectator')}>В зрители</button>
            )}
            {member.team !== 'red' && (
              <button className="demo-modal__action" type="button" onClick={() => onTeam('red')}>В красные</button>
            )}
            {member.team !== 'blue' && (
              <button className="demo-modal__action" type="button" onClick={() => onTeam('blue')}>В синие</button>
            )}
          </div>
        )}

        {viewerIsHost && (
          <div className="demo-modal__section">
            <span className="demo-modal__caption">Управление хоста</span>
            {!member.isHost && (
              <button className="demo-modal__action" type="button" onClick={onTransferHost}>Передать хоста</button>
            )}
            <button className="demo-modal__action demo-modal__action--warn" type="button" onClick={onKick}>Исключить из комнаты</button>
            <button className="demo-modal__action demo-modal__action--danger" type="button" onClick={onBan}>Забанить</button>
          </div>
        )}
      </div>
    </div>
  );
}

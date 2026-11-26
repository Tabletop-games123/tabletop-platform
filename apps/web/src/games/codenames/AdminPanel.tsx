import { useEffect, useState } from 'react';

import type { RoomMember, RoomRole } from './lobby';

interface AdminPanelProps {
  members: RoomMember[];
  currentPlayerId: string;
  useLongestWords: boolean;
  onWatch: (memberId: string) => void;
  onToggleLongest: () => void;
  onAddRandom: () => void;
  onRemoveRandom: () => void;
  onRole: (memberId: string, role: RoomRole) => void;
  onTeam: (memberId: string, team: 'red' | 'blue') => void;
  onTransferHost: (memberId: string) => void;
  onClose: () => void;
}

function memberLabel(member: RoomMember) {
  const role = member.role === 'captain' ? 'Капитан' : member.role === 'operative' ? 'Отгадывающий' : 'Зритель';
  return `${member.name} · ${role}`;
}

export function AdminPanel({
  members,
  currentPlayerId,
  useLongestWords,
  onWatch,
  onToggleLongest,
  onAddRandom,
  onRemoveRandom,
  onRole,
  onTeam,
  onTransferHost,
  onClose,
}: AdminPanelProps) {
  const [selectedMemberId, setSelectedMemberId] = useState(currentPlayerId);
  const selectedMember = members.find((member) => member.id === selectedMemberId) ?? members[0] ?? null;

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
        className="demo-modal demo-admin-panel"
        id="demo-admin"
        role="dialog"
        aria-modal="true"
        aria-label="Демо-панель"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="demo-modal__header">
          <div>
            <strong>Демо-панель</strong>
            <span>Локальные контролы для проверки интерфейса</span>
          </div>
          <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
        </header>

        <div className="demo-modal__section">
          <span className="demo-modal__caption">Просмотр</span>
          <label className="demo-setting">
            <span>Смотреть от игрока</span>
            <select value={currentPlayerId} onChange={(event) => onWatch(event.target.value)}>
              {members.map((member) => <option value={member.id} key={member.id}>{memberLabel(member)}</option>)}
            </select>
          </label>
          <label className="demo-setting demo-setting--toggle">
            <span>Доска с самыми длинными словами</span>
            <input type="checkbox" checked={useLongestWords} onChange={onToggleLongest} />
          </label>
        </div>

        <div className="demo-modal__section">
          <span className="demo-modal__caption">Участники для теста UI</span>
          <div className="demo-admin-grid">
            <button className="demo-modal__action" type="button" onClick={onAddRandom}>Добавить случайного</button>
            <button className="demo-modal__action" type="button" onClick={onRemoveRandom}>Удалить случайного</button>
          </div>
          <span className="demo-modal__hint">Случайный игрок занимает место отгадывающего в одной из команд. Хост не удаляется.</span>
        </div>

        {selectedMember && (
          <div className="demo-modal__section">
            <span className="demo-modal__caption">Назначения</span>
            <label className="demo-setting">
              <span>Участник</span>
              <select value={selectedMember.id} onChange={(event) => setSelectedMemberId(event.target.value)}>
                {members.map((member) => <option value={member.id} key={member.id}>{memberLabel(member)}</option>)}
              </select>
            </label>
            <div className="demo-admin-grid">
              <button className="demo-modal__action" type="button" disabled={selectedMember.role === 'captain'} onClick={() => onRole(selectedMember.id, 'captain')}>Сделать капитаном</button>
              <button className="demo-modal__action" type="button" disabled={selectedMember.role === 'operative'} onClick={() => onRole(selectedMember.id, 'operative')}>Сделать отгадывающим</button>
              <button className="demo-modal__action" type="button" disabled={selectedMember.role === 'spectator'} onClick={() => onRole(selectedMember.id, 'spectator')}>Сделать зрителем</button>
              <button className="demo-modal__action" type="button" disabled={selectedMember.team === 'red'} onClick={() => onTeam(selectedMember.id, 'red')}>В красные</button>
              <button className="demo-modal__action" type="button" disabled={selectedMember.team === 'blue'} onClick={() => onTeam(selectedMember.id, 'blue')}>В синие</button>
              <button className="demo-modal__action" type="button" disabled={selectedMember.isHost} onClick={() => onTransferHost(selectedMember.id)}>Назначить хостом</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

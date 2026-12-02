import { useEffect, useState } from 'react';

import type { Team } from '@tabletop/game-codenames/core';

import type { RoomMember, RoomRole } from './lobby';
import { Select } from '../../components/ui';

interface AdminPanelProps {
  members: RoomMember[];
  currentPlayerId: string;
  useLongestWords: boolean;
  actionError: string | null;
  onWatch: (memberId: string) => void;
  onToggleLongest: () => void;
  onAddRandom: () => void;
  onRemoveRandom: () => void;
  onRole: (memberId: string, role: RoomRole) => void;
  onFreeCaptain: (team: Team) => void;
  onTeam: (memberId: string, team: Team) => void;
  onTransferHost: (memberId: string) => void;
  onClose: () => void;
}

function memberLabel(member: RoomMember) {
  const role = member.role === 'captain' ? 'Капитан' : member.role === 'operative' ? 'Отгадывающий' : 'Зритель';
  const team = member.team === 'red' ? 'Красные' : member.team === 'blue' ? 'Синие' : 'Зритель';
  return `${member.name} · ${role} (${team})${member.isHost ? ' · Хост' : ''}`;
}

export function AdminPanel({
  members,
  currentPlayerId,
  useLongestWords,
  actionError,
  onWatch,
  onToggleLongest,
  onAddRandom,
  onRemoveRandom,
  onRole,
  onFreeCaptain,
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
        className="demo-modal demo-admin-panel ui-surface"
        id="demo-admin"
        role="dialog"
        aria-modal="true"
        aria-label="Демо-панель"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="demo-modal__header">
          <div>
            <strong>Демо-панель</strong>
            <span>Локальные контролы для проверки интерфейса и ролей</span>
          </div>
          <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
        </header>

        {actionError && <div className="demo-modal__error" role="alert">{actionError}</div>}

        <div className="demo-modal__section ui-divider">
          <span className="demo-modal__caption">Просмотр</span>
          <label className="demo-setting">
            <span>Смотреть от игрока</span>
            <Select
              value={currentPlayerId}
              onChange={(next) => onWatch(next)}
              options={members.map((member) => ({ value: member.id, label: memberLabel(member) }))}
              ariaLabel="Смотреть от игрока"
              size="sm"
              fullWidth
            />
          </label>
          <label className="demo-setting demo-setting--toggle">
            <span>Доска с самыми длинными словами</span>
            <input type="checkbox" checked={useLongestWords} onChange={onToggleLongest} />
          </label>
        </div>

        <div className="demo-modal__section ui-divider">
          <span className="demo-modal__caption">Участники для теста UI</span>
          <div className="demo-admin-grid">
            <button className="demo-modal__action ui-button" type="button" onClick={onAddRandom}>Добавить случайного</button>
            <button className="demo-modal__action ui-button" type="button" onClick={onRemoveRandom}>Удалить случайного</button>
          </div>
          <span className="demo-modal__hint">Случайный игрок занимает место отгадывающего. Хост не удаляется.</span>
        </div>

        {selectedMember && (
          <div className="demo-modal__section ui-divider">
            <span className="demo-modal__caption">Назначения (с блокировкой занятого слота капитана)</span>
            <label className="demo-setting">
              <span>Участник</span>
              <Select
                value={selectedMember.id}
                onChange={setSelectedMemberId}
                options={members.map((member) => ({ value: member.id, label: memberLabel(member) }))}
                ariaLabel="Участник"
                size="sm"
                fullWidth
              />
            </label>
            <div className="demo-admin-grid">
              {selectedMember.role === 'captain' && selectedMember.team ? (
                <button className="demo-modal__action ui-button" type="button" onClick={() => onFreeCaptain(selectedMember.team as Team)}>
                  Освободить слот капитана
                </button>
              ) : (
                <button className="demo-modal__action ui-button" type="button" onClick={() => onRole(selectedMember.id, 'captain')}>
                  Занять слот капитана
                </button>
              )}
              <button className="demo-modal__action ui-button" type="button" disabled={selectedMember.role === 'operative'} onClick={() => onRole(selectedMember.id, 'operative')}>В отгадывающие</button>
              <button className="demo-modal__action ui-button" type="button" disabled={selectedMember.role === 'spectator'} onClick={() => onRole(selectedMember.id, 'spectator')}>В зрители</button>
              <button className="demo-modal__action ui-button" type="button" disabled={selectedMember.team === 'red'} onClick={() => onTeam(selectedMember.id, 'red')}>В красные</button>
              <button className="demo-modal__action ui-button" type="button" disabled={selectedMember.team === 'blue'} onClick={() => onTeam(selectedMember.id, 'blue')}>В синие</button>
              <button className="demo-modal__action ui-button" type="button" disabled={selectedMember.isHost} onClick={() => onTransferHost(selectedMember.id)}>Назначить хостом</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import { useState } from 'react';

import type { Team } from '@tabletop/game-codenames/core';

import type { RoomMember, RoomRole } from './lobby';
import { Select, UiButton, UiCheckbox, UiModal } from '../../components/ui';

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

  return (
    <UiModal
      id="demo-admin"
      onClose={onClose}
      title="Демо-панель"
      ariaLabel="Демо-панель"
      className="demo-admin-panel"
    >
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
        <div className="demo-setting">
          <span>Доска с самыми длинными словами</span>
          <UiCheckbox
            checked={useLongestWords}
            ariaLabel="Доска с самыми длинными словами"
            onChange={onToggleLongest}
          />
        </div>
      </div>

      <div className="demo-modal__section ui-divider">
        <span className="demo-modal__caption">Участники для теста UI</span>
        <div className="demo-admin-grid">
          <UiButton onClick={onAddRandom}>Добавить случайного</UiButton>
          <UiButton onClick={onRemoveRandom}>Удалить случайного</UiButton>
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
              <UiButton onClick={() => onFreeCaptain(selectedMember.team as Team)}>
                Освободить слот капитана
              </UiButton>
            ) : (
              <UiButton onClick={() => onRole(selectedMember.id, 'captain')}>
                Занять слот капитана
              </UiButton>
            )}
            <UiButton disabled={selectedMember.role === 'operative'} onClick={() => onRole(selectedMember.id, 'operative')}>В отгадывающие</UiButton>
            <UiButton disabled={selectedMember.role === 'spectator'} onClick={() => onRole(selectedMember.id, 'spectator')}>В зрители</UiButton>
            <UiButton disabled={selectedMember.team === 'red'} onClick={() => onTeam(selectedMember.id, 'red')}>В красные</UiButton>
            <UiButton disabled={selectedMember.team === 'blue'} onClick={() => onTeam(selectedMember.id, 'blue')}>В синие</UiButton>
            <UiButton disabled={selectedMember.isHost} onClick={() => onTransferHost(selectedMember.id)}>Назначить хостом</UiButton>
          </div>
        </div>
      )}
    </UiModal>
  );
}

import { useState } from 'react';
import type { FormEvent } from 'react';

import type { Team } from '@tabletop/game-codenames/core';

import type { RoomMember, RoomRole } from './lobby';

interface MemberMenuProps {
  member: RoomMember;
  members: RoomMember[];
  isSelf: boolean;
  viewerIsHost: boolean;
  rolesLocked: boolean;
  onClose: () => void;
  onRole: (role: RoomRole) => void;
  onFreeCaptain: (team: Team) => void;
  onTeam: (team: Team) => void;
  onRename: (newName: string) => void;
  onWatch: () => void;
  onKick: () => void;
  onBan: () => void;
}

export function MemberMenu({
  member,
  members,
  isSelf,
  viewerIsHost,
  rolesLocked,
  onClose,
  onRole,
  onFreeCaptain,
  onTeam,
  onRename,
  onWatch,
  onKick,
  onBan,
}: MemberMenuProps) {
  const [nameDraft, setNameDraft] = useState(member.name);
  const canEditRoles = viewerIsHost || (isSelf && !rolesLocked);
  const canRename = isSelf || viewerIsHost;
  const roleLabel = member.role === 'captain' ? 'Капитан' : member.role === 'operative' ? 'Отгадывающий' : 'Зритель';
  const teamLabel = member.team === 'red' ? 'Красные' : member.team === 'blue' ? 'Синие' : 'Без команды';
  const targetTeam = member.team ?? 'red';
  const existingCaptain = members.find(
    (candidate) => candidate.id !== member.id && candidate.team === targetTeam && candidate.role === 'captain',
  );

  const handleRenameSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (nameDraft.trim()) {
      onRename(nameDraft);
    }
  };

  return (
    <div className="demo-modal-backdrop" onClick={onClose}>
      <div className="demo-modal ui-surface" role="dialog" aria-label={`Участник ${member.name}`} onClick={(event) => event.stopPropagation()}>
        <header className="demo-modal__header">
          <div>
            <strong>{member.name}</strong>
            <span>{roleLabel} · {teamLabel}{member.isHost ? ' · Хост' : ''}</span>
          </div>
          <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть">×</button>
        </header>

        <div className="demo-modal__section ui-divider">
          <button className="demo-modal__action ui-button" type="button" onClick={onWatch}>Смотреть от этого игрока</button>
        </div>

        {canRename && (
          <form className="demo-modal__section ui-divider" onSubmit={handleRenameSubmit}>
            <span className="demo-modal__caption">Никнейм</span>
            <div className="demo-inline-form">
              <input
                value={nameDraft}
                onChange={(event) => setNameDraft(event.target.value)}
                maxLength={20}
                placeholder="Новый никнейм"
                autoComplete="off"
              />
              <button className="demo-modal__action ui-button" type="submit" disabled={!nameDraft.trim()}>
                Сохранить
              </button>
            </div>
          </form>
        )}

        {canEditRoles ? (
          <div className="demo-modal__section ui-divider">
            <span className="demo-modal__caption">Роль и команда</span>
            {member.role === 'captain' && member.team && (
              <button className="demo-modal__action ui-button" type="button" onClick={() => onFreeCaptain(member.team as Team)}>
                Освободить слот капитана
              </button>
            )}
            {member.role !== 'captain' && (
              <button
                className="demo-modal__action ui-button"
                type="button"
                disabled={Boolean(existingCaptain)}
                onClick={() => onRole('captain')}
              >
                {existingCaptain
                  ? `Слот капитана занят (${existingCaptain.name})`
                  : 'Занять слот капитана'}
              </button>
            )}
            {member.role !== 'operative' && (
              <button className="demo-modal__action ui-button" type="button" onClick={() => onRole('operative')}>В отгадывающие</button>
            )}
            {member.role !== 'spectator' && (
              <button className="demo-modal__action ui-button" type="button" onClick={() => onRole('spectator')}>В зрители</button>
            )}
            {member.team !== 'red' && (
              <button className="demo-modal__action ui-button" type="button" onClick={() => onTeam('red')}>В красные</button>
            )}
            {member.team !== 'blue' && (
              <button className="demo-modal__action ui-button" type="button" onClick={() => onTeam('blue')}>В синие</button>
            )}
          </div>
        ) : (
          isSelf && rolesLocked && (
            <div className="demo-modal__section ui-divider">
              <span className="demo-modal__hint">Слоты закрыты хостом — менять команду и роль сейчас нельзя.</span>
            </div>
          )
        )}

        {viewerIsHost && !member.isHost && (
          <div className="demo-modal__section ui-divider">
            <span className="demo-modal__caption">Управление хоста</span>
            <button className="demo-modal__action demo-modal__action--warn" type="button" onClick={onKick}>Исключить из комнаты</button>
            <button className="demo-modal__action demo-modal__action--danger" type="button" onClick={onBan}>Забанить</button>
          </div>
        )}
      </div>
    </div>
  );
}

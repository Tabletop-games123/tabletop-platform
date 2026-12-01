import { useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';

import type { Team } from '@tabletop/game-codenames/core';

import type { RoomMember, RoomRole } from './lobby';
import type { PopoverPlacement } from '../../ui/popoverPosition';
import { UiMenu } from '../../components/UiMenu';
import { UiPopover } from '../../components/UiPopover';

interface MemberMenuProps {
  member: RoomMember;
  members: RoomMember[];
  isSelf: boolean;
  viewerIsHost: boolean;
  rolesLocked: boolean;
  anchor: HTMLElement | null;
  point?: { x: number; y: number } | null;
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
  anchor,
  point,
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
  const [renaming, setRenaming] = useState(false);
  const canEditRoles = viewerIsHost || (isSelf && !rolesLocked);
  const canRename = isSelf || viewerIsHost;
  const roleLabel = member.role === 'captain' ? 'Капитан' : member.role === 'operative' ? 'Отгадывающий' : 'Зритель';
  const teamLabel = member.team === 'red' ? 'Красные' : member.team === 'blue' ? 'Синие' : 'Без команды';
  const targetTeam = member.team ?? 'red';
  const existingCaptain = members.find(
    (candidate) => candidate.id !== member.id && candidate.team === targetTeam && candidate.role === 'captain',
  );
  const placement: PopoverPlacement = point
    ? 'bottom-start'
    : member.team === 'red'
      ? 'right-start'
      : member.team === 'blue'
        ? 'left-start'
        : 'bottom-end';

  const handleRenameSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (nameDraft.trim()) {
      onRename(nameDraft);
    }
  };

  const handleRenameKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    setRenaming(false);
  };

  if (renaming) {
    return (
      <UiPopover
        open
        onClose={onClose}
        anchor={point ?? anchor}
        placement={placement}
        ariaLabel={`Сменить ник: ${member.name}`}
        id="room-member-menu"
        className="ui-popover--member-rename"
      >
        <form className="member-menu-rename" onSubmit={handleRenameSubmit}>
          <header className="ui-menu__header">
            <div className="ui-menu__header-text">
              <strong>Сменить ник</strong>
              <span title={member.name}>{member.name}</span>
            </div>
          </header>
          <input
            className="member-menu-rename__input"
            value={nameDraft}
            onChange={(event) => setNameDraft(event.target.value)}
            maxLength={20}
            placeholder="Новый никнейм"
            autoComplete="off"
            autoFocus
            onKeyDown={handleRenameKeyDown}
          />
          <div className="member-menu-rename__actions">
            <button className="ui-button" type="button" onClick={() => setRenaming(false)}>Назад</button>
            <button className="ui-button ui-button--primary" type="submit" disabled={!nameDraft.trim()}>Сохранить</button>
          </div>
        </form>
      </UiPopover>
    );
  }

  return (
    <UiMenu
      open
      onClose={onClose}
      anchor={point ?? anchor}
      placement={placement}
      ariaLabel={`Участник ${member.name}`}
      id="room-member-menu"
    >
      <UiMenu.Header
        title={member.name}
        subtitle={`${roleLabel} · ${teamLabel}${member.isHost ? ' · Хост' : ''}`}
        badge={member.isHost ? 'HOST' : undefined}
      />

      <UiMenu.Group label="Игрок">
        <UiMenu.Item onSelect={onWatch}>Смотреть от этого игрока</UiMenu.Item>
        {canRename && (
          <UiMenu.Item
            closeOnSelect={false}
            onSelect={() => setRenaming(true)}
          >
            Сменить ник
          </UiMenu.Item>
        )}
      </UiMenu.Group>

      <UiMenu.Separator />

      <UiMenu.Group label="Роль и команда">
        {canEditRoles ? (
          <>
            {member.role === 'captain' && member.team && (
              <UiMenu.Item onSelect={() => onFreeCaptain(member.team as Team)}>
                Освободить слот капитана
              </UiMenu.Item>
            )}
            {member.role !== 'captain' && (
              <UiMenu.Item
                disabled={Boolean(existingCaptain)}
                onSelect={() => onRole('captain')}
              >
                {existingCaptain ? `Слот капитана занят (${existingCaptain.name})` : 'Занять слот капитана'}
              </UiMenu.Item>
            )}
            <UiMenu.Item active={member.role === 'operative'} onSelect={() => onRole('operative')}>
              В отгадывающие
            </UiMenu.Item>
            <UiMenu.Item active={member.role === 'spectator'} onSelect={() => onRole('spectator')}>
              В зрители
            </UiMenu.Item>
            <UiMenu.Item active={member.team === 'red'} onSelect={() => onTeam('red')}>
              В красные
            </UiMenu.Item>
            <UiMenu.Item active={member.team === 'blue'} onSelect={() => onTeam('blue')}>
              В синие
            </UiMenu.Item>
          </>
        ) : isSelf && rolesLocked ? (
          <UiMenu.Item disabled>Слоты закрыты хостом</UiMenu.Item>
        ) : (
          <UiMenu.Item disabled>Нет прав на смену роли</UiMenu.Item>
        )}
      </UiMenu.Group>

      {viewerIsHost && !member.isHost && (
        <>
          <UiMenu.Separator />
          <UiMenu.Group label="Управление хоста">
            <UiMenu.Item tone="warn" onSelect={onKick}>Исключить из комнаты</UiMenu.Item>
            <UiMenu.Item tone="danger" onSelect={onBan}>Забанить</UiMenu.Item>
          </UiMenu.Group>
        </>
      )}
    </UiMenu>
  );
}

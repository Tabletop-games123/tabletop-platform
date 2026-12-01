import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';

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
  chatEnabled?: boolean;
  muted?: boolean;
  onToggleMute?: () => void;
  onTransferHost?: () => void;
  onWatch?: () => void;
  onClose: () => void;
  onRole: (role: RoomRole) => void;
  onTeam: (team: Team) => void;
  onRename: (newName: string) => void;
  onKick: () => void;
  onBan: () => void;
}

function teamLabel(team: Team | null): string {
  return team === 'red' ? 'Красные' : team === 'blue' ? 'Синие' : 'Без команды';
}

export function MemberMenu({
  member,
  members,
  isSelf,
  viewerIsHost,
  rolesLocked,
  anchor,
  point,
  chatEnabled = false,
  muted = false,
  onToggleMute,
  onTransferHost,
  onWatch,
  onClose,
  onRole,
  onTeam,
  onRename,
  onKick,
  onBan,
}: MemberMenuProps) {
  const [nameDraft, setNameDraft] = useState(member.name);
  const [renaming, setRenaming] = useState(false);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const trimmedName = nameDraft.trim();
  const renameDisabled = !trimmedName || trimmedName === member.name;
  const canEditRoles = viewerIsHost || (isSelf && !rolesLocked);
  const canRename = isSelf;
  const showMute = Boolean(!isSelf && chatEnabled && onToggleMute);
  const showRoleActions = isSelf ? (canEditRoles || rolesLocked) : viewerIsHost;
  const showHostTools = viewerIsHost && !isSelf;
  const roleLabel = member.role === 'captain' ? 'Капитан' : member.role === 'operative' ? 'Отгадывающий' : 'Зритель';
  const currentTeam = member.team;
  const oppositeTeam: Team | null = currentTeam === 'red' ? 'blue' : currentTeam === 'blue' ? 'red' : null;
  const existingCaptain = currentTeam
    ? members.find((candidate) => (
        candidate.id !== member.id && candidate.team === currentTeam && candidate.role === 'captain'
      ))
    : undefined;
  const placement: PopoverPlacement = point
    ? 'bottom-start'
    : currentTeam === 'red'
      ? 'right-start'
      : currentTeam === 'blue'
        ? 'left-start'
        : 'bottom-end';

  useEffect(() => {
    if (!renaming) return;
    const frame = window.requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [renaming]);

  const handleRenameSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!renameDisabled) {
      onRename(trimmedName);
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
          <header className="member-menu-rename__header">
            <strong>Сменить ник</strong>
            <span aria-live="polite">{nameDraft.length}/20</span>
          </header>
          <input
            ref={renameInputRef}
            className="ui-input ui-input--sm"
            value={nameDraft}
            onChange={(event) => setNameDraft(event.target.value)}
            maxLength={20}
            placeholder="Новый никнейм"
            autoComplete="off"
            aria-label="Новый никнейм"
            onKeyDown={handleRenameKeyDown}
          />
          <div className="member-menu-rename__actions">
            <button className="ui-button ui-button--ghost ui-button--sm" type="button" onClick={() => setRenaming(false)}>Назад</button>
            <button className="ui-button ui-button--primary ui-button--sm" type="submit" disabled={renameDisabled}>Сохранить</button>
          </div>
        </form>
      </UiPopover>
    );
  }

  const roleTransitions: ReactNode = (() => {
    if (!canEditRoles) return null;

    if (member.role === 'captain' && currentTeam) {
      return (
        <>
          <UiMenu.Item onSelect={() => onRole('operative')}>В отгадывающие</UiMenu.Item>
          <UiMenu.Item onSelect={() => onRole('spectator')}>В зрители</UiMenu.Item>
          {oppositeTeam && (
            <UiMenu.Item onSelect={() => onTeam(oppositeTeam)}>
              В {oppositeTeam === 'red' ? 'красные' : 'синие'}
            </UiMenu.Item>
          )}
        </>
      );
    }

    if (member.role === 'operative' && currentTeam) {
      return (
        <>
          <UiMenu.Item
            disabled={Boolean(existingCaptain)}
            trailing={existingCaptain ? 'Занят' : undefined}
            onSelect={() => onRole('captain')}
          >
            {viewerIsHost && !isSelf ? 'Назначить капитаном' : 'Стать капитаном'}
          </UiMenu.Item>
          <UiMenu.Item onSelect={() => onRole('spectator')}>В зрители</UiMenu.Item>
          {oppositeTeam && (
            <UiMenu.Item onSelect={() => onTeam(oppositeTeam)}>
              В {oppositeTeam === 'red' ? 'красные' : 'синие'}
            </UiMenu.Item>
          )}
        </>
      );
    }

    return (
      <>
        <UiMenu.Item onSelect={() => onTeam('red')}>В красные</UiMenu.Item>
        <UiMenu.Item onSelect={() => onTeam('blue')}>В синие</UiMenu.Item>
      </>
    );
  })();

  const playerActions = Boolean(onWatch) || canRename || showMute;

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
        subtitle={`${roleLabel} · ${teamLabel(member.team)}`}
        badge={member.isHost ? 'ХОСТ' : undefined}
      />

      {playerActions && (
        <UiMenu.Group>
          {onWatch && <UiMenu.Item onSelect={onWatch}>Смотреть от этого игрока</UiMenu.Item>}
          {canRename && (
            <UiMenu.Item closeOnSelect={false} onSelect={() => setRenaming(true)}>
              Сменить ник
            </UiMenu.Item>
          )}
          {showMute && (
            <UiMenu.Item onSelect={() => onToggleMute?.()}>
              {muted ? 'Разглушить в чате' : 'Заглушить в чате'}
            </UiMenu.Item>
          )}
        </UiMenu.Group>
      )}

      {showRoleActions && (
        <>
          <UiMenu.Separator />
          <UiMenu.Group>
            {roleTransitions ?? (
              <UiMenu.Item disabled>Слоты закрыты хостом</UiMenu.Item>
            )}
          </UiMenu.Group>
        </>
      )}

      {showHostTools && onTransferHost && (
        <>
          <UiMenu.Separator />
          <UiMenu.Group>
            <UiMenu.Item onSelect={onTransferHost}>Передать хоста</UiMenu.Item>
          </UiMenu.Group>
        </>
      )}

      {showHostTools && (
        <>
          <UiMenu.Separator />
          <UiMenu.Group>
            <UiMenu.Item tone="warn" onSelect={onKick}>Исключить из комнаты</UiMenu.Item>
            <UiMenu.Item tone="danger" onSelect={onBan}>Забанить</UiMenu.Item>
          </UiMenu.Group>
        </>
      )}
    </UiMenu>
  );
}

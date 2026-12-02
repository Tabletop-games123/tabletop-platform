import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';

import type { Team } from '@tabletop/game-codenames/core';
import type { PublicProfile } from '@tabletop/shared';

import type { RoomMember, RoomRole } from './lobby';
import type { PopoverPlacement } from '../../ui/popoverPosition';
import { UiMenu } from '../../components/UiMenu';
import { UiButton, UiInput } from '../../components/ui';
import {
  UiBanIcon,
  UiChatIcon,
  UiChatOffIcon,
  UiCrownIcon,
  UiEyeIcon,
  UiHostIcon,
  UiLogOutIcon,
  UiOperativeIcon,
  UiPencilIcon,
  UiTeamDot,
  UiUserMinusIcon,
  UiUserIcon,
} from '../../components/UiIcons';
import { GuestMenuHeader, ProfileMenuHeader } from '../../profile/ProfileUI';
import { FriendMenuItems } from '../../social/FriendButton';
import { useSocial } from '../../social/SocialProvider';
import { removeFriend } from '../../network/api';

type MemberMenuView =
  | 'menu'
  | 'rename'
  | 'confirm_transfer_host'
  | 'confirm_kick'
  | 'confirm_ban'
  | 'confirm_remove_friend';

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
  onOpenProfile?: (profile: PublicProfile) => void;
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
  onOpenProfile,
  onClose,
  onRole,
  onTeam,
  onRename,
  onKick,
  onBan,
}: MemberMenuProps) {
  const { friends, refreshFriends } = useSocial();
  const [nameDraft, setNameDraft] = useState(member.name);
  const [view, setView] = useState<MemberMenuView>('menu');
  const renameInputRef = useRef<HTMLInputElement>(null);
  const confirmBackRef = useRef<HTMLButtonElement>(null);
  const trimmedName = nameDraft.trim();
  const renameDisabled = !trimmedName || trimmedName === member.name;
  const canEditRoles = viewerIsHost || (isSelf && !rolesLocked);
  const canRename = isSelf && !member.isAuthenticated;
  const showMute = Boolean(!isSelf && chatEnabled && onToggleMute);
  const showRoleActions = isSelf ? (canEditRoles || rolesLocked) : viewerIsHost;
  const showHostTools = viewerIsHost && !isSelf;
  const isFriend = Boolean(
    member.profile
    && friends?.friends.some((entry) => entry.user.id === member.profile!.id),
  );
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
    setView('menu');
    setNameDraft(member.name);
  }, [member.id, member.name]);

  useEffect(() => {
    if (view !== 'rename') return;
    const frame = window.requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [view]);

  useEffect(() => {
    if (!view.startsWith('confirm_')) return;
    const frame = window.requestAnimationFrame(() => confirmBackRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [view]);

  const handleRenameSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!renameDisabled) {
      onRename(trimmedName);
    }
  };

  const handleInnerKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    setView('menu');
  };

  const renameForm = (
    <form className="member-menu-rename" onSubmit={handleRenameSubmit} onKeyDown={handleInnerKeyDown}>
      <header className="member-menu-rename__header">
        <strong>Сменить ник</strong>
        <span aria-live="polite">{nameDraft.length}/20</span>
      </header>
      <UiInput
        ref={renameInputRef}
        size="sm"
        value={nameDraft}
        onChange={(event) => setNameDraft(event.target.value)}
        maxLength={20}
        placeholder="Новый никнейм"
        autoComplete="off"
        aria-label="Новый никнейм"
      />
      <div className="member-menu-rename__actions">
        <UiButton variant="ghost" size="sm" onClick={() => setView('menu')}>Назад</UiButton>
        <UiButton variant="primary" size="sm" type="submit" disabled={renameDisabled}>Сохранить</UiButton>
      </div>
    </form>
  );

  const confirmCopy = {
    confirm_transfer_host: {
      title: 'Передать хоста',
      description: 'Вы передадите управление комнатой игроку и потеряете права хоста.',
      action: 'Передать',
      tone: 'primary',
      onConfirm: onTransferHost,
    },
    confirm_kick: {
      title: 'Исключить',
      description: 'Игрок покинет комнату, но сможет вернуться по ссылке.',
      action: 'Исключить',
      tone: 'warn',
      onConfirm: onKick,
    },
    confirm_ban: {
      title: 'Забанить',
      description: 'Игрок не сможет вернуться в комнату, пока вы не разбаните его в настройках.',
      action: 'Забанить',
      tone: 'danger',
      onConfirm: onBan,
    },
    confirm_remove_friend: {
      title: 'Удалить из друзей',
      description: 'Игрок останется в комнате, но больше не будет в вашем списке друзей.',
      action: 'Удалить',
      tone: 'danger',
      onConfirm: () => {
        if (member.profile) {
          void removeFriend(member.profile.id).then(refreshFriends);
        }
      },
    },
  } as const;

  const confirmView = view.startsWith('confirm_')
    ? view as Exclude<MemberMenuView, 'menu' | 'rename'>
    : null;
  const confirm = confirmView ? confirmCopy[confirmView] : null;
  const confirmForm = confirm ? (
    <form
      className="member-menu-confirm"
      onKeyDown={handleInnerKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        confirm.onConfirm?.();
        onClose();
      }}
    >
      <header className="member-menu-confirm__title" title={`${confirm.title}: ${member.name}`}>
        {confirm.title} · {member.name}
      </header>
      <p className="member-menu-confirm__description">{confirm.description}</p>
      <div className="member-menu-confirm__actions">
        <UiButton
          ref={confirmBackRef}
          variant="ghost"
          size="sm"
          onClick={() => setView('menu')}
        >
          Назад
        </UiButton>
        <UiButton
          variant={confirm.tone}
          size="sm"
          type="submit"
        >
          {confirm.action}
        </UiButton>
      </div>
    </form>
  ) : null;

  const roleTransitions: ReactNode = (() => {
    if (!canEditRoles) return null;

    if (member.role === 'captain' && currentTeam) {
      return (
        <>
          <UiMenu.Item icon={<UiOperativeIcon />} onSelect={() => onRole('operative')}>В отгадывающие</UiMenu.Item>
          <UiMenu.Item icon={<UiEyeIcon />} onSelect={() => onRole('spectator')}>В зрители</UiMenu.Item>
          {oppositeTeam && (
            <UiMenu.Item icon={<UiTeamDot team={oppositeTeam} />} onSelect={() => onTeam(oppositeTeam)}>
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
            icon={<UiCrownIcon />}
            disabled={Boolean(existingCaptain)}
            trailing={existingCaptain ? 'Занят' : undefined}
            onSelect={() => onRole('captain')}
          >
            {viewerIsHost && !isSelf ? 'Назначить капитаном' : 'Стать капитаном'}
          </UiMenu.Item>
          <UiMenu.Item icon={<UiEyeIcon />} onSelect={() => onRole('spectator')}>В зрители</UiMenu.Item>
          {oppositeTeam && (
            <UiMenu.Item icon={<UiTeamDot team={oppositeTeam} />} onSelect={() => onTeam(oppositeTeam)}>
              В {oppositeTeam === 'red' ? 'красные' : 'синие'}
            </UiMenu.Item>
          )}
        </>
      );
    }

    return (
      <>
        <UiMenu.Item icon={<UiTeamDot team="red" />} onSelect={() => onTeam('red')}>В красные</UiMenu.Item>
        <UiMenu.Item icon={<UiTeamDot team="blue" />} onSelect={() => onTeam('blue')}>В синие</UiMenu.Item>
      </>
    );
  })();

  const playerActions = Boolean(onWatch)
    || canRename
    || showMute
    || Boolean(member.profile && onOpenProfile)
    || Boolean(member.profile && !isSelf);
  const content = view === 'rename' ? renameForm : confirmForm;

  return (
    <UiMenu
      open
      onClose={onClose}
      anchor={point ?? anchor}
      placement={placement}
      ariaLabel={view === 'menu' ? `Участник ${member.name}` : `${confirm?.title ?? 'Сменить ник'}: ${member.name}`}
      id="room-member-menu"
      variant={view === 'menu' ? 'menu' : 'dialog'}
      content={content ?? undefined}
      className={`ui-popover--member-menu${member.profile ? ' ui-popover--member-profile' : ''}`}
    >
      {member.profile ? (
        <ProfileMenuHeader
          profile={member.profile}
          badge={member.isHost ? 'ХОСТ' : undefined}
          friendMark={isFriend}
          onOpen={() => onOpenProfile?.(member.profile!)}
        />
      ) : (
        <GuestMenuHeader
          name={member.name}
          seed={member.id}
          avatarUrl={member.avatarUrl}
          badge={member.isHost ? 'ХОСТ' : 'ГОСТЬ'}
        />
      )}

      {playerActions && (
        <UiMenu.Group>
          {member.profile && onOpenProfile && (
            <UiMenu.Item icon={<UiUserIcon />} onSelect={() => onOpenProfile(member.profile!)}>Открыть профиль</UiMenu.Item>
          )}
          {member.profile && !isSelf && <FriendMenuItems targetUserId={member.profile.id} />}
          {onWatch && <UiMenu.Item icon={<UiEyeIcon />} onSelect={onWatch}>Смотреть от этого игрока</UiMenu.Item>}
          {canRename && (
            <UiMenu.Item icon={<UiPencilIcon />} closeOnSelect={false} onSelect={() => setView('rename')}>
              Сменить ник
            </UiMenu.Item>
          )}
          {showMute && (
            <UiMenu.Item icon={muted ? <UiChatOffIcon /> : <UiChatIcon />} onSelect={() => onToggleMute?.()}>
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
            <UiMenu.Item
              icon={<UiHostIcon />}
              closeOnSelect={false}
              onSelect={() => setView('confirm_transfer_host')}
            >
              Передать хоста
            </UiMenu.Item>
          </UiMenu.Group>
        </>
      )}

      {isFriend && member.profile && !isSelf && (
        <>
          <UiMenu.Separator />
          <UiMenu.Group>
            <UiMenu.Item
              icon={<UiUserMinusIcon />}
              tone="danger"
              closeOnSelect={false}
              onSelect={() => setView('confirm_remove_friend')}
            >
              Удалить из друзей
            </UiMenu.Item>
          </UiMenu.Group>
        </>
      )}

      {showHostTools && (
        <>
          <UiMenu.Separator />
          <UiMenu.Group>
            <UiMenu.Item
              icon={<UiLogOutIcon />}
              tone="warn"
              closeOnSelect={false}
              onSelect={() => setView('confirm_kick')}
            >
              Исключить
            </UiMenu.Item>
            <UiMenu.Item
              icon={<UiBanIcon />}
              tone="danger"
              closeOnSelect={false}
              onSelect={() => setView('confirm_ban')}
            >
              Забанить
            </UiMenu.Item>
          </UiMenu.Group>
        </>
      )}
    </UiMenu>
  );
}

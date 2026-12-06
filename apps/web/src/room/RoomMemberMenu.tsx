import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';

import type { PublicProfile } from '@tabletop/shared';

import type { RoomMember } from '../games/codenames/lobby';
import type { PopoverPlacement } from '../ui/popoverPosition';
import { UiMenu } from '../components/UiMenu';
import { UiButton, UiInput } from '../components/ui';
import {
  UiBanIcon,
  UiChatIcon,
  UiChatOffIcon,
  UiHostIcon,
  UiLogOutIcon,
  UiPencilIcon,
  UiUserMinusIcon,
  UiUserIcon,
} from '../components/UiIcons';
import { GuestMenuHeader, ProfileMenuHeader } from '../profile/ProfileUI';
import { FriendMenuItems } from '../social/FriendButton';
import { useSocial } from '../social/SocialProvider';
import { removeFriend } from '../network/api';

type RoomMemberMenuView =
  | 'menu'
  | 'rename'
  | 'confirm_transfer_host'
  | 'confirm_kick'
  | 'confirm_ban'
  | 'confirm_remove_friend';

export interface RoomMemberMenuProps {
  member: RoomMember;
  isSelf: boolean;
  viewerIsHost: boolean;
  anchor: HTMLElement | null;
  point?: { x: number; y: number } | null;
  chatEnabled?: boolean;
  muted?: boolean;
  onToggleMute?: () => void;
  onTransferHost?: () => void;
  onOpenProfile?: (profile: PublicProfile) => void;
  onClose: () => void;
  onRename: (newName: string) => void;
  onKick: () => void;
  onBan: () => void;
  /** Игровая секция (смена команды/роли), вставляется между общими действиями. */
  renderGameMenu?: (ctx: { close: () => void }) => ReactNode;
}

/** Общий каркас контекстного меню участника комнаты; игра подставляет только свою игровую секцию. */
export function RoomMemberMenu({
  member,
  isSelf,
  viewerIsHost,
  anchor,
  point,
  chatEnabled = false,
  muted = false,
  onToggleMute,
  onTransferHost,
  onOpenProfile,
  onClose,
  onRename,
  onKick,
  onBan,
  renderGameMenu,
}: RoomMemberMenuProps) {
  const { friends, refreshFriends } = useSocial();
  const [nameDraft, setNameDraft] = useState(member.name);
  const [view, setView] = useState<RoomMemberMenuView>('menu');
  const renameInputRef = useRef<HTMLInputElement>(null);
  const confirmBackRef = useRef<HTMLButtonElement>(null);
  const trimmedName = nameDraft.trim();
  const renameDisabled = !trimmedName || trimmedName === member.name;
  const canRename = isSelf && !member.isAuthenticated;
  const showMute = Boolean(!isSelf && chatEnabled && onToggleMute);
  const showHostTools = viewerIsHost && !isSelf;
  const isFriend = Boolean(
    member.profile
    && friends?.friends.some((entry) => entry.user.id === member.profile!.id),
  );
  const placement: PopoverPlacement = point ? 'bottom-start' : 'right-start';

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
      description: 'Игрок будет удалён из вашего списка друзей.',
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
    ? view as Exclude<RoomMemberMenuView, 'menu' | 'rename'>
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
      <header className="member-menu-confirm__title">
        {confirm.title} · {member.name}
      </header>
      <p className="member-menu-confirm__description">{confirm.description}</p>
      <div className="member-menu-confirm__actions">
        <UiButton
          ref={confirmBackRef}
          variant="secondary"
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

  const gameMenu = renderGameMenu?.({ close: onClose });
  const playerActions = canRename
    || showMute
    || Boolean(member.profile && onOpenProfile)
    || Boolean(member.profile && !isSelf);
  const content = view === 'rename' ? renameForm : confirmForm;
  const ariaLabel = view === 'menu'
    ? 'Участник ' + member.name
    : (confirm?.title ?? 'Сменить ник') + ': ' + member.name;

  return (
    <UiMenu
      open
      onClose={onClose}
      anchor={point ?? anchor}
      placement={placement}
      offset={10}
      ariaLabel={ariaLabel}
      id="room-member-menu"
      variant={view === 'menu' ? 'menu' : 'dialog'}
      content={content ?? undefined}
      className={'ui-popover--member-menu' + (member.profile ? ' ui-popover--member-profile' : '')}
    >
      {member.profile ? (
        <ProfileMenuHeader
          profile={member.profile}
          friendMark={isFriend}
          onOpen={() => onOpenProfile?.(member.profile!)}
        />
      ) : (
        <GuestMenuHeader
          name={member.name}
          seed={member.id}
          avatarUrl={member.avatarUrl}
          {...(member.isHost ? {} : { badge: 'ГОСТЬ' })}
        />
      )}

      {playerActions && (
        <UiMenu.Group>
          {member.profile && onOpenProfile && (
            <UiMenu.Item icon={<UiUserIcon />} onSelect={() => onOpenProfile(member.profile!)}>Открыть профиль</UiMenu.Item>
          )}
          {member.profile && !isSelf && <FriendMenuItems targetUserId={member.profile.id} />}
          {canRename && (
            <UiMenu.Item icon={<UiPencilIcon />} closeOnSelect={false} onSelect={() => setView('rename')}>
              Сменить ник
            </UiMenu.Item>
          )}
          {showMute && (
            <UiMenu.Item icon={muted ? <UiChatOffIcon /> : <UiChatIcon />} onSelect={() => onToggleMute?.()}>
              {muted ? 'Показать сообщения' : 'Скрыть сообщения'}
            </UiMenu.Item>
          )}
        </UiMenu.Group>
      )}

      {gameMenu && (
        <>
          <UiMenu.Separator />
          <UiMenu.Group>{gameMenu}</UiMenu.Group>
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

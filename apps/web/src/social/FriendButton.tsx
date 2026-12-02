import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { Tooltip, UiButton, UiChip, UiIconButton } from '../components/ui';
import { UiMenu } from '../components/UiMenu';
import {
  UiCheckIcon,
  UiCloseIcon,
  UiTrashIcon,
  UiUserMinusIcon,
  UiUserPlusIcon,
} from '../components/UiIcons';
import { acceptFriend, removeFriend, requestFriend } from '../network/api';
import { useSocial } from './SocialProvider';

export function RemoveFriendButton({
  targetUserId,
  displayName,
  iconOnly = false,
  icon = 'trash',
  tooltip,
  className,
}: {
  targetUserId: string;
  displayName?: string;
  iconOnly?: boolean;
  icon?: 'trash' | 'minus';
  tooltip?: string;
  className?: string;
}) {
  const { refreshFriends } = useSocial();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const label = displayName ? `Удалить ${displayName} из друзей` : 'Удалить из друзей';
  const remove = () => {
    setBusy(true);
    void removeFriend(targetUserId).then(refreshFriends).finally(() => setBusy(false));
  };

  if (confirming) {
    if (iconOnly) {
      return (
        <span className="friend-remove-confirm">
          <UiIconButton
            variant="compact"
            size="sm"
            className="friend-remove-confirm-icon is-confirm"
            aria-label="Подтвердить удаление"
            disabled={busy}
            onClick={remove}
          >
            <UiCheckIcon />
          </UiIconButton>
          <UiIconButton
            variant="compact"
            size="sm"
            className="friend-remove-confirm-icon"
            aria-label="Отменить удаление"
            disabled={busy}
            onClick={() => setConfirming(false)}
          >
            <UiCloseIcon />
          </UiIconButton>
        </span>
      );
    }
    return (
      <span className="friend-remove-confirm">
        <UiButton
          size="sm"
          variant="danger"
          disabled={busy}
          onClick={remove}
        >
          Удалить
        </UiButton>
        <UiButton size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
          Отмена
        </UiButton>
      </span>
    );
  }

  if (iconOnly) {
    return (
      <Tooltip content={tooltip ?? label}>
      <UiIconButton
        variant="compact"
        size="sm"
        className={className ? `friend-remove-icon ${className}` : 'friend-remove-icon'}
        aria-label={label}
        onClick={() => setConfirming(true)}
      >
        {icon === 'minus' ? <UiUserMinusIcon /> : <UiTrashIcon />}
      </UiIconButton>
      </Tooltip>
    );
  }

  return (
    <UiButton
      size="sm"
      variant="danger"
      className={className}
      onClick={() => setConfirming(true)}
    >
      Удалить из друзей
    </UiButton>
  );
}

export function FriendButton({
  targetUserId,
  className,
  showRemove = false,
  friendsOnly = false,
}: {
  targetUserId: string;
  className?: string;
  showRemove?: boolean;
  friendsOnly?: boolean;
}) {
  const { user, friends, refreshFriends } = useSocial();
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(Boolean(friends));

  useEffect(() => {
    if (friends || !user) return;
    let active = true;
    void refreshFriends().then(() => {
      if (active) setLoaded(true);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [friends, refreshFriends, user]);

  if (!user || user.id === targetUserId) {
    return null;
  }

  const friend = friends?.friends.find((entry) => entry.user.id === targetUserId);
  const outgoing = friends?.outgoing.find((entry) => entry.user.id === targetUserId);
  const incoming = friends?.incoming.find((entry) => entry.user.id === targetUserId);

  if (friendsOnly && !friend) {
    return null;
  }

  if (!loaded && !friends) {
    return <span className={className} aria-hidden="true" />;
  }

  const wrap = (content: ReactNode) => (
    <span className={className ? `friend-button-group ${className}` : 'friend-button-group'}>
      {content}
    </span>
  );

  if (friend) {
    return wrap(
      <>
        <UiChip size="sm" muted>✓ В друзьях</UiChip>
        {showRemove && <RemoveFriendButton targetUserId={targetUserId} displayName={friend.user.displayName} />}
      </>,
    );
  }
  if (outgoing) {
    return wrap(<UiChip size="sm" muted>Заявка отправлена</UiChip>);
  }
  if (incoming) {
    return wrap(
      <UiButton
        size="sm"
        variant="primary"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void acceptFriend(incoming.id).then(refreshFriends).finally(() => setBusy(false));
        }}
      >
        Принять заявку
      </UiButton>,
    );
  }
  return wrap(
    <UiButton
      size="sm"
      variant="secondary"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void requestFriend(targetUserId).then(refreshFriends).finally(() => setBusy(false));
      }}
    >
      Добавить в друзья
    </UiButton>,
  );
}

export function FriendMenuItems({ targetUserId }: { targetUserId: string }) {
  const { user, friends, refreshFriends } = useSocial();
  const [busy, setBusy] = useState(false);
  const friend = friends?.friends.find((entry) => entry.user.id === targetUserId);
  const outgoing = friends?.outgoing.find((entry) => entry.user.id === targetUserId);
  const incoming = friends?.incoming.find((entry) => entry.user.id === targetUserId);

  if (!user || user.id === targetUserId || friend) {
    return null;
  }
  if (!friends) {
    return null;
  }
  if (outgoing) {
    return <UiMenu.Item icon={<UiUserPlusIcon />} disabled>Заявка отправлена</UiMenu.Item>;
  }
  if (incoming) {
    return (
      <UiMenu.Item
        icon={<UiUserPlusIcon />}
        onSelect={() => {
          if (busy) return;
          setBusy(true);
          void acceptFriend(incoming.id).then(refreshFriends).finally(() => setBusy(false));
        }}
      >
        Принять заявку
      </UiMenu.Item>
    );
  }
  return (
    <UiMenu.Item
      icon={<UiUserPlusIcon />}
      onSelect={() => {
        if (busy) return;
        setBusy(true);
        void requestFriend(targetUserId).then(refreshFriends).finally(() => setBusy(false));
      }}
    >
      Добавить в друзья
    </UiMenu.Item>
  );
}

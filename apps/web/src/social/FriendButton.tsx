import { useEffect, useState } from 'react';

import { UiButton } from '../components/ui';
import { acceptFriend, requestFriend } from '../network/api';
import { useSocial } from './SocialProvider';

export function FriendButton({
  targetUserId,
  className,
}: {
  targetUserId: string;
  className?: string;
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

  if (!loaded && !friends) {
    return <span className={className} aria-hidden="true" />;
  }

  if (friend) {
    return <UiButton size="sm" variant="secondary" className={className} disabled>В друзьях</UiButton>;
  }
  if (outgoing) {
    return <UiButton size="sm" variant="secondary" className={className} disabled>Заявка отправлена</UiButton>;
  }
  if (incoming) {
    return (
      <UiButton
        size="sm"
        variant="primary"
        className={className}
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void acceptFriend(incoming.id).then(refreshFriends).finally(() => setBusy(false));
        }}
      >
        Принять заявку
      </UiButton>
    );
  }
  return (
    <UiButton
      size="sm"
      variant="secondary"
      className={className}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void requestFriend(targetUserId).then(refreshFriends).finally(() => setBusy(false));
      }}
    >
      Добавить в друзья
    </UiButton>
  );
}

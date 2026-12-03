import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

import type {
  FriendDTO,
  FriendRequestDTO,
  PublicProfile,
  SocialUserDTO,
} from '@tabletop/shared';

import {
  Tooltip,
  UiButton,
  UiChip,
  UiIconButton,
  UiInput,
  UiModal,
  UiStatusDot,
  UiSwitch,
} from '../components/ui';
import type { UiSwitchOption } from '../components/ui';
import { UiCheckIcon, UiCloseIcon, UiFriendsIcon, UiSearchIcon } from '../components/UiIcons';
import {
  acceptFriend,
  declineFriend,
  getFriends,
  inviteFriend,
  searchUsers,
} from '../network/api';
import { cachedPublicProfile, peekFriends } from '../network/cache';
import { ProfileModal } from '../profile/ProfileUI';
import { AvatarImage } from '../profile/AvatarImage';
import { FriendButton, RemoveFriendButton } from './FriendButton';
import { useSocial } from './SocialProvider';

function MiniAvatar({ user, size = 'sm' }: { user: SocialUserDTO; size?: 'sm' | 'md' }) {
  return (
    <span className={`profile-avatar profile-avatar--${size} profile-avatar--frame-${user.frameId}`}>
      <AvatarImage src={user.avatarUrl} seed={user.id} alt="" />
    </span>
  );
}

function statusLabel(friend: FriendDTO): string {
  if (friend.status === 'in_room' && friend.roomCode) return `В комнате ${friend.roomCode}`;
  return friend.status === 'online' ? 'Онлайн' : 'Не в сети';
}

function FriendCard({
  friend,
  onOpen,
  onInvite,
  inviting,
  canInvite,
}: {
  friend: FriendDTO;
  onOpen: () => void;
  onInvite: () => void;
  inviting: boolean;
  canInvite: boolean;
}) {
  return (
    <div className="social-card">
      <button type="button" className="social-card__person" onClick={onOpen}>
        <MiniAvatar user={friend.user} />
        <span className="social-card__name">
          <strong>{friend.user.displayName}</strong>
          <UiChip size="sm" active={friend.status !== 'offline'} muted={friend.status === 'offline'} className="social-status-chip">
            <UiStatusDot status={friend.status === 'offline' ? 'muted' : 'online'} />
            {statusLabel(friend)}
          </UiChip>
        </span>
      </button>
      <span className="social-card__actions">
        <RemoveFriendButton
          targetUserId={friend.user.id}
          displayName={friend.user.displayName}
          iconOnly
        />
        <Tooltip content={!canInvite ? 'Сначала войдите в комнату' : friend.status === 'offline' ? 'Друг не в сети' : 'Пригласить в комнату'}>
          <UiButton
            size="sm"
            variant="secondary"
            disabled={!canInvite || friend.status === 'offline' || inviting}
            onClick={onInvite}
          >
            {inviting ? 'Отправлено' : 'Пригласить'}
          </UiButton>
        </Tooltip>
      </span>
    </div>
  );
}

function RequestCard({
  request,
  incoming,
  onOpen,
  onAccept,
  onDecline,
  busy,
}: {
  request: FriendRequestDTO;
  incoming: boolean;
  onOpen: () => void;
  onAccept: () => void;
  onDecline: () => void;
  busy: boolean;
}) {
  return (
    <div className="social-card">
      <button type="button" className="social-card__person" onClick={onOpen}>
        <MiniAvatar user={request.user} />
        <span className="social-card__name">
          <strong>{request.user.displayName}</strong>
          <span className="social-card__status">{incoming ? 'Хочет добавить вас' : 'Заявка отправлена'}</span>
        </span>
      </button>
      {incoming ? (
        <span className="social-card__actions">
          <Tooltip content="Принять">
            <UiIconButton
              size="sm"
              variant="compact"
              className="friend-request-accept"
              aria-label="Принять заявку"
              disabled={busy}
              onClick={onAccept}
            >
              <UiCheckIcon />
            </UiIconButton>
          </Tooltip>
          <Tooltip content="Отклонить">
            <UiIconButton
              size="sm"
              variant="compact"
              className="friend-request-decline"
              aria-label="Отклонить заявку"
              disabled={busy}
              onClick={onDecline}
            >
              <UiCloseIcon />
            </UiIconButton>
          </Tooltip>
        </span>
      ) : (
        <UiChip size="sm" muted>Ожидание</UiChip>
      )}
    </div>
  );
}

export function FriendsPanel({ onClose }: { onClose: () => void }) {
  const { friends: contextFriends, refreshFriends } = useSocial();
  const location = useLocation();
  const [tab, setTab] = useState<'friends' | 'requests'>('friends');
  const [data, setData] = useState(() => contextFriends ?? peekFriends() ?? null);
  const [loading, setLoading] = useState(!contextFriends && !peekFriends());
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SocialUserDTO[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const roomCode = location.pathname.match(/^\/room\/([A-Z0-9]{6})/i)?.[1]?.toUpperCase() ?? null;

  const requestId = useRef(0);
  const searchId = useRef(0);

  const reload = async () => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const next = await getFriends();
      if (requestId.current === id) setData(next);
      await refreshFriends();
    } catch (err) {
      if (requestId.current === id) {
        setError(err instanceof Error ? err.message : 'Не удалось загрузить друзей');
      }
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (contextFriends) setData(contextFriends);
  }, [contextFriends]);

  const incomingCount = data?.incoming.length ?? 0;
  const accepted = data?.friends ?? [];
  const switchOptions: UiSwitchOption<'friends' | 'requests'>[] = [
    { id: 'friends', label: 'Друзья' },
    { id: 'requests', label: 'Заявки', ...(incomingCount > 0 ? { badge: incomingCount } : {}) },
  ];
  const requests = useMemo(
    () => [...(data?.incoming ?? []), ...(data?.outgoing ?? [])],
    [data],
  );

  const openProfile = (userId: string) => {
    void cachedPublicProfile(userId).then(setProfile).catch(() => undefined);
  };

  const run = async (id: string, action: () => Promise<void>) => {
    if (busyId) return;
    setBusyId(id);
    setError(null);
    try {
      await action();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выполнить действие');
    } finally {
      setBusyId(null);
    }
  };

  const search = async (value: string) => {
    const id = ++searchId.current;
    if (value.length < 2) {
      setResults([]);
      return;
    }
    try {
      const next = await searchUsers(value);
      if (searchId.current === id) setResults(next);
    } catch (err) {
      if (searchId.current === id) {
        setError(err instanceof Error ? err.message : 'Поиск не удался');
      }
    }
  };

  useEffect(() => {
    const value = query.trim();
    if (value.length < 2) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(() => { void search(value); }, 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  return (
    <>
      <UiModal
        onClose={onClose}
        title="Друзья"
        ariaLabel="Друзья"
        className="friends-panel ui-modal--drawer"
        headerClassName="friends-panel__header"
        autoFocusClose={false}
        closeOnEscape={!profile}
        closeOnBackdrop={!profile}
      >
        <div className="friends-panel__switch">
          <UiSwitch
            options={switchOptions}
            value={tab}
            onChange={setTab}
            ariaLabel="Разделы друзей"
          />
        </div>

        <div className="friends-panel__search">
          <UiInput
            value={query}
            placeholder="Найти игрока по нику"
            aria-label="Поиск игроков"
            clearable
            onClear={() => setQuery('')}
            leadingIcon={<UiSearchIcon />}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>

        {error && <p className="friends-panel__error">{error}</p>}

        {results.length > 0 && (
          <section className="friends-panel__section">
            <h3>Найденные игроки</h3>
            {results.map((found) => (
              <div className="social-card" key={found.id}>
                <button type="button" className="social-card__person" onClick={() => openProfile(found.id)}>
                  <MiniAvatar user={found} />
                  <span className="social-card__name"><strong>{found.displayName}</strong></span>
                </button>
                <FriendButton targetUserId={found.id} />
              </div>
            ))}
          </section>
        )}

        {tab === 'friends' ? (
          <section className="friends-panel__section friends-panel__list">
            <h3>Мои друзья <span>{accepted.length}</span></h3>
            {loading && accepted.length === 0 && <p className="friends-panel__empty">Загружаем друзей…</p>}
            {!loading && accepted.length === 0 && (
              <p className="friends-panel__empty">Пока никого. Найдите игрока выше.</p>
            )}
            {accepted.map((friend) => (
              <FriendCard
                key={friend.user.id}
                friend={friend}
                onOpen={() => openProfile(friend.user.id)}
                canInvite={Boolean(roomCode)}
                inviting={invitingId === friend.user.id}
                onInvite={() => {
                  if (!roomCode) return;
                  setInvitingId(friend.user.id);
                  void inviteFriend(roomCode, friend.user.id)
                    .catch((err) => setError(err instanceof Error ? err.message : 'Не удалось пригласить'))
                    .finally(() => setInvitingId(null));
                }}
              />
            ))}
          </section>
        ) : (
          <section className="friends-panel__section friends-panel__list">
            <h3>Заявки <span>{requests.length}</span></h3>
            {loading && requests.length === 0 && <p className="friends-panel__empty">Загружаем заявки…</p>}
            {!loading && requests.length === 0 && <p className="friends-panel__empty">Новых заявок нет.</p>}
            {requests.map((request) => {
              const incoming = (data?.incoming ?? []).some((entry) => entry.id === request.id);
              return (
                <RequestCard
                  key={request.id}
                  request={request}
                  incoming={incoming}
                  busy={busyId === request.id}
                  onOpen={() => openProfile(request.user.id)}
                  onAccept={() => void run(request.id, () => acceptFriend(request.id))}
                  onDecline={() => void run(request.id, () => declineFriend(request.id))}
                />
              );
            })}
          </section>
        )}
      </UiModal>
      {profile && (
        <ProfileModal
          profile={profile}
          onClose={() => setProfile(null)}
          onOpenProfile={(id) => openProfile(id)}
        />
      )}
    </>
  );
}

export function FriendsButton() {
  const { user, friends } = useSocial();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  const incoming = friends?.incoming.length ?? 0;
  return (
    <>
      <Tooltip content="Друзья">
        <UiIconButton
          aria-label="Друзья"
          className="friends-trigger"
          badge={incoming || null}
          {...(incoming ? { badgeAriaLabel: `${incoming} новых заявок` } : {})}
          onClick={() => setOpen(true)}
        >
          <UiFriendsIcon />
        </UiIconButton>
      </Tooltip>
      {open && <FriendsPanel onClose={() => setOpen(false)} />}
    </>
  );
}

import { useEffect, useMemo, useState } from 'react';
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
} from '../components/ui';
import { UiFriendsIcon, UiSearchIcon } from '../components/UiIcons';
import {
  acceptFriend,
  declineFriend,
  getFriends,
  getPublicProfile,
  inviteFriend,
  requestFriend,
  searchUsers,
} from '../network/api';
import { ProfileModal } from '../profile/ProfileUI';
import { useSocial } from './SocialProvider';

function MiniAvatar({ user, size = 'sm' }: { user: SocialUserDTO; size?: 'sm' | 'md' }) {
  return (
    <span className={`profile-avatar profile-avatar--${size} profile-avatar--frame-${user.frameId}`}>
      {user.avatarUrl
        ? <img src={user.avatarUrl} alt="" />
        : <span aria-hidden="true">{user.displayName.slice(0, 1).toUpperCase()}</span>}
    </span>
  );
}

function statusLabel(friend: FriendDTO): string {
  if (friend.status === 'in_room' && friend.roomCode) return `В комнате ${friend.roomCode}`;
  return friend.status === 'online' ? 'Онлайн' : 'Не в сети';
}

function newRequestsLabel(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${count} новых заявок`;
  if (mod10 === 1) return `${count} новая заявка`;
  if (mod10 >= 2 && mod10 <= 4) return `${count} новые заявки`;
  return `${count} новых заявок`;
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
          <span className="social-card__status">
            <UiStatusDot status={friend.status === 'offline' ? 'offline' : 'online'} />
            {statusLabel(friend)}
          </span>
        </span>
      </button>
      <UiButton
        size="sm"
        variant="secondary"
        disabled={!canInvite || friend.status === 'offline' || inviting}
        title={!canInvite ? 'Сначала войдите в комнату' : friend.status === 'offline' ? 'Друг не в сети' : 'Пригласить в комнату'}
        onClick={onInvite}
      >
        {inviting ? 'Отправлено' : 'Пригласить'}
      </UiButton>
    </div>
  );
}

function RequestCard({
  request,
  incoming,
  onOpen,
  onAction,
  busy,
}: {
  request: FriendRequestDTO;
  incoming: boolean;
  onOpen: () => void;
  onAction: () => void;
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
      <UiButton size="sm" variant={incoming ? 'primary' : 'secondary'} disabled={busy || !incoming} onClick={onAction}>
        {incoming ? 'Принять' : 'Ожидание'}
      </UiButton>
    </div>
  );
}

export function FriendsPanel({ onClose }: { onClose: () => void }) {
  const { user, friends: contextFriends, refreshFriends } = useSocial();
  const location = useLocation();
  const [tab, setTab] = useState<'friends' | 'requests'>('friends');
  const [data, setData] = useState(contextFriends);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SocialUserDTO[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const roomCode = location.pathname.match(/^\/room\/([A-Z0-9]{6})/i)?.[1]?.toUpperCase() ?? null;

  const reload = async () => {
    try {
      const next = await getFriends();
      setData(next);
      await refreshFriends();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить друзей');
    }
  };

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setData(contextFriends);
  }, [contextFriends]);

  const incomingCount = data?.incoming.length ?? 0;
  const accepted = data?.friends ?? [];
  const requests = useMemo(
    () => [...(data?.incoming ?? []), ...(data?.outgoing ?? [])],
    [data],
  );

  const openProfile = (userId: string) => {
    void getPublicProfile(userId).then(setProfile).catch(() => undefined);
  };

  const run = async (id: string, action: () => Promise<void>) => {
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

  const search = async () => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      setResults(await searchUsers(query.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Поиск не удался');
    } finally {
      setSearching(false);
    }
  };

  return (
    <>
      <UiModal
        onClose={onClose}
        title="Друзья"
        subtitle={incomingCount > 0 ? newRequestsLabel(incomingCount) : 'Ваш круг игроков'}
        ariaLabel="Друзья"
        className="friends-panel ui-modal--drawer"
        headerClassName="friends-panel__header"
        autoFocusClose={false}
        closeOnEscape={!profile}
        closeOnBackdrop={!profile}
      >
        <div className="friends-panel__tabs" role="tablist" aria-label="Разделы друзей">
          <UiButton
            role="tab"
            size="sm"
            selected={tab === 'friends'}
            aria-selected={tab === 'friends'}
            onClick={() => setTab('friends')}
          >
            <UiFriendsIcon />
            Друзья
          </UiButton>
          <UiButton
            role="tab"
            size="sm"
            selected={tab === 'requests'}
            aria-selected={tab === 'requests'}
            onClick={() => setTab('requests')}
          >
            Заявки
            {incomingCount > 0 && <UiChip size="sm" active>{incomingCount}</UiChip>}
          </UiButton>
        </div>

        <div className="friends-panel__search">
          <UiInput
            value={query}
            placeholder="Найти игрока по нику"
            aria-label="Поиск игроков"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void search();
            }}
          />
          <UiIconButton aria-label="Найти" onClick={() => void search()} disabled={searching}>
            <UiSearchIcon />
          </UiIconButton>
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
                <UiButton
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setQuery('');
                    setResults([]);
                    void run(`search-${found.id}`, async () => {
                      await requestFriend(found.id);
                    });
                  }}
                >
                  Добавить
                </UiButton>
              </div>
            ))}
          </section>
        )}

        {tab === 'friends' ? (
          <section className="friends-panel__section friends-panel__list">
            <h3>Мои друзья <span>{accepted.length}</span></h3>
            {accepted.length === 0 && <p className="friends-panel__empty">Пока никого. Найдите игрока выше.</p>}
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
            {requests.length === 0 && <p className="friends-panel__empty">Новых заявок нет.</p>}
            {requests.map((request) => {
              const incoming = (data?.incoming ?? []).some((entry) => entry.id === request.id);
              return (
                <RequestCard
                  key={request.id}
                  request={request}
                  incoming={incoming}
                  busy={busyId === request.id}
                  onOpen={() => openProfile(request.user.id)}
                  onAction={() => {
                    if (!incoming) return;
                    void run(request.id, () => acceptFriend(request.id));
                  }}
                />
              );
            })}
            {data && (data.incoming.length > 0 || data.outgoing.length > 0) && (
              <div className="friends-panel__request-actions">
                {data.incoming.map((request) => (
                  <UiButton
                    key={`decline-${request.id}`}
                    variant="ghost"
                    size="sm"
                    disabled={busyId === request.id}
                    onClick={() => void run(request.id, () => declineFriend(request.id))}
                  >
                    Отклонить {request.user.displayName}
                  </UiButton>
                ))}
              </div>
            )}
          </section>
        )}
      </UiModal>
      {profile && (
        <ProfileModal
          profile={profile}
          isOwn={profile.id === user?.id}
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

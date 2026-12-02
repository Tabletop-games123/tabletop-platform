import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';

import type {
  FriendsResponse,
  PublicProfile,
  RoomInviteDTO,
  ServerToClientEvents,
  ClientToServerEvents,
} from '@tabletop/shared';

import { UiButton, UiToast } from '../components/ui';
import { getAuthUser, getFriends } from '../network/api';

interface SocialContextValue {
  user: PublicProfile | null;
  friends: FriendsResponse | null;
  refreshFriends: () => Promise<void>;
}

const SocialContext = createContext<SocialContextValue | null>(null);

export function SocialProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [user, setUser] = useState<PublicProfile | null>(null);
  const [friends, setFriends] = useState<FriendsResponse | null>(null);
  const [invite, setInvite] = useState<RoomInviteDTO | null>(null);
  const socketRef = useRef<Socket<ServerToClientEvents, ClientToServerEvents> | null>(null);
  const refreshRef = useRef<() => Promise<void>>(async () => undefined);

  const refreshFriends = useCallback(async () => {
    try {
      setFriends(await getFriends());
    } catch {
      // Гостю и при сетевой ошибке панель просто останется пустой.
    }
  }, []);
  refreshRef.current = refreshFriends;

  useEffect(() => {
    let active = true;
    void getAuthUser().then((nextUser) => {
      if (active) setUser(nextUser);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!user) {
      setFriends(null);
      return;
    }
    void refreshRef.current();
  }, [user]);

  useEffect(() => {
    if (!user) {
      return;
    }
    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5_000,
    });
    socketRef.current = socket;
    socket.on('friend:presence', (event) => {
      setFriends((current) => {
        if (!current) return current;
        return {
          ...current,
          friends: current.friends.map((friend) => (
            friend.user.id === event.userId
              ? { ...friend, status: event.status, roomCode: event.roomCode }
              : friend
          )),
        };
      });
    });
    socket.on('room:invite', (next) => setInvite(next));
    socket.on('connect', () => { void refreshRef.current(); });
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const onFocus = () => { void refreshRef.current(); };
    window.addEventListener('focus', onFocus);
    const interval = window.setInterval(() => { void refreshRef.current(); }, 30_000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(interval);
    };
  }, [user]);

  const value = useMemo(() => ({ user, friends, refreshFriends }), [user, friends, refreshFriends]);

  return (
    <SocialContext.Provider value={value}>
      {children}
      <UiToast
        open={Boolean(invite)}
        onClose={() => setInvite(null)}
        title={invite ? `${invite.fromUser.displayName} приглашает в комнату` : ''}
        description={invite ? `Комната ${invite.roomCode} · ${invite.mode === 'advanced' ? 'Advanced' : 'Casual'}` : undefined}
        actions={invite && (
          <>
            <UiButton
              variant="primary"
              size="sm"
              onClick={() => {
                const code = invite.roomCode;
                setInvite(null);
                navigate(`/room/${code}`);
              }}
            >
              Войти
            </UiButton>
            <UiButton variant="ghost" size="sm" onClick={() => setInvite(null)}>Скрыть</UiButton>
          </>
        )}
      />
    </SocialContext.Provider>
  );
}

export function useSocial(): SocialContextValue {
  return useContext(SocialContext) ?? {
    user: null,
    friends: null,
    refreshFriends: async () => undefined,
  };
}

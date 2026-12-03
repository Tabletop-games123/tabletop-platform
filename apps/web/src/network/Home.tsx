import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import type { RoomSummaryDTO } from '@tabletop/shared';

import { AccountMenu } from '../profile/ProfileUI';
import { FriendsButton } from '../social/FriendsPanel';
import { UiButton, UiChip, UiInput, UiModeBadge } from '../components/ui';

import { createRoom, createSession, getSession, listRooms } from './api';

export function Home() {
  const navigate = useNavigate();
  const [nickname, setNickname] = useState('');
  const [sessionReady, setSessionReady] = useState(false);
  const [rooms, setRooms] = useState<RoomSummaryDTO[]>([]);
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void getSession().then((session) => {
      setSessionReady(Boolean(session));
      if (session) {
        void listRooms().then(setRooms).catch(() => undefined);
      }
    });
  }, []);

  const ensureSession = useCallback(async (): Promise<boolean> => {
    const existing = await getSession();
    if (existing) {
      return true;
    }
    const clean = nickname.trim().slice(0, 20);
    if (!clean) {
      setError('Введите никнейм');
      return false;
    }
    try {
      await createSession(clean);
      setSessionReady(true);
      setError(null);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти');
      return false;
    }
  }, [nickname]);

  const handleCreate = async () => {
    setBusy(true);
    setError(null);
    try {
      if (await ensureSession()) {
        const room = await createRoom({});
        navigate(`/room/${room.code}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать комнату');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    const code = joinCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      setError('Код комнаты — 6 латинских букв или цифр');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (await ensureSession()) {
        navigate(`/room/${code}`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="home ui-canvas">
      <header className="home__header">
        <strong className="home__brand">КОДИК</strong>
        <span className="home__subtitle">Командные ассоциации 5×5</span>
        <div className="home__actions">
          <FriendsButton />
          <AccountMenu />
        </div>
      </header>

      {!sessionReady && (
        <form
          className="home__card ui-surface"
          onSubmit={(event) => {
            event.preventDefault();
            void handleCreate();
          }}
        >
          <label className="home__label">Ваш никнейм</label>
          <UiInput
            className="home__input"
            value={nickname}
            maxLength={20}
            placeholder="Например, Аня"
            onChange={(event) => setNickname(event.target.value)}
            autoFocus
          />
          <UiButton variant="primary" fullWidth type="submit" disabled={busy}>
            {busy ? 'Создаём…' : 'Создать комнату'}
          </UiButton>
        </form>
      )}

      {sessionReady && (
        <div className="home__card ui-surface">
          <UiButton variant="primary" fullWidth onClick={() => void handleCreate()} disabled={busy}>
            Создать комнату
          </UiButton>
          <div className="home__join ui-action-input">
            <input
              className="home__input ui-action-input__field"
              value={joinCode}
              maxLength={6}
              placeholder="Код комнаты"
              onChange={(event) => setJoinCode(event.target.value)}
            />
            <UiButton className="home__join-btn" onClick={() => void handleJoin()} disabled={busy}>
              Войти
            </UiButton>
          </div>
        </div>
      )}

      {error && <p className="home__error">{error}</p>}

      {rooms.length > 0 && (
        <section className="home__rooms">
          <h2 className="home__caption">Публичные комнаты</h2>
          <ul className="home__room-list">
            {rooms.map((room) => (
              <li key={room.code}>
                <button
                  className="home__room ui-surface"
                  type="button"
                  onClick={() => {
                    void ensureSession().then((ok) => {
                      if (ok) {
                        navigate(`/room/${room.code}`);
                      }
                    });
                  }}
                >
                  <span className="home__room-code">{room.code}</span>
                  <span className="home__room-meta">
                    <UiModeBadge mode={room.mode === 'advanced' ? 'advanced' : 'casual'} uppercase />
                    <span>{room.activeCount}/{room.memberCount} игроков</span>
                  </span>
                  {(room.ruleTags?.length ?? 0) > 0 && (
                    <span className="home__room-tags">
                      {room.ruleTags!.slice(0, 3).map((tag) => (
                        <UiChip key={tag} size="sm" selected>
                          {tag}
                        </UiChip>
                      ))}
                      {room.ruleTags!.length > 3 && (
                        <UiChip size="sm" muted>
                          +{room.ruleTags!.length - 3}
                        </UiChip>
                      )}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

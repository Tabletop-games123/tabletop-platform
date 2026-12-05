import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import type { RoomSummaryDTO } from '@tabletop/shared';
import { gameTitle, normalizeRoomKey } from '@tabletop/shared';

import { AccountMenu } from '../profile/ProfileUI';
import { FriendsButton } from '../social/FriendsPanel';
import { UiBetaBadge, UiButton, UiChip, UiInput, UiModeBadge } from '../components/ui';

import { createRoom, createSession, getSession } from './api';
import { cachedRooms, peekRooms } from './cache';

export function Home() {
  const navigate = useNavigate();
  const [nickname, setNickname] = useState('');
  const [sessionReady, setSessionReady] = useState(false);
  const [rooms, setRooms] = useState<RoomSummaryDTO[]>(() => peekRooms() ?? []);
  const [roomsLoading, setRoomsLoading] = useState(!peekRooms());
  const [joinCode, setJoinCode] = useState('');
  const [selectedGame, setSelectedGame] = useState<'cluekeys' | 'hat'>('cluekeys');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [maintenance, setMaintenance] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/maintenance').then((r) => r.json()).then((data: { enabled?: boolean; message?: string }) => { if (!cancelled) { setMaintenance(Boolean(data.enabled)); setMaintenanceMessage(data.message ?? ''); } }).catch(() => undefined);
    void getSession().then((session) => {
      if (cancelled) return;
      setSessionReady(Boolean(session));
      if (session) {
        void cachedRooms()
          .then((next) => { if (!cancelled) setRooms(next); })
          .catch(() => undefined)
          .finally(() => { if (!cancelled) setRoomsLoading(false); });
      } else {
        setRoomsLoading(false);
      }
    }).catch(() => { if (!cancelled) setRoomsLoading(false); });
    return () => { cancelled = true; };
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
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (await ensureSession()) {
        const room = await createRoom({ gameId: selectedGame });
        navigate(`/room/${room.code}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать комнату');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    if (busy) return;
    const code = normalizeRoomKey(joinCode);
    if (!/^[A-Za-z0-9_-]{4,32}$/.test(code)) {
      setError('Код комнаты — 4–32 латинских букв, цифр, «-» или «_»');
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
      {maintenance && <div className="home__maintenance ui-surface">{maintenanceMessage || 'Идут технические работы: создание новых комнат временно недоступно.'}</div>}
      <header className="home__header">
        <strong className="home__brand">КОДИК</strong>
        <span className="home__subtitle">Настольные игры для компаний в браузере</span>
        <div className="home__actions">
          <FriendsButton />
          <AccountMenu />
        </div>
      </header>

      <div className="home__games" role="radiogroup" aria-label="Выбор игры">
        <button
          type="button"
          role="radio"
          aria-checked={selectedGame === 'cluekeys'}
          className={`home__game-card ui-surface${selectedGame === 'cluekeys' ? ' is-selected' : ''}`}
          onClick={() => setSelectedGame('cluekeys')}
        >
          <strong>Кодик</strong>
          <span>Ассоциации 5×5</span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={selectedGame === 'hat'}
          className={`home__game-card ui-surface${selectedGame === 'hat' ? ' is-selected' : ''}`}
          onClick={() => setSelectedGame('hat')}
        >
          <UiBetaBadge
            variant="pill"
            placement="edge"
            tooltip="Прототип «Шляпы» в бета-тестировании"
          />
          <strong>Шляпа</strong>
          <span>Объясни слова на время</span>
        </button>
      </div>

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
            {busy ? 'Создаём…' : `Создать комнату (${gameTitle(selectedGame)})`}
          </UiButton>
          {selectedGame === 'hat' && (
            <UiButton fullWidth type="button" onClick={() => navigate('/room/HAT-DEMO')}>
              Попробовать демо «Шляпы»
            </UiButton>
          )}
        </form>
      )}

      {sessionReady && (
        <div className="home__card ui-surface">
          <UiButton variant="primary" fullWidth onClick={() => void handleCreate()} disabled={busy}>
            Создать комнату ({gameTitle(selectedGame)})
          </UiButton>
          {selectedGame === 'hat' && (
            <UiButton fullWidth onClick={() => navigate('/room/HAT-DEMO')}>
              Попробовать демо «Шляпы»
            </UiButton>
          )}
          <div className="home__join ui-action-input">
            <input
              className="home__input ui-action-input__field"
              value={joinCode}
              maxLength={32}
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
                  <span className="home__room-code">
                    {room.code}
                    {room.gameId !== 'cluekeys' && <UiChip size="sm">{gameTitle(room.gameId)}</UiChip>}
                  </span>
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
      {!roomsLoading && sessionReady && rooms.length === 0 && (
        <p className="home__subtitle">Публичных комнат пока нет.</p>
      )}
    </div>
  );
}

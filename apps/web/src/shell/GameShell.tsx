import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { Icon } from '../components/Icon';

export interface RoomMember {
  id: string;
  name: string;
  role: 'captain' | 'operative' | 'spectator';
  team: 'red' | 'blue' | null;
  connected: boolean;
}

interface GameShellProps {
  roomCode: string;
  gameTitle: string;
  members: RoomMember[];
  currentPlayerId: string;
  onExit: () => void;
  onSelectMember?: ((playerId: string) => void) | undefined;
  children: ReactNode;
}

type DrawerName = 'players' | 'rules' | null;

const ROLE_LABELS = {
  captain: 'Капитан',
  operative: 'Полевой',
  spectator: 'Зритель',
} as const;

export function GameShell({
  roomCode,
  gameTitle,
  members,
  currentPlayerId,
  onExit,
  onSelectMember,
  children,
}: GameShellProps) {
  const [drawer, setDrawer] = useState<DrawerName>(null);
  const [muted, setMuted] = useState(false);
  const [focused, setFocused] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawer(null);
        setFocused(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={`game-shell${focused ? ' is-focused' : ''}`}>
      <header className="game-topbar">
        <div className="game-topbar__room">
          <button className="game-brand" type="button" onClick={onExit} aria-label="Вернуться на главную">
            <span className="game-brand__mark">T</span>
            <span>TABLETOP</span>
          </button>
          <span className="game-topbar__divider" />
          <div className="game-room-meta">
            <span>{gameTitle}</span>
            <button type="button" onClick={copyInvite} title="Скопировать ссылку на комнату">
              {copied ? <Icon name="check" size={14} /> : <Icon name="copy" size={14} />}
              {roomCode}
            </button>
          </div>
        </div>

        <div className="game-demo-badge"><span /> Локальная демо-партия</div>

        <nav className="game-topbar__actions" aria-label="Инструменты комнаты">
          <button
            type="button"
            className={muted ? 'is-active' : ''}
            aria-label={muted ? 'Включить звук' : 'Выключить звук'}
            title={muted ? 'Включить звук' : 'Выключить звук'}
            onClick={() => setMuted((value) => !value)}
          >
            <Icon name={muted ? 'soundOff' : 'sound'} />
          </button>
          <button
            type="button"
            className={drawer === 'players' ? 'is-active' : ''}
            aria-label="Игроки"
            title="Игроки"
            onClick={() => setDrawer((value) => value === 'players' ? null : 'players')}
          >
            <Icon name="players" />
            <span className="game-action-count">{members.length}</span>
          </button>
          <button
            type="button"
            className={drawer === 'rules' ? 'is-active' : ''}
            aria-label="Правила"
            title="Правила"
            onClick={() => setDrawer((value) => value === 'rules' ? null : 'rules')}
          >
            <Icon name="rules" />
          </button>
          <button
            type="button"
            className={focused ? 'is-active' : ''}
            aria-label="Фокус-режим"
            title="Фокус-режим"
            onClick={() => { setFocused((value) => !value); setDrawer(null); }}
          >
            <Icon name="focus" />
          </button>
        </nav>
      </header>

      <main className="game-shell__stage">{children}</main>

      {drawer && (
        <>
          <button className="game-drawer-backdrop" type="button" aria-label="Закрыть панель" onClick={() => setDrawer(null)} />
          <aside className="game-drawer" aria-label={drawer === 'players' ? 'Игроки' : 'Правила'}>
            <header>
              <div>
                <span className="game-drawer__eyebrow">{roomCode}</span>
                <h2>{drawer === 'players' ? 'За столом' : 'Как играть'}</h2>
              </div>
              <button type="button" aria-label="Закрыть" onClick={() => setDrawer(null)}>
                <Icon name="close" />
              </button>
            </header>

            {drawer === 'players' ? (
              <>
                <p className="game-drawer__hint">Переключайте роли, чтобы посмотреть партию глазами разных участников.</p>
                <div className="game-member-list">
                  {members.map((member) => (
                    <button
                      className={`game-member${currentPlayerId === member.id ? ' is-current' : ''}`}
                      type="button"
                      key={member.id}
                      onClick={() => onSelectMember?.(member.id)}
                      disabled={!onSelectMember}
                    >
                      <span className={`game-member__avatar game-member__avatar--${member.team ?? 'spectator'}`}>
                        {member.name.slice(0, 1)}
                      </span>
                      <span className="game-member__info">
                        <strong>{member.name}</strong>
                        <span>{ROLE_LABELS[member.role]} {member.team ? `· ${member.team === 'red' ? 'Красные' : 'Синие'}` : ''}</span>
                      </span>
                      <span className={`game-member__status${member.connected ? ' is-online' : ''}`} />
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="game-rules">
                <section><span>01</span><div><h3>Подсказка</h3><p>Капитан называет одно слово и число. Оно объединяет карты его команды.</p></div></section>
                <section><span>02</span><div><h3>Выбор</h3><p>Полевой игрок отмечает карту, а затем подтверждает открытие в нижней панели.</p></div></section>
                <section><span>03</span><div><h3>Победа</h3><p>Найдите всех своих агентов. Убийца завершает партию поражением открывшей команды.</p></div></section>
              </div>
            )}
          </aside>
        </>
      )}
    </div>
  );
}

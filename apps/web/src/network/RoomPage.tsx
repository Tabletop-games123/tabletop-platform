import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';

import type {
  CodenamesView,
  CodenamesViewer,
  GameMode,
  Team,
  TimerConfig,
} from '@tabletop/game-codenames/core';
import { getRemainingTimerMs, isTimerPaused } from '@tabletop/game-codenames/core';
import type {
  LobbyJournalEntryDTO,
  RoomMemberDTO,
} from '@tabletop/shared';

import { ChatWindow } from '../chat/ChatWindow';
import { HostSettings } from '../games/codenames/HostSettings';
import { MemberMenu } from '../games/codenames/MemberMenu';
import { DisputesModal, JournalModal, RulesModal } from '../games/codenames/RoomModals';
import {
  ChatIcon,
  EnterSpectatorsIcon,
  EyeIcon,
  JournalIcon,
  RulesIcon,
  SettingsIcon,
} from '../games/codenames/icons';
import { SoundPopover } from '../games/codenames/SoundPopover';
import {
  formatCoreJournalEntry,
  teamLabelRu,
  type RoomJournalItem,
  type RoomMember,
  type RoomRole,
} from '../games/codenames/lobby';
import {
  loadChatSoundMuted,
  loadMasterVolume,
  loadSoundMuted,
  playChatSendSound,
  playCueSound,
  playUrgentTick,
  saveChatSoundMuted,
  saveMasterVolume,
  saveSoundMuted,
} from '../games/codenames/sound';
import { useRoom } from './useRoom';
import { useSession } from './useSession';
import { Lobby } from './Lobby';

const CodenamesArena = lazy(() => import('@tabletop/game-codenames').then((module) => ({
  default: module.CodenamesArena,
})));

function toRoomMember(member: RoomMemberDTO): RoomMember {
  return {
    id: member.playerId,
    name: member.nickname,
    role: member.role,
    team: member.team,
    connected: member.connected,
    isHost: member.isHost,
    color: member.color,
  };
}

function formatLobbyJournalEntry(entry: LobbyJournalEntryDTO): string {
  const p = entry.params;
  switch (entry.code) {
    case 'MEMBER_JOINED':
      return `Игрок ${String(p.nickname)} вошёл в комнату.`;
    case 'MEMBER_LEFT':
      return `Игрок ${String(p.nickname)} покинул комнату.`;
    case 'MEMBER_RENAMED':
      return `Игрок «${String(p.oldName)}» сменил ник на «${String(p.newName)}».`;
    case 'MEMBER_KICKED':
      return `Хост исключил игрока ${String(p.nickname)} из комнаты.`;
    case 'MEMBER_BANNED':
      return `Хост забанил игрока ${String(p.nickname)}.`;
    case 'MEMBER_UNBANNED':
      return `Хост снял бан.`;
    case 'HOST_TRANSFERRED':
      return `Права хоста переданы игроку ${String(p.nickname)}.`;
    case 'HOST_AUTO_TRANSFERRED':
      return `Права хоста автоматически переданы игроку ${String(p.nickname)}.`;
    case 'ROLES_LOCK_TOGGLED':
      return p.enabled ? 'Хост заблокировал переходы по слотам.' : 'Хост разблокировал переходы по слотам.';
    case 'CHAT_TOGGLED':
      return p.enabled ? 'Хост включил текстовый чат.' : 'Хост отключил текстовый чат.';
    default:
      return entry.code;
  }
}

export function RoomInner({ code }: { code: string }) {
  const room = useRoom(code);
  const { state } = room;

  const [menuMemberId, setMenuMemberId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const [disputesOpen, setDisputesOpen] = useState(false);
  const [spectatorsOpen, setSpectatorsOpen] = useState(false);
  const [disputeSecLeft, setDisputeSecLeft] = useState(0);

  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [mutedIds, setMutedIds] = useState<string[]>([]);
  const [soundMuted, setSoundMuted] = useState<boolean>(loadSoundMuted);
  const [soundVolume, setSoundVolume] = useState<number>(loadMasterVolume);
  const lastNonZeroVolumeRef = useRef<number>(loadMasterVolume() > 0 ? loadMasterVolume() : 0.8);
  const [chatSoundMuted, setChatSoundMuted] = useState<boolean>(loadChatSoundMuted);

  const lastPlayedCueSeq = useRef<number>(0);
  const lastUrgentSec = useRef<number>(-1);
  const lastAutoOpenedDisputeId = useRef<number | null>(null);
  const seenChatCount = useRef(0);
  const spectatorsRef = useRef<HTMLDivElement>(null);

  const you = state?.you ?? null;
  const view: CodenamesView | null = state?.gameView ?? null;
  const members: RoomMember[] = useMemo(
    () => (state?.members ?? []).map(toRoomMember),
    [state?.members],
  );

  const viewer: CodenamesViewer | null = you ? {
    playerId: you.playerId,
    role: you.role,
    team: you.team,
    isHost: you.isHost,
  } : null;

  const menuMember = members.find((member) => member.id === menuMemberId) ?? null;
  const viewerIsHost = you?.isHost ?? false;
  const viewerIsCaptain = you?.role === 'captain';
  const spectators = useMemo(
    () => members.filter((member) => member.role === 'spectator'),
    [members],
  );

  // Звук cue
  useEffect(() => {
    if (!view?.lastCue || view.lastCue.seq === lastPlayedCueSeq.current) {
      return;
    }
    lastPlayedCueSeq.current = view.lastCue.seq;
    playCueSound(view.lastCue.kind, soundMuted);
  }, [view?.lastCue, soundMuted]);

  // Тик последних 10 секунд
  useEffect(() => {
    if (!view || soundMuted || isTimerPaused(view.timer, view.phase)) {
      lastUrgentSec.current = -1;
      return;
    }
    const interval = window.setInterval(() => {
      const remMs = getRemainingTimerMs(view.timer, Date.now());
      const sec = Math.ceil(remMs / 1000);
      if (sec >= 1 && sec <= 10 && sec !== lastUrgentSec.current) {
        lastUrgentSec.current = sec;
        playUrgentTick(soundMuted);
      }
    }, 250);
    return () => window.clearInterval(interval);
  }, [view, soundMuted]);

  // Автооткрытие диалога спора для хоста
  useEffect(() => {
    if (viewerIsHost && view?.activeDispute) {
      if (lastAutoOpenedDisputeId.current !== view.activeDispute.id) {
        lastAutoOpenedDisputeId.current = view.activeDispute.id;
        setDisputesOpen(true);
      }
    } else if (!view?.activeDispute && disputesOpen) {
      setDisputesOpen(false);
    }
  }, [viewerIsHost, view?.activeDispute, disputesOpen]);

  // Таймер спора
  useEffect(() => {
    if (!view || view.disputeExpiresAt === null) {
      setDisputeSecLeft(0);
      return;
    }
    const update = () => {
      setDisputeSecLeft(Math.max(0, Math.ceil(((view.disputeExpiresAt ?? 0) - Date.now()) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [view?.disputeExpiresAt]);

  useEffect(() => {
    if (state && !state.room.chatEnabled && chatOpen) {
      setChatOpen(false);
    }
    if (chatOpen) {
      setUnreadChatCount(0);
    }
  }, [state?.room.chatEnabled, chatOpen]);

  // Непрочитанные: считаем только новые сообщения при закрытом чате; бейдж всегда в акцентном цвете.
  useEffect(() => {
    const total = room.chat.length;
    if (total <= seenChatCount.current) {
      seenChatCount.current = total;
      return;
    }
    const fresh = room.chat.slice(seenChatCount.current);
    seenChatCount.current = total;
    if (chatOpen || !you) {
      return;
    }
    const incoming = fresh.filter((message) => (
      message.playerId !== you.playerId && !mutedIds.includes(message.playerId)
    ));
    if (incoming.length > 0) {
      setUnreadChatCount((count) => count + incoming.length);
    }
  }, [room.chat, chatOpen, you, mutedIds]);

  useEffect(() => {
    if (!spectatorsOpen) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (spectatorsRef.current && !spectatorsRef.current.contains(event.target as Node)) {
        setSpectatorsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSpectatorsOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [spectatorsOpen]);

  const combinedJournal = useMemo<RoomJournalItem[]>(() => {
    const coreItems: RoomJournalItem[] = (view?.journal ?? []).map((entry) => ({
      id: `core-${entry.id}`,
      ts: entry.ts,
      text: formatCoreJournalEntry(entry),
    }));
    const lobbyItems: RoomJournalItem[] = (state?.lobbyJournal ?? []).map((entry) => ({
      id: `lobby-${entry.id}`,
      ts: entry.ts,
      text: formatLobbyJournalEntry(entry),
    }));
    return [...coreItems, ...lobbyItems].sort((a, b) => b.ts - a.ts);
  }, [view?.journal, state?.lobbyJournal]);

  // Чат: Enter открывает (если закрыт), Esc закрывает.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target) && (
        target!.tagName === 'INPUT' || target!.tagName === 'TEXTAREA' || target!.isContentEditable
      );
      const modalOpen = settingsOpen || menuMemberId !== null || rulesOpen || journalOpen || disputesOpen || spectatorsOpen;
      const chatEnabled = state?.room.chatEnabled ?? false;
      if (event.key === 'Enter' && !chatOpen && chatEnabled && !typing && !modalOpen) {
        event.preventDefault();
        setChatOpen(true);
      } else if (event.key === 'Escape' && chatOpen && !modalOpen) {
        setChatOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chatOpen, state?.room.chatEnabled, settingsOpen, menuMemberId, rulesOpen, journalOpen, disputesOpen, spectatorsOpen]);

  const visibleMessages = room.chat.filter((message) => !mutedIds.includes(message.playerId));
  const chatMessages = visibleMessages.map((message) => ({
    id: message.createdAt,
    authorId: message.playerId,
    text: message.text,
    ts: message.createdAt,
    team: message.team,
  }));

  if (room.removed) {
    return (
      <div className="home">
        <header className="home__header">
          <strong className="home__brand">CODENAMES</strong>
        </header>
        <div className="home__card">
          <p className="home__subtitle">
            {room.removed === 'banned'
              ? 'Вы забанены в этой комнате. Доступ закрыт.'
              : 'Вас исключили из комнаты. Можно вернуться по той же ссылке.'}
          </p>
          <button
            className="home__button home__button--primary"
            type="button"
            onClick={() => window.location.assign('/')}
          >
            На главную
          </button>
        </div>
      </div>
    );
  }

  if (!state || !you || !viewer) {
    return (
      <div className="demo-room">
        <div className="game-loading">
          {room.errorCode
            ? `Не удалось войти: ${room.errorCode}`
            : room.connected
              ? 'Загружаем комнату…'
              : 'Подключение…'}
        </div>
      </div>
    );
  }

  const settings = {
    mode: state.room.mode,
    timerConfig: state.room.timerConfig,
    rolesLocked: state.room.rolesLocked,
    chatEnabled: state.room.chatEnabled,
  };

  const handleRole = (memberId: string, role: RoomRole) => {
    room.sendSeat({ action: 'set_role', targetPlayerId: memberId, role });
    setMenuMemberId(null);
  };

  const handleFreeCaptain = (team: Team) => {
    room.sendSeat({ action: 'free_captain', team });
    setMenuMemberId(null);
  };

  const handleTeam = (memberId: string, team: Team) => {
    room.sendSeat({ action: 'set_team', targetPlayerId: memberId, team });
    setMenuMemberId(null);
  };

  const handleRename = (memberId: string, name: string) => {
    room.sendMemberUpdate({ action: 'rename', targetPlayerId: memberId, name });
    setMenuMemberId(null);
  };

  const handleKick = (memberId: string) => {
    room.sendHostAction({ action: 'kick', targetPlayerId: memberId });
    setMenuMemberId(null);
  };

  const handleBan = (memberId: string) => {
    room.sendHostAction({ action: 'ban', targetPlayerId: memberId });
    setMenuMemberId(null);
  };

  const handleTransferHost = (memberId: string) => {
    room.sendHostAction({ action: 'transfer_host', targetPlayerId: memberId });
    setMenuMemberId(null);
    setSettingsOpen(false);
  };

  const handleColorChange = (playerId: string, color: string) => {
    room.sendMemberUpdate({ action: 'set_color', targetPlayerId: playerId, color });
  };

  const handleChangeMode = (mode: GameMode) => {
    room.sendSettings({ mode });
    setSettingsOpen(false);
  };

  const handleApplyTimerConfig = (timerConfig: TimerConfig) => {
    room.sendSettings({ timerConfig });
    setSettingsOpen(false);
  };

  const handleSendMessage = (rawText: string) => {
    room.sendChat(rawText);
    playChatSendSound(soundMuted || chatSoundMuted);
  };

  if (!view) {
    return (
      <Lobby
        code={code}
        members={members}
        youId={you.playerId}
        viewerIsHost={viewerIsHost}
        viewerIsCaptain={viewerIsCaptain}
        settings={settings}
        onSeatRole={handleRole}
        onSeatTeam={handleTeam}
        onFreeCaptain={handleFreeCaptain}
        onRename={handleRename}
        onKick={handleKick}
        onBan={handleBan}
        onStart={() => room.sendHostAction({ action: 'new_game' })}
        onSettings={(patch) => room.sendSettings(patch)}
        onChangeMode={handleChangeMode}
        onApplyTimerConfig={handleApplyTimerConfig}
        onReshuffleWords={() => room.sendHostAction({ action: 'reshuffle_words' })}
        onTransferHost={handleTransferHost}
      />
    );
  }

  return (
    <div className="demo-room">
      <header className="demo-topbar">
        <div className="demo-topbar__left">
          <strong className="demo-topbar__brand">CODENAMES</strong>
          <button
            className={`demo-topbar__admin${rulesOpen ? ' is-active' : ''}`}
            type="button"
            onClick={() => setRulesOpen(true)}
            aria-label="Правила игры"
          >
            <RulesIcon />
            <span>Правила</span>
          </button>
          <button
            className={`demo-topbar__admin${journalOpen ? ' is-active' : ''}`}
            type="button"
            onClick={() => setJournalOpen(true)}
            aria-label="Журнал партии"
          >
            <JournalIcon />
            <span>Журнал ({combinedJournal.length})</span>
          </button>
        </div>

        <div className="demo-topbar__center">
          <span
            className={`demo-topbar__mode demo-topbar__mode--${view.mode}`}
            title={view.mode === 'advanced' ? 'Режим Advanced' : 'Режим Casual'}
          >
            {view.mode === 'advanced' ? 'ADVANCED' : 'CASUAL'}
          </span>
          <span className="demo-topbar__code">· {code.toUpperCase()}</span>
          <span
            className={`net-conn${room.connected ? ' is-online' : ' is-offline'}`}
            title={room.connected ? 'Соединение активно' : 'Переподключение…'}
            aria-label={room.connected ? 'Онлайн' : 'Оффлайн'}
          />
        </div>

        <div className="demo-topbar__right">
          {viewerIsHost && view.activeDispute && (
            <button
              className="demo-topbar__dispute-btn"
              type="button"
              onClick={() => setDisputesOpen(true)}
            >
              Спор · {disputeSecLeft}с
            </button>
          )}
          <div className="demo-spectators-wrap" ref={spectatorsRef}>
            <button
              className={`demo-topbar__admin${spectatorsOpen ? ' is-active' : ''}`}
              type="button"
              aria-expanded={spectatorsOpen}
              aria-controls="spectators"
              aria-label={`Зрители: ${spectators.length}`}
              title="Зрители"
              onClick={() => setSpectatorsOpen((current) => !current)}
            >
              <EyeIcon />
              <span>{spectators.length}</span>
            </button>
            {spectatorsOpen && (
              <div className="demo-spectators-popover" role="dialog" aria-label="Список зрителей">
                <header className="demo-spectators-popover__header">
                  <div className="demo-popover-title-wrap">
                    <strong>Зрители</strong>
                    <span className="demo-popover-meta">{spectators.length}</span>
                  </div>
                  <button
                    className="demo-popover-icon-btn"
                    type="button"
                    disabled={you.role === 'spectator'}
                    aria-label="Перейти в зрители"
                    title={you.role === 'spectator' ? 'Вы уже в зрителях' : 'Перейти в зрители (покинуть команду)'}
                    onClick={() => {
                      room.sendSeat({ action: 'set_role', targetPlayerId: you.playerId, role: 'spectator' });
                    }}
                  >
                    <EnterSpectatorsIcon />
                  </button>
                </header>
                {spectators.length === 0 ? (
                  <p className="demo-spectators-popover__empty">Зрителей сейчас нет</p>
                ) : (
                  <ul className="demo-spectators-popover__list">
                    {spectators.map((spec) => (
                      <li key={spec.id}>
                        <button
                          type="button"
                          className="demo-spectators-popover__item"
                          onClick={() => {
                            setMenuMemberId(spec.id);
                            setSpectatorsOpen(false);
                          }}
                        >
                          <span className={`demo-spectator-dot${spec.connected ? ' is-online' : ''}`} />
                          <span>{spec.name}</span>
                          {spec.isHost && <b>Хост</b>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
          {viewerIsHost && (
            <button
              className={`demo-topbar__icon-button${settingsOpen ? ' is-active' : ''}`}
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Настройки комнаты"
              title="Настройки комнаты"
            >
              <SettingsIcon />
            </button>
          )}
          <SoundPopover
            muted={soundMuted}
            volume={soundVolume}
            onToggleMute={() => {
              if (soundMuted || soundVolume <= 0) {
                const restored = lastNonZeroVolumeRef.current > 0 ? lastNonZeroVolumeRef.current : 0.8;
                setSoundMuted(false);
                saveSoundMuted(false);
                setSoundVolume(restored);
                saveMasterVolume(restored);
                return;
              }
              lastNonZeroVolumeRef.current = soundVolume;
              setSoundMuted(true);
              saveSoundMuted(true);
            }}
            onVolumeChange={(nextPct) => {
              const nextVol = Math.max(0, Math.min(1, nextPct / 100));
              setSoundVolume(nextVol);
              saveMasterVolume(nextVol);
              if (nextVol > 0) {
                lastNonZeroVolumeRef.current = nextVol;
                if (soundMuted) {
                  setSoundMuted(false);
                  saveSoundMuted(false);
                }
              } else if (!soundMuted) {
                setSoundMuted(true);
                saveSoundMuted(true);
              }
            }}
          />
          <button
            className={`demo-topbar__icon-button${chatOpen && settings.chatEnabled ? ' is-active' : ''}`}
            type="button"
            disabled={!settings.chatEnabled}
            aria-expanded={chatOpen && settings.chatEnabled}
            aria-controls="room-chat"
            aria-label={chatOpen ? 'Скрыть чат (Esc)' : 'Открыть чат (Enter)'}
            onClick={() => setChatOpen((current) => !current)}
          >
            <ChatIcon />
            {settings.chatEnabled && !chatOpen && unreadChatCount > 0 && (
              <span className="demo-topbar__badge">
                {unreadChatCount > 9 ? '9+' : unreadChatCount}
              </span>
            )}
          </button>
        </div>
      </header>

      <div className="tabletop-game">
        <div className="demo-game-area">
          <Suspense fallback={<div className="game-loading">Загружаем игровой стол…</div>}>
            <CodenamesArena
              key={state.matchId ?? 'lobby'}
              gameId={state.matchId ?? 'lobby'}
              view={view}
              viewer={viewer}
              players={members}
              onPlayerClick={setMenuMemberId}
              onPlayerColorChange={handleColorChange}
              onOpenDisputes={() => setDisputesOpen(true)}
              errorCode={room.errorCode}
              serverTimeOffset={room.serverTimeOffset}
              rolesLocked={settings.rolesLocked}
              onJoinSlot={(team, role) => {
                room.sendSeat({ action: 'set_team', targetPlayerId: you.playerId, team });
                room.sendSeat({ action: 'set_role', targetPlayerId: you.playerId, role });
              }}
              onAction={room.sendGameAction}
              onRestart={() => room.sendHostAction({ action: 'new_game' })}
            />
          </Suspense>
        </div>
      </div>

      {settings.chatEnabled && chatOpen && (
        <ChatWindow
          messages={chatMessages}
          members={members}
          mutedIds={mutedIds}
          currentPlayerId={you.playerId}
          soundMuted={chatSoundMuted}
          onToggleSound={() => {
            setChatSoundMuted((current) => {
              const next = !current;
              saveChatSoundMuted(next);
              return next;
            });
          }}
          onSend={handleSendMessage}
          onMute={(memberId) => setMutedIds((current) => current.includes(memberId) ? current : [...current, memberId])}
          onUnmute={(memberId) => setMutedIds((current) => current.filter((id) => id !== memberId))}
          onClose={() => setChatOpen(false)}
        />
      )}

      {settingsOpen && (
        <HostSettings
          settings={settings}
          noRandomGuess={view.noRandomGuess}
          viewerIsHost={viewerIsHost}
          viewerIsCaptain={viewerIsCaptain}
          members={members}
          bannedMembers={[]}
          currentPlayerId={you.playerId}
          onChangeSettings={(patch) => room.sendSettings(patch)}
          onChangeMode={handleChangeMode}
          onToggleNoRandomGuess={() => room.sendGameAction({ type: 'toggle_no_random_guess' })}
          onApplyTimerConfig={handleApplyTimerConfig}
          onReshuffleWords={() => {
            room.sendHostAction({ action: 'reshuffle_words' });
            setSettingsOpen(false);
          }}
          onNewGame={() => {
            room.sendHostAction({ action: 'new_game' });
            setSettingsOpen(false);
          }}
          onTransferHost={handleTransferHost}
          onUnban={() => undefined}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {menuMember && (
        <MemberMenu
          member={menuMember}
          members={members}
          isSelf={menuMember.id === you.playerId}
          viewerIsHost={viewerIsHost}
          rolesLocked={settings.rolesLocked}
          onClose={() => setMenuMemberId(null)}
          onRole={(role) => handleRole(menuMember.id, role)}
          onFreeCaptain={handleFreeCaptain}
          onTeam={(team) => handleTeam(menuMember.id, team)}
          onRename={(name) => handleRename(menuMember.id, name)}
          onWatch={() => undefined}
          onKick={() => handleKick(menuMember.id)}
          onBan={() => handleBan(menuMember.id)}
        />
      )}

      {rulesOpen && <RulesModal onClose={() => setRulesOpen(false)} />}
      {journalOpen && <JournalModal entries={combinedJournal} onClose={() => setJournalOpen(false)} />}
      {disputesOpen && viewerIsHost && (
        <DisputesModal
          activeDispute={view.activeDispute}
          disputes={view.disputes}
          onResolve={(disputeId, uphold) => room.sendGameAction({ type: 'resolve_dispute', disputeId, uphold })}
          onClose={() => setDisputesOpen(false)}
        />
      )}
    </div>
  );
}

export function RoomPage({ code }: { code: string }) {
  const session = useSession();
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);

  if (!session.ready) {
    return (
      <div className="home">
        <p className="home__subtitle">Загрузка…</p>
      </div>
    );
  }

  if (!session.session) {
    return (
      <div className="home">
        <header className="home__header">
          <strong className="home__brand">CODENAMES</strong>
          <span className="home__subtitle">Введите ник, чтобы войти в комнату</span>
        </header>
        <form
          className="home__card"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            void session.create(nickname).finally(() => setBusy(false));
          }}
        >
          <label className="home__label">Ваш никнейм</label>
          <input
            className="home__input"
            value={nickname}
            maxLength={20}
            placeholder="Например, Аня"
            autoFocus
            onChange={(event) => setNickname(event.target.value)}
          />
          <button className="home__button home__button--primary" type="submit" disabled={busy}>
            {busy ? 'Входим…' : 'Войти в комнату'}
          </button>
        </form>
        {session.error && <p className="home__error">{session.error}</p>}
      </div>
    );
  }

  return <RoomInner code={code} />;
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

import type { LobbyJournalEntryDTO, PublicProfile, RoomMemberDTO } from '@tabletop/shared';
import { parseRollArgs } from '@tabletop/shared';

import { readClearedSeq } from '../chat/clear';
import { ChatWindow } from '../chat/ChatWindow';
import type { ChatWindowProps } from '../chat/ChatWindow';
import { isMessageMentioningMe } from '../chat/mentions';
import type { ChatEphemeralMessage, ChatSlashCommand, ChatTeam } from '../chat/types';
import { RoomNoticeBanner } from './RoomNoticeBanner';
import { UiCheckIcon, UiLinkIcon } from '../components/UiIcons';
import { UiPopover } from '../components/UiPopover';
import {
  Tooltip,
  UiButton,
  UiChip,
  UiIconButton,
  UiModeBadge,
  UiStatusDot,
  UiToast,
} from '../components/ui';
import { AccountMenu, ProfileModal } from '../profile/ProfileUI';
import { FriendsButton } from '../social/FriendsPanel';
import { ChatIcon, EnterSpectatorsIcon, EyeIcon, RoomInfoIcon, RulesIcon, SettingsIcon } from '../games/codenames/icons';
import { SoundPopover } from '../games/codenames/SoundPopover';
import {
  loadChatSoundMuted,
  loadMasterVolume,
  loadSoundMuted,
  playChatSendSound,
  saveChatSoundMuted,
  saveMasterVolume,
  saveSoundMuted,
} from '../games/codenames/sound';
import type { RoomJournalItem, RoomMember } from '../games/codenames/lobby';
import { RoomMemberMenu } from '../room/RoomMemberMenu';
import { RoomInfoPopover, RoomSettingsModal, useCopyRoomLink } from '../room/RoomSettingsModal';
import { cachedPublicProfile } from './cache';
import type { RoomState } from './useRoom';

export function toRoomMember(member: RoomMemberDTO): RoomMember {
  return {
    id: member.playerId,
    name: member.nickname,
    role: member.role,
    team: member.team,
    connected: member.connected,
    isHost: member.isHost,
    color: member.color,
    isAuthenticated: member.isAuthenticated ?? false,
    supporter: Boolean(
      member.profile
      && member.profile.cosmetics.badgeIds.includes('supporter')
      && (member.profile.cosmetics.visibleBadgeIds ?? member.profile.cosmetics.badgeIds).includes('supporter'),
    ),
    profile: member.profile ?? null,
    avatarUrl: member.avatarUrl ?? null,
  };
}

function formatLobbyJournalEntry(entry: LobbyJournalEntryDTO): string {
  const p = entry.params;
  switch (entry.code) {
    case 'MEMBER_JOINED':
      return 'Игрок ' + String(p.nickname) + ' вошёл в комнату.';
    case 'MEMBER_LEFT':
      return 'Игрок ' + String(p.nickname) + ' покинул комнату.';
    case 'MEMBER_RENAMED':
      return 'Игрок «' + String(p.oldName) + '» сменил ник на «' + String(p.newName) + '».';
    case 'MEMBER_KICKED':
      return 'Хост исключил игрока ' + String(p.nickname) + ' из комнаты.';
    case 'MEMBER_BANNED':
      return 'Хост забанил игрока ' + String(p.nickname) + '.';
    case 'MEMBER_UNBANNED':
      return 'Хост снял бан.';
    case 'HOST_TRANSFERRED':
      return 'Права хоста переданы игроку ' + String(p.nickname) + '.';
    case 'HOST_AUTO_TRANSFERRED':
      return 'Права хоста автоматически переданы игроку ' + String(p.nickname) + '.';
    case 'ROLES_LOCK_TOGGLED':
      return p.enabled ? 'Хост заблокировал переходы по слотам.' : 'Хост разблокировал переходы по слотам.';
    case 'CHAT_TOGGLED':
      return p.enabled ? 'Хост включил текстовый чат.' : 'Хост отключил текстовый чат.';
    case 'CHAT_CLEARED_BY_HOST':
      return 'Хост ' + String(p.nickname) + ' очистил чат.';
    default:
      return entry.code;
  }
}

function IdleWarningBanner({
  expiresAt,
  extendable,
  serverTimeOffset,
  onExtend,
}: {
  expiresAt: number;
  extendable: boolean;
  serverTimeOffset: number;
  onExtend: () => void;
}) {
  const [remaining, setRemaining] = useState(() => Math.max(0, expiresAt - (Date.now() + serverTimeOffset)));
  useEffect(() => {
    const tick = () => setRemaining(Math.max(0, expiresAt - (Date.now() + serverTimeOffset)));
    tick();
    const timer = window.setInterval(tick, 1_000);
    return () => window.clearInterval(timer);
  }, [expiresAt, serverTimeOffset]);
  const seconds = Math.ceil(remaining / 1000);
  const label = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  return (
    <div className="room-idle-banner" role="status" aria-live="polite">
      <span>Комната закроется через <strong>{label}</strong></span>
      <UiButton size="sm" variant="secondary" disabled={!extendable} onClick={onExtend}>
        {extendable ? 'Продлить' : 'Лимит продлений'}
      </UiButton>
    </div>
  );
}

export interface RoomShellSoundState {
  soundMuted: boolean;
  soundVolume: number;
  chatSoundMuted: boolean;
}

export interface RoomShellProps {
  room: RoomState;
  code: string;
  brand: ReactNode;
  centerBadge: ReactNode;
  headerLeftExtra?: ReactNode;
  spectators: readonly RoomMember[];
  isViewerSpectator: boolean;
  onBecomeSpectator: () => void;
  /** Маппинг участника в цвет команды чата ('red' | 'blue' | 'spectator'). */
  resolveChatTeam: (member: RoomMember) => ChatTeam;
  /** Дополнительные слэш-команды игры (например, /claim для Кодика). */
  extraSlashCommands?: readonly ChatSlashCommand[];
  /** Опциональные пропсы /claim и превью чата (использует только Кодик). */
  chatExtensions?: Partial<ChatWindowProps>;
  /** Журнал партии от ядра игры (объединяется с lobbyJournal внутри RoomShell). */
  gameJournalEntries?: readonly RoomJournalItem[];
  /** Вкладка «Игра» в модалке настроек хоста. */
  renderHostGameSettings: (ctx: { close: () => void }) => ReactNode;
  /** Секция параметров игры в RoomInfoPopover для не-хостов. */
  renderRoomInfoGameSection: () => ReactNode;
  /** Модалка правил конкретной игры. */
  renderRulesModal: (ctx: { close: () => void }) => ReactNode;
  /** Контролируемый мьют (для лобби Кодика, чтобы мьют сохранялся между лобби и столом). */
  mutedIds?: readonly string[];
  mutedNames?: Record<string, string>;
  onMuteMember?: (memberId: string, name: string) => void;
  onUnmuteMember?: (memberId: string) => void;
  /** Игровые пункты меню участника (смена команды/роли), вставляемые в общий RoomMemberMenu. */
  renderMemberGameMenu: (ctx: {
    member: RoomMember;
    isSelf: boolean;
    close: () => void;
  }) => ReactNode;
  /** Игровая область (стол). Получает общие состояния и колбэк открытия меню участника. */
  children: (ctx: {
    members: RoomMember[];
    sound: RoomShellSoundState;
    mutedIds: readonly string[];
    chatOpen: boolean;
    openMemberMenu: (playerId: string, anchor: HTMLElement | null, point?: { x: number; y: number }) => void;
  }) => ReactNode;
}

/** Единая внеигровая оболочка комнаты: соединение, хедер, чат, звук, профили, права хоста. */
export function RoomShell({
  room,
  code,
  brand,
  centerBadge,
  headerLeftExtra,
  spectators,
  isViewerSpectator,
  onBecomeSpectator,
  resolveChatTeam,
  extraSlashCommands,
  chatExtensions,
  gameJournalEntries,
  renderHostGameSettings,
  renderRoomInfoGameSection,
  renderRulesModal,
  renderMemberGameMenu,
  mutedIds: controlledMutedIds,
  mutedNames: controlledMutedNames,
  onMuteMember,
  onUnmuteMember,
  children,
}: RoomShellProps) {
  const navigate = useNavigate();
  const { state } = room;

  const [menuMemberId, setMenuMemberId] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const [profileModal, setProfileModal] = useState<PublicProfile | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [spectatorsOpen, setSpectatorsOpen] = useState(false);

  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [unreadMention, setUnreadMention] = useState(false);
  const [ephemeralMessages, setEphemeralMessages] = useState<ChatEphemeralMessage[]>([]);
  const clearKey = 'tt-chat:room:' + code;
  const [localClearedSeq, setLocalClearedSeq] = useState(() => readClearedSeq(clearKey));
  const [internalMutedIds, setInternalMutedIds] = useState<string[]>([]);
  const [internalMutedNames, setInternalMutedNames] = useState<Record<string, string>>({});
  const muteControlled = controlledMutedIds !== undefined;
  const mutedIds: readonly string[] = muteControlled ? controlledMutedIds : internalMutedIds;
  const mutedNames: Record<string, string> = muteControlled ? (controlledMutedNames ?? {}) : internalMutedNames;

  const handleMuteMember = (memberId: string, name: string) => {
    if (muteControlled) {
      onMuteMember?.(memberId, name);
      return;
    }
    setInternalMutedNames((prev) => ({ ...prev, [memberId]: name }));
    setInternalMutedIds((current) => current.includes(memberId) ? current : [...current, memberId]);
  };

  const handleUnmuteMember = (memberId: string) => {
    if (muteControlled) {
      onUnmuteMember?.(memberId);
      return;
    }
    setInternalMutedIds((current) => current.filter((id) => id !== memberId));
  };

  const [systemNotice, setSystemNotice] = useState<{ id: string; text: string; tone: 'info' | 'warning' } | null>(null);
  const [soundMuted, setSoundMuted] = useState<boolean>(loadSoundMuted);
  const [soundVolume, setSoundVolume] = useState<number>(loadMasterVolume);
  const lastNonZeroVolumeRef = useRef<number>(loadMasterVolume() > 0 ? loadMasterVolume() : 0.8);
  const [chatSoundMuted, setChatSoundMuted] = useState<boolean>(loadChatSoundMuted);

  const pushEphemeral = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setEphemeralMessages((current) => {
      if (current.some((entry) => entry.text === text && entry.tone === tone)) {
        return current;
      }
      return [
        ...current.slice(-4),
        { id: 'srv-eph-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), ts: Date.now(), text, tone },
      ];
    });
  }, []);

  const chatSendingRef = useRef(false);
  const seenChatCount = useRef(0);
  const spectatorsTriggerRef = useRef<HTMLButtonElement>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const spectatorsRef = useRef<HTMLDivElement>(null);
  const { copied: linkCopied, handleCopyLink } = useCopyRoomLink();

  useEffect(() => {
    if (!room.notice) return;
    setSystemNotice(room.notice);
  }, [room.notice]);

  useEffect(() => {
    setLocalClearedSeq(readClearedSeq(clearKey));
    setUnreadChatCount(0);
    setUnreadMention(false);
  }, [clearKey]);

  const you = state?.you ?? null;
  const members: RoomMember[] = useMemo(
    () => (state?.members ?? []).map(toRoomMember),
    [state?.members],
  );
  const youMember = you ? (members.find((member) => member.id === you.playerId) ?? null) : null;
  const currentTeam = youMember ? resolveChatTeam(youMember) : 'spectator';

  const openMemberMenu = useCallback((id: string, anchor: HTMLElement | null, point?: { x: number; y: number }) => {
    setMenuMemberId(id);
    setMenuAnchor(anchor);
    setMenuPoint(point ?? null);
  }, []);

  const viewerIsHost = you?.isHost ?? false;
  const menuMember = members.find((member) => member.id === menuMemberId) ?? null;

  // Слэш-команды: общие + игровые.
  const fullClearCommand = useMemo<ChatSlashCommand>(() => ({
    name: 'fullclear',
    aliases: ['fc'],
    usage: '/fullclear',
    description: 'Очистить чат для всех',
    priority: 20,
    argMode: 'none',
    isAvailable: () => viewerIsHost,
    onExecute: () => room.sendFullClear(),
  }), [room.sendFullClear, viewerIsHost]);

  const rollCommand = useMemo<ChatSlashCommand>(() => ({
    name: 'roll',
    aliases: ['r'],
    usage: '/roll [формат]',
    description: 'Бросить 1–3 кубика: d20, 2d6 и т.п. (d4, d6, d8, d10, d12, d20)',
    priority: 45,
    argMode: 'args',
    argPresets: ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', '2d6', '3d20'],
    isAvailable: () => true,
    onExecute: ({ argsText }) => {
      const parsed = parseRollArgs(argsText ?? '');
      if (!parsed.ok) {
        pushEphemeral(parsed.error, 'error');
        return;
      }
      void room.sendRoll(parsed.sides, parsed.count).then((res) => {
        if (!res.ok && res.message) {
          pushEphemeral(res.message, 'error');
        }
      });
    },
  }), [pushEphemeral, room]);

  const flipCommand = useMemo<ChatSlashCommand>(() => ({
    name: 'flip',
    aliases: ['f', 'coin'],
    usage: '/flip',
    description: 'Подбросить монетку («Орёл» / «Решка»)',
    priority: 44,
    argMode: 'none',
    isAvailable: () => true,
    onExecute: () => {
      void room.sendFlip().then((res) => {
        if (!res.ok && res.message) {
          pushEphemeral(res.message, 'error');
        }
      });
    },
  }), [pushEphemeral, room]);

  const slashCommands = useMemo(
    () => [...(extraSlashCommands ?? []), rollCommand, flipCommand, fullClearCommand],
    [extraSlashCommands, rollCommand, flipCommand, fullClearCommand],
  );

  const handleLocalClear = useCallback((seq: number) => {
    setLocalClearedSeq(seq);
    setUnreadChatCount(0);
  }, []);

  const handleSendMessage = (rawText: string) => {
    if (chatSendingRef.current) return;
    chatSendingRef.current = true;
    void room.sendChat(rawText)
      .then((res) => {
        if (!res.ok && res.message) {
          pushEphemeral(res.message, 'error');
        }
      })
      .finally(() => { chatSendingRef.current = false; });
    playChatSendSound(soundMuted || chatSoundMuted);
  };

  useEffect(() => {
    if (state && !state.room.chatEnabled && chatOpen) {
      setChatOpen(false);
    }
    if (chatOpen) {
      setUnreadChatCount(0);
      setUnreadMention(false);
    }
  }, [state?.room.chatEnabled, chatOpen]);

  // Непрочитанные и звук упоминаний: считаем только новые сообщения.
  useEffect(() => {
    const total = room.chat.length;
    if (total <= seenChatCount.current) {
      seenChatCount.current = total;
      return;
    }
    const fresh = room.chat.slice(seenChatCount.current);
    seenChatCount.current = total;
    if (!you) {
      return;
    }
    const cutoff = Math.max(localClearedSeq, room.clearedBeforeSeq ?? 0);
    const incoming = fresh.filter((message) => (
      message.seq > cutoff
      && message.senderId !== you.playerId
      && (!message.senderId || !mutedIds.includes(message.senderId))
    ));
    if (incoming.length === 0) {
      return;
    }
    const hasMention = incoming.some((message) => (
      message.kind === 'text' && isMessageMentioningMe(message.mentions, you.playerId, currentTeam)
    ));
    if (!chatOpen) {
      setUnreadChatCount((count) => count + incoming.length);
      if (hasMention) {
        setUnreadMention(true);
      }
    }
  }, [room.chat, room.clearedBeforeSeq, chatOpen, localClearedSeq, you, mutedIds, currentTeam]);

  useEffect(() => {
    if (room.clearedBeforeSeq !== null && room.clearedBeforeSeq > localClearedSeq) {
      setLocalClearedSeq(room.clearedBeforeSeq);
      setUnreadChatCount(0);
    }
  }, [localClearedSeq, room.clearedBeforeSeq]);

  const combinedJournal = useMemo<RoomJournalItem[]>(() => {
    const coreItems: RoomJournalItem[] = [...(gameJournalEntries ?? [])];
    const lobbyItems: RoomJournalItem[] = (state?.lobbyJournal ?? []).map((entry) => ({
      id: 'lobby-' + entry.id,
      ts: entry.ts,
      text: formatLobbyJournalEntry(entry),
    }));
    return [...coreItems, ...lobbyItems].sort((a, b) => b.ts - a.ts);
  }, [gameJournalEntries, state?.lobbyJournal]);

  // Чат: Enter открывает (если закрыт), Esc закрывает.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target) && (
        target!.tagName === 'INPUT' || target!.tagName === 'TEXTAREA' || target!.isContentEditable
      );
      const modalOpen = settingsOpen || menuMemberId !== null || rulesOpen || spectatorsOpen;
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
  }, [chatOpen, settingsOpen, menuMemberId, rulesOpen, spectatorsOpen, state?.room.chatEnabled]);

  const terminalError = Boolean(room.errorCode && [
    'ERR_ROOM_NOT_FOUND',
    'ERR_ROOM_VERSION',
    'ERR_ROOM_CLOSED',
    'ERR_BANNED',
    'ERR_KICKED',
    'ERR_USER_BANNED',
  ].includes(room.errorCode));

  const sessionTakenOver = room.errorCode === 'ERR_SESSION_TAKEN_OVER';
  const serverUpdating = room.errorCode === 'ERR_DRAINING' || room.errorCode === 'ERR_MAINTENANCE';

  useEffect(() => {
    if (!terminalError) return;
    const timer = window.setTimeout(() => navigate('/'), 6_000);
    return () => window.clearTimeout(timer);
  }, [navigate, terminalError]);

  useEffect(() => {
    const nextKey = room.migrateTo?.nextRoomKey;
    if (!nextKey) return;
    const timer = window.setTimeout(() => navigate('/room/' + nextKey), 2_500);
    return () => window.clearTimeout(timer);
  }, [navigate, room.migrateTo?.nextRoomKey]);

  if (room.removed) {
    return (
      <div className="home ui-canvas">
        <header className="home__header">
          <strong className="home__brand">КОДИК</strong>
        </header>
        <div className="home__card ui-surface">
          <p className="home__subtitle">
            {room.removed === 'banned'
              ? 'Вы забанены в этой комнате. Доступ закрыт.'
              : 'Вас исключили из комнаты. Можно вернуться по той же ссылке.'}
          </p>
          <UiButton
            variant="primary"
            fullWidth
            onClick={() => navigate('/')}
          >
            В лобби
          </UiButton>
        </div>
      </div>
    );
  }

  if (sessionTakenOver) {
    return (
      <div className="home ui-canvas">
        <header className="home__header">
          <strong className="home__brand">КОДИК</strong>
        </header>
        <div className="home__card ui-surface">
          <p className="home__subtitle">
            Эта комната открыта в другой вкладке или на другом устройстве.
          </p>
          <UiButton variant="primary" fullWidth onClick={room.reconnect}>
            Вернуться в эту вкладку
          </UiButton>
          <UiButton variant="ghost" fullWidth onClick={() => navigate('/')}>
            На главную
          </UiButton>
        </div>
      </div>
    );
  }

  if (!state || !you) {
    const connectionLost = room.connectionError && !terminalError;
    return (
      <div className="demo-room ui-canvas">
        <div className="room-connection-state ui-surface">
          <strong>
            {terminalError
              ? 'Комната недоступна'
              : serverUpdating
                ? 'Сервер обновляется'
                : connectionLost
                  ? 'Нет связи с сервером'
                  : 'Подключение…'}
          </strong>
          <span>
            {terminalError
              ? room.errorCode === 'ERR_USER_BANNED'
                ? 'Доступ к аккаунту ограничен администратором.'
                : 'Комната закрыта, не найдена или доступ к ней ограничен.'
              : serverUpdating
                ? 'Идёт короткое обновление сервера — обычно это занимает до 15 секунд.'
                : connectionLost
                  ? 'Пытаемся восстановить соединение автоматически. Ваши роль и прогресс сохранятся.'
                  : 'Загружаем состояние комнаты.'}
          </span>
          {(connectionLost || serverUpdating) && !terminalError && (
            <UiButton variant="secondary" onClick={room.reconnect}>
              Подключиться снова
            </UiButton>
          )}
          {terminalError && (
            <UiButton variant="primary" onClick={() => navigate('/')}>
              На главную
            </UiButton>
          )}
        </div>
      </div>
    );
  }

  const sound: RoomShellSoundState = { soundMuted, soundVolume, chatSoundMuted };

  const handleTransferHost = (memberId: string) => {
    room.sendHostAction({ action: 'transfer_host', targetPlayerId: memberId });
    setMenuMemberId(null);
    setSettingsOpen(false);
  };

  const chatMembers = members.map((member) => ({
    id: member.id,
    name: member.name,
    team: resolveChatTeam(member),
    connected: member.connected,
  }));

  return (
    <div className="demo-room ui-canvas">
      <div className="room-status-stack">
        {!room.connected && (
          <div className="room-connection-banner" role="status" aria-live="polite">
            <span>Соединение потеряно. Переподключение…</span>
            <UiButton size="sm" variant="secondary" onClick={() => window.location.reload()}>
              Обновить
            </UiButton>
          </div>
        )}
        {systemNotice && (
          <RoomNoticeBanner notice={systemNotice} onClose={() => setSystemNotice(null)} />
        )}
        {room.idleWarning && (
          <IdleWarningBanner
            expiresAt={room.idleWarning.expiresAt}
            extendable={room.idleWarning.extendable}
            serverTimeOffset={room.serverTimeOffset}
            onExtend={room.sendExtendIdle}
          />
        )}
      </div>
      <header className="demo-topbar">
        <div className="demo-topbar__left">
          {brand}
          <UiButton
            className="demo-topbar__admin"
            active={rulesOpen}
            onClick={() => setRulesOpen(true)}
            aria-label="Правила игры"
          >
            <RulesIcon />
            <span>Правила</span>
          </UiButton>
          {headerLeftExtra}
        </div>

        <div className="demo-topbar__center">
          <UiChip className="demo-topbar__pill">
            {centerBadge}
            <Tooltip content={linkCopied ? 'Скопировано' : 'Скопировать ссылку'}>
              <button
                type="button"
                className={'demo-topbar__pill-copy' + (linkCopied ? ' is-copied' : '')}
                onClick={handleCopyLink}
                aria-label="Скопировать ссылку на комнату"
              >
                {linkCopied ? <UiCheckIcon /> : <UiLinkIcon />}
                <span className="demo-topbar__pill-code">{code.toUpperCase()}</span>
              </button>
            </Tooltip>
          </UiChip>
        </div>

        <div className="demo-topbar__right">
          <Tooltip
            content={
              !room.connected
                ? 'Переподключение…'
                : room.pingMs !== null
                  ? 'Пинг: ' + room.pingMs + ' мс'
                  : 'Подключено'
            }
          >
            <span
              className="demo-topbar__icon-button ui-button"
              role="status"
              aria-label={!room.connected ? 'Переподключение' : room.pingMs !== null ? 'Пинг ' + room.pingMs + ' мс' : 'Подключено'}
              style={{
                cursor: 'default',
                width: 32,
                height: 32,
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: !room.connected
                  ? 'var(--team-red-text, #e06c65)'
                  : room.pingMs !== null && room.pingMs > 240
                    ? 'var(--team-red-text, #e06c65)'
                    : room.pingMs !== null && room.pingMs > 120
                      ? '#e0a84b'
                      : '#58c983',
              }}
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <rect x="2" y="10" width="2.6" height="4" rx="1" opacity={!room.connected ? 0.28 : 1} />
                <rect x="6.7" y="6.5" width="2.6" height="7.5" rx="1" opacity={!room.connected || (room.pingMs !== null && room.pingMs > 240) ? 0.28 : 1} />
                <rect x="11.4" y="3" width="2.6" height="11" rx="1" opacity={!room.connected || (room.pingMs !== null && room.pingMs > 120) ? 0.28 : 1} />
              </svg>
            </span>
          </Tooltip>
          <div className="demo-spectators-wrap" ref={spectatorsRef}>
            <Tooltip content="Зрители">
              <UiButton
                ref={spectatorsTriggerRef}
                className={'demo-topbar__admin' + (spectatorsOpen ? ' is-open' : '')}
                active={spectatorsOpen}
                aria-expanded={spectatorsOpen}
                aria-controls="room-spectators-popover"
                aria-label={'Зрители: ' + spectators.length}
                onClick={() => setSpectatorsOpen((current) => !current)}
              >
                <EyeIcon />
                <span>{spectators.length}</span>
              </UiButton>
            </Tooltip>
            <UiPopover
              open={spectatorsOpen}
              onClose={() => setSpectatorsOpen(false)}
              anchor={spectatorsTriggerRef.current}
              placement="bottom-end"
              ariaLabel="Список зрителей"
              id="room-spectators-popover"
              className="ui-popover--spectators"
            >
              <header className="demo-spectators-popover__header">
                <div className="demo-popover-title-wrap">
                  <strong>Зрители</strong>
                  <span className="demo-popover-meta">{spectators.length}</span>
                </div>
                <Tooltip content={isViewerSpectator ? 'Вы уже в зрителях' : 'Перейти в зрители (покинуть команду)'}>
                  <UiIconButton
                    variant="compact"
                    size="sm"
                    disabled={isViewerSpectator}
                    aria-label="Перейти в зрители"
                    onClick={() => {
                      onBecomeSpectator();
                      setSpectatorsOpen(false);
                    }}
                  >
                    <EnterSpectatorsIcon />
                  </UiIconButton>
                </Tooltip>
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
                        onClick={(event) => {
                          openMemberMenu(spec.id, spectatorsTriggerRef.current, { x: event.clientX, y: event.clientY });
                          setSpectatorsOpen(false);
                        }}
                      >
                        <UiStatusDot status={spec.connected ? 'online' : 'muted'} />
                        <span>{spec.name}</span>
                        {spec.isHost && <b>Хост</b>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </UiPopover>
          </div>
          <div className="demo-popover-anchor">
            <Tooltip content={viewerIsHost ? 'Настройки комнаты' : 'Параметры комнаты'}>
              <UiIconButton
                ref={settingsTriggerRef}
                className={'demo-topbar__icon-button' + (settingsOpen ? ' is-open' : '')}
                active={settingsOpen}
                aria-expanded={viewerIsHost ? undefined : settingsOpen}
                aria-controls={viewerIsHost ? undefined : 'room-info-popover'}
                onClick={() => setSettingsOpen((current) => !current)}
                aria-label={viewerIsHost ? 'Настройки комнаты' : 'Параметры комнаты'}
              >
                {viewerIsHost ? <SettingsIcon /> : <RoomInfoIcon />}
                {!viewerIsHost && (state.room.ruleTags?.length ?? 0) > 0 && (
                  <span className="demo-topbar__info-dot" aria-hidden="true" />
                )}
              </UiIconButton>
            </Tooltip>
            {!viewerIsHost && (
              <RoomInfoPopover
                open={settingsOpen}
                anchor={settingsTriggerRef.current}
                ruleTags={state.room.ruleTags ?? []}
                members={members}
                currentPlayerId={you.playerId}
                onClose={() => setSettingsOpen(false)}
                renderGameSection={renderRoomInfoGameSection}
              />
            )}
          </div>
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
          <Tooltip content={!state.room.chatEnabled ? 'Чат отключён хостом комнаты' : chatOpen ? 'Скрыть чат' : 'Открыть чат'}>
            <UiIconButton
              className="demo-topbar__icon-button tt-chat-header-trigger"
              active={chatOpen && state.room.chatEnabled}
              disabled={!state.room.chatEnabled}
              aria-expanded={chatOpen && state.room.chatEnabled}
              aria-controls="room-feed-panel"
              aria-label={!state.room.chatEnabled ? 'Чат отключён хостом' : chatOpen ? 'Скрыть чат' : 'Открыть чат'}
              badge={state.room.chatEnabled && !chatOpen && unreadChatCount > 0 ? (unreadMention ? '@' : unreadChatCount > 9 ? '9+' : unreadChatCount) : null}
              badgeAriaLabel={'Непрочитанных сообщений: ' + unreadChatCount}
              badgeClassName={'demo-topbar__badge ui-chip' + (unreadMention ? ' is-mention' : '')}
              onClick={() => setChatOpen((current) => !current)}
            >
              <ChatIcon />
            </UiIconButton>
          </Tooltip>
          <FriendsButton />
          <span className="demo-topbar__account-divider" aria-hidden="true" />
          <AccountMenu />
        </div>
      </header>

      <div className="tabletop-game">
        <div className="demo-game-area">
          {children({
            members,
            sound,
            mutedIds,
            chatOpen,
            openMemberMenu,
          })}
        </div>
      </div>

      {state.room.chatEnabled && (
        <ChatWindow
          open={chatOpen}
          onOpen={() => setChatOpen(true)}
          unreadCount={unreadChatCount}
          unreadMention={unreadMention}
          messages={room.chat}
          members={chatMembers}
          mutedIds={mutedIds}
          mutedNames={mutedNames}
          currentPlayerId={you.playerId}
          currentTeam={currentTeam}
          ephemeralMessages={ephemeralMessages}
          onDismissEphemeral={(ephemeralId) => {
            setEphemeralMessages((current) => current.filter((item) => item.id !== ephemeralId));
          }}
          soundMuted={chatSoundMuted}
          onToggleSound={() => {
            setChatSoundMuted((current) => {
              const next = !current;
              saveChatSoundMuted(next);
              return next;
            });
          }}
          onSend={handleSendMessage}
          onMute={(memberId) => {
            const found = members.find((m) => m.id === memberId)?.name;
            if (found) handleMuteMember(memberId, found);
          }}
          onUnmute={handleUnmuteMember}
          onClose={() => setChatOpen(false)}
          slashCommands={slashCommands}
          clearStorageKey={clearKey}
          {...(room.clearedBeforeSeq !== null ? { clearedBeforeSeq: room.clearedBeforeSeq } : {})}
          onLocalClear={handleLocalClear}
          {...chatExtensions}
        />
      )}

      {viewerIsHost && settingsOpen && (
        <RoomSettingsModal
          chatEnabled={state.room.chatEnabled}
          ruleTags={state.room.ruleTags ?? []}
          bannedMembers={[]}
          journalEntries={combinedJournal}
          onChangeChatEnabled={(enabled) => room.sendSettings({ chatEnabled: enabled })}
          onChangeRuleTags={(tags) => room.sendSettings({ ruleTags: tags })}
          onReshuffleWords={() => {
            room.sendHostAction({ action: 'reshuffle_words' });
            setSettingsOpen(false);
          }}
          onNewGame={() => {
            room.sendHostAction({ action: 'new_game' });
            setSettingsOpen(false);
          }}
          onUnban={() => undefined}
          onClose={() => setSettingsOpen(false)}
          renderGameTab={renderHostGameSettings}
        />
      )}

      {menuMember && (
        <RoomMemberMenu
          member={menuMember}
          isSelf={menuMember.id === you.playerId}
          viewerIsHost={viewerIsHost}
          anchor={menuAnchor}
          point={menuPoint}
          chatEnabled={state.room.chatEnabled}
          muted={mutedIds.includes(menuMember.id)}
          onToggleMute={() => {
            if (mutedIds.includes(menuMember.id)) {
              handleUnmuteMember(menuMember.id);
            } else {
              handleMuteMember(menuMember.id, menuMember.name);
            }
          }}
          onTransferHost={() => handleTransferHost(menuMember.id)}
          onOpenProfile={(profile) => { setProfileModal(profile); setMenuMemberId(null); }}
          onClose={() => setMenuMemberId(null)}
          onRename={(name) => {
            room.sendMemberUpdate({ action: 'rename', targetPlayerId: menuMember.id, name });
            setMenuMemberId(null);
          }}
          onKick={() => {
            room.sendHostAction({ action: 'kick', targetPlayerId: menuMember.id });
            setMenuMemberId(null);
          }}
          onBan={() => {
            room.sendHostAction({ action: 'ban', targetPlayerId: menuMember.id });
            setMenuMemberId(null);
          }}
          renderGameMenu={(ctx) => renderMemberGameMenu({
            member: menuMember,
            isSelf: menuMember.id === you.playerId,
            close: ctx.close,
          })}
        />
      )}

      {rulesOpen && renderRulesModal({ close: () => setRulesOpen(false) })}

      {profileModal && (
        <ProfileModal
          profile={profileModal}
          onClose={() => setProfileModal(null)}
          onOpenProfile={(id) => {
            void cachedPublicProfile(id).then(setProfileModal).catch(() => undefined);
          }}
        />
      )}

      <UiToast
        open={Boolean(room.migrateTo)}
        onClose={room.clearMigrate}
        title="Обновление сервера"
        description="Переподключаем комнату без потери партии…"
        actions={room.migrateTo?.nextRoomKey && (
          <UiButton
            size="sm"
            variant="primary"
            onClick={() => navigate('/room/' + room.migrateTo!.nextRoomKey)}
          >
            Перейти
          </UiButton>
        )}
      />
    </div>
  );
}

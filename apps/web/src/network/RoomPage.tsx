import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { normalizeBoardLayout } from '@tabletop/game-codenames/core';
import type {
  BoardLayoutConfig,
  CodenamesAction,
  CodenamesView,
  CodenamesViewer,
  GameMode,
  Team,
  TimerConfig,
} from '@tabletop/game-codenames/core';
import type {
  LobbyJournalEntryDTO,
  PublicProfile,
  RoomMemberDTO,
} from '@tabletop/shared';

import { readClearedSeq } from '../chat/clear';
import { normalizeSlashText, sortSlashSuggestions } from '../chat/slash';
import { ChatWindow } from '../chat/ChatWindow';
import { RoomNoticeBanner } from './RoomNoticeBanner';
import type { ClaimEditRequest } from '../chat/types';
import { ClaimDotsLazy } from '../games/codenames/ClaimDotsLazy';
import { canEditClaimWindow, canSubmitClaim, claimSubmitHint, resolveClaimChipTone } from '../games/codenames/claim';
import { parseRollArgs } from '@tabletop/shared';
import type {
  ChatClaimMessage,
  ChatClaimWave,
  ChatEphemeralMessage,
  ChatPickBridge,
  ChatSlashCommand,
  ClaimChipTone,
  SlashTokenSuggestion,
} from '../chat/types';
import { isMessageMentioningMe } from '../chat/mentions';
import { HostSettings, RoomInfoPopover, useCopyRoomLink } from '../games/codenames/HostSettings';
import { DictionaryPopover } from '../games/codenames/DictionaryPopover';
import { UiCheckIcon, UiLinkIcon } from '../components/UiIcons';
import { HostTableActions } from '../games/codenames/HostTableActions';
import { MemberMenu } from '../games/codenames/MemberMenu';
import { RulesModal } from '../games/codenames/RoomModals';
import {
  ChatIcon,
  EnterSpectatorsIcon,
  EyeIcon,
  RoomInfoIcon,
  RulesIcon,
  SettingsIcon,
} from '../games/codenames/icons';
import { SoundPopover } from '../games/codenames/SoundPopover';
import { UiPopover } from '../components/UiPopover';
import {
  Tooltip,
  UiButton,
  UiChip,
  UiIconButton,
  UiInput,
  UiModeBadge,
  UiStatusDot,
  UiToast,
} from '../components/ui';
import { AccountMenu, ProfileModal } from '../profile/ProfileUI';
import { FriendsButton } from '../social/FriendsPanel';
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
  playCardPickSound,
  playChatSendSound,
  playUiSound,
  saveChatSoundMuted,
  saveMasterVolume,
  saveSoundMuted,
} from '../games/codenames/sound';
import { useCodenamesAudio } from '../games/codenames/useCodenamesAudio';
import { useRoom, type RoomState } from './useRoom';
import { useSession } from './useSession';
import { Lobby } from './Lobby';
import { cachedPublicProfile } from './cache';

const CodenamesArena = lazy(() => import('@tabletop/game-codenames').then((module) => ({
  default: module.CodenamesArena,
})));

const HatRoomView = lazy(() => import('../games/hat').then((module) => ({
  default: module.HatRoomView,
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
    case 'CHAT_CLEARED_BY_HOST':
      return `Хост ${String(p.nickname)} очистил чат.`;
    default:
      return entry.code;
  }
}

const CLAIM_WAVE_STAGGER_MS = 140;
const CLAIM_WAVE_HOLD_MS = 1_800;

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
  const label = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <div className="room-idle-banner" role="status" aria-live="polite">
      <span>Комната закроется через <strong>{label}</strong></span>
      <UiButton size="sm" variant="secondary" disabled={!extendable} onClick={onExtend}>
        {extendable ? 'Продлить' : 'Лимит продлений'}
      </UiButton>
    </div>
  );
}

export function RoomInner({ code }: { code: string }) {
  const room = useRoom(code);
  if (room.state?.room.gameId === 'hat') {
    return (
      <Suspense fallback={<div className="ui-kit-loading">Загрузка игры…</div>}>
        <HatRoomView room={room} code={code} />
      </Suspense>
    );
  }
  return <CodenamesRoomInner room={room} code={code} />;
}

function CodenamesRoomInner({ room, code }: { room: RoomState; code: string }) {
  const navigate = useNavigate();
  const { state } = room;

  const [menuMemberId, setMenuMemberId] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const [profileModal, setProfileModal] = useState<PublicProfile | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [spectatorsOpen, setSpectatorsOpen] = useState(false);
  const [dictionaryOpen, setDictionaryOpen] = useState(false);

  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [unreadMention, setUnreadMention] = useState(false);
  const [ephemeralMessages, setEphemeralMessages] = useState<ChatEphemeralMessage[]>([]);
  const clearKey = `tt-chat:room:${code}`;
  const [localClearedSeq, setLocalClearedSeq] = useState(() => readClearedSeq(clearKey));
  const [claimBridge, setClaimBridge] = useState<ChatPickBridge | null>(null);
  const [claimWave, setClaimWave] = useState<ChatClaimWave | null>(null);
  const [claimHoverCardId, setClaimHoverCardId] = useState<string | null>(null);
  const [editClaim, setEditClaim] = useState<ClaimEditRequest | null>(null);
  const [mutedIds, setMutedIds] = useState<string[]>([]);
  const [mutedNames, setMutedNames] = useState<Record<string, string>>({});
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
        { id: `srv-eph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, ts: Date.now(), text, tone },
      ];
    });
  }, []);

  const chatSendingRef = useRef(false);

  useEffect(() => {
    if (!room.notice) return;
    setSystemNotice(room.notice);
  }, [room.notice]);

  useEffect(() => {
    setLocalClearedSeq(readClearedSeq(clearKey));
    setUnreadChatCount(0);
    setUnreadMention(false);
  }, [clearKey]);

  const seenChatCount = useRef(0);
  const spectatorsTriggerRef = useRef<HTMLButtonElement>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const spectatorsRef = useRef<HTMLDivElement>(null);
  const claimWaveTimers = useRef<number[]>([]);
  const claimBridgeRef = useRef<ChatPickBridge | null>(null);
  claimBridgeRef.current = claimBridge;
  const { copied: linkCopied, handleCopyLink } = useCopyRoomLink();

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
  const openMemberMenu = (id: string, anchor: HTMLElement | null, point?: { x: number; y: number }) => {
    setMenuMemberId(id);
    setMenuAnchor(anchor);
    setMenuPoint(point ?? null);
  };


  const viewerIsHost = you?.isHost ?? false;
  const viewerIsCaptain = you?.role === 'captain';
  const hasSentThisTurn = useMemo(() => Boolean(
    you && state?.matchId && view && room.chat.some((message) => (
      message.kind === 'claim'
      && message.matchId === state.matchId
      && message.turn === view.turn
      && message.senderId === you.playerId
    )),
  ), [room.chat, state?.matchId, view, you]);

  const claimCommand = useMemo<ChatSlashCommand>(() => ({
    name: 'claim',
    description: 'Отметить слова по порядку',
    priority: 100,
    argMode: 'ordered-tokens',
    maxTokens: 10,
    // Готовить клейм можно в любой ход активной партии; отправка проверяется ниже.
    isAvailable: () => Boolean(
      view
      && state?.matchId
      && viewer?.role === 'operative'
      && (view.phase === 'clue' || view.phase === 'guess'),
    ),
    getSuggestions: (query: string, selectedIds: readonly string[]): SlashTokenSuggestion[] => {
      if (!view) {
        return [];
      }
      return sortSlashSuggestions(
        query,
        view.cards
          .filter((card) => !card.revealed && !selectedIds.includes(card.id))
          .map((card) => ({
            id: card.id,
            label: card.text.raw,
            searchText: normalizeSlashText(card.text.raw),
          })),
      );
    },
    canSubmit: ({ messageId }) => canSubmitClaim({
      phase: view?.phase,
      activeTeam: view?.activeTeam,
      viewerTeam: viewer?.team,
      hasSentClaim: hasSentThisTurn,
      editing: Boolean(messageId),
    }),
    submitHint: ({ messageId }) => claimSubmitHint({
      phase: view?.phase,
      activeTeam: view?.activeTeam,
      viewerTeam: viewer?.team,
      hasSentClaim: hasSentThisTurn,
      editing: Boolean(messageId),
    }),
    onExecute: ({ tokenIds, messageId }) => {
      if (state?.matchId && tokenIds.length > 0) {
        room.sendClaim(state.matchId, tokenIds, messageId);
        setEditClaim(null);
      }
    },
  }), [hasSentThisTurn, room.sendClaim, state?.matchId, view, viewer?.role, viewer?.team]);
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
    () => [claimCommand, rollCommand, flipCommand, fullClearCommand],
    [claimCommand, flipCommand, fullClearCommand, rollCommand],
  );

  const getClaimRevealed = useCallback((
    _message: ChatClaimMessage,
    item: { cardId: string },
  ): boolean => {
    const card = view?.cards.find((candidate) => candidate.id === item.cardId);
    return card?.revealed ?? false;
  }, [view]);

  const getClaimChipTone = useCallback((
    message: ChatClaimMessage,
    item: { cardId: string },
  ): ClaimChipTone => {
    if (!view || !state?.matchId || message.matchId !== state.matchId) {
      return 'archived';
    }
    const card = view.cards.find((candidate) => candidate.id === item.cardId);
    return resolveClaimChipTone({
      sameMatch: Boolean(state?.matchId) && message.matchId === state?.matchId,
      cardExists: Boolean(card),
      isCaptain: viewer?.role === 'captain',
      cardRole: card?.role ?? null,
      revealed: card?.revealed ?? false,
    });
  }, [state?.matchId, view, viewer?.role]);

  const stopClaimWave = useCallback(() => {
    for (const timer of claimWaveTimers.current) {
      window.clearTimeout(timer);
    }
    claimWaveTimers.current = [];
    setClaimWave(null);
  }, []);

  const startClaimWave = useCallback((message: ChatClaimMessage) => {
    if (!state?.matchId || message.matchId !== state.matchId) {
      return;
    }
    stopClaimWave();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setClaimWave({ messageId: message.id, cardIds: message.items.map((item) => item.cardId), activeStep: message.items.length - 1 });
      claimWaveTimers.current.push(window.setTimeout(stopClaimWave, 2_000));
      return;
    }
    message.items.forEach((_, index) => {
      claimWaveTimers.current.push(window.setTimeout(() => {
        setClaimWave({ messageId: message.id, cardIds: message.items.map((item) => item.cardId), activeStep: index });
      }, index * CLAIM_WAVE_STAGGER_MS));
    });
    claimWaveTimers.current.push(window.setTimeout(
      stopClaimWave,
      message.items.length * CLAIM_WAVE_STAGGER_MS + CLAIM_WAVE_HOLD_MS,
    ));
  }, [state?.matchId, stopClaimWave]);

  useEffect(() => {
    stopClaimWave();
  }, [state?.revision, stopClaimWave]);

  useEffect(() => {
    claimBridgeRef.current?.clearDraft();
    setEditClaim(null);
  }, [state?.matchId]);

  useEffect(() => {
    if (!editClaim) {
      return;
    }
    const exists = room.chat.some((message) => message.id === editClaim.messageId);
    if (!exists) {
      setEditClaim(null);
    }
  }, [editClaim, room.chat]);

  const handleClaimMessageClick = useCallback((message: ChatClaimMessage) => {
    if (!state?.matchId || message.matchId !== state.matchId) {
      return;
    }
    startClaimWave(message);
  }, [startClaimWave, state?.matchId]);

  const canEditClaim = useCallback((message: ChatClaimMessage) => canEditClaimWindow({
    isSelf: Boolean(you && message.senderId === you.playerId),
    sameMatch: Boolean(state?.matchId) && message.matchId === state?.matchId,
    sameTurn: view?.turn === message.turn,
    isOperative: viewer?.role === 'operative',
    phase: view?.phase,
    activeTeam: view?.activeTeam,
    viewerTeam: viewer?.team,
  }), [state?.matchId, view?.activeTeam, view?.phase, view?.turn, viewer, you]);

  const handleEditClaim = useCallback((message: ChatClaimMessage) => {
    setEditClaim({
      messageId: message.id,
      items: message.items,
      nonce: Date.now(),
    });
  }, []);

  const handleLocalClear = useCallback((seq: number) => {
    setLocalClearedSeq(seq);
    setUnreadChatCount(0);
  }, []);

  // Автовыход из редактирования при шифре капитана / смене хода / партии.
  useEffect(() => {
    if (!editClaim) {
      return;
    }
    const message = room.chat.find((entry) => entry.id === editClaim.messageId);
    const stillValid = Boolean(
      message
      && message.kind === 'claim'
      && view?.phase === 'clue'
      && view?.activeTeam === viewer?.team
      && view?.turn === message.turn
      && state?.matchId === message.matchId,
    );
    if (!stillValid) {
      setEditClaim(null);
      claimBridgeRef.current?.clearDraft();
    }
  }, [editClaim, room.chat, state?.matchId, view?.activeTeam, view?.phase, view?.turn, viewer?.team]);

  useEffect(() => () => {
    for (const timer of claimWaveTimers.current) {
      window.clearTimeout(timer);
    }
    claimWaveTimers.current = [];
  }, []);

  useEffect(() => {
    if (!claimBridge || !view) {
      return;
    }
    const gone = claimBridge.selectedIds.filter((cardId) => {
      const card = view.cards.find((candidate) => candidate.id === cardId);
      return !card || card.revealed;
    });
    if (gone.length > 0) {
      claimBridge.removeIds(gone);
    }
  }, [claimBridge, view]);
  const spectators = useMemo(
    () => members.filter((member) => member.role === 'spectator'),
    [members],
  );

  useCodenamesAudio({
    view,
    currentPlayerId: you?.playerId,
    currentTeam: you?.team ?? null,
    soundMuted,
    chatSoundMuted,
    chatEnabled: state?.room.chatEnabled ?? false,
    chatOpen,
    messages: room.chat,
    mutedIds,
    errorCode: room.errorCode,
    skipInitialSnapshot: true,
  });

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
      message.kind === 'text' && isMessageMentioningMe(message.mentions, you.playerId, you.team)
    ));
    if (!chatOpen) {
      setUnreadChatCount((count) => count + incoming.length);
      if (hasMention) {
        setUnreadMention(true);
      }
    }
  }, [room.chat, room.clearedBeforeSeq, chatOpen, localClearedSeq, you, mutedIds]);

  useEffect(() => {
    if (room.clearedBeforeSeq !== null && room.clearedBeforeSeq > localClearedSeq) {
      setLocalClearedSeq(room.clearedBeforeSeq);
      setUnreadChatCount(0);
    }
  }, [localClearedSeq, room.clearedBeforeSeq]);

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
      const modalOpen = settingsOpen || menuMemberId !== null || rulesOpen || spectatorsOpen || dictionaryOpen;
      const chatEnabled = state?.room.chatEnabled ?? false;
      if (event.key === 'Enter' && !chatOpen && chatEnabled && !typing && !modalOpen) {
        event.preventDefault();
        setChatOpen(true);
      } else if (event.key === 'Escape' && chatOpen && !modalOpen) {
        // В режиме клейма Esc отменяет черновик, а не закрывает чат.
        if (claimBridge) {
          return;
        }
        setChatOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chatOpen, claimBridge, dictionaryOpen, state?.room.chatEnabled, settingsOpen, menuMemberId, rulesOpen, spectatorsOpen]);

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
    const timer = window.setTimeout(() => navigate(`/room/${nextKey}`), 2_500);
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

  if (!state || !you || !viewer) {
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

  const settings = {
    mode: state.room.mode,
    packSlugs: state.room.packSlugs,
    timerConfig: state.room.timerConfig,
    boardLayout: normalizeBoardLayout(state.room.boardLayout),
    rolesLocked: state.room.rolesLocked,
    chatEnabled: state.room.chatEnabled,
    ruleTags: state.room.ruleTags ?? [],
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
  };

  const handleApplyTimerConfig = (timerConfig: TimerConfig) => {
    room.sendSettings({ timerConfig });
    setSettingsOpen(false);
  };

  const handleApplyBoardLayout = (boardLayout: BoardLayoutConfig) => {
    room.sendSettings({ boardLayout });
    setSettingsOpen(false);
  };

  const handleGameAction = (action: CodenamesAction) => {
    if (view && viewer) {
      if (action.type === 'ping_card' && viewer.team === view.activeTeam) {
        playCardPickSound(soundMuted, view.phase === 'clue' ? 0.5 : 1);
      } else if (action.type === 'end_turn') {
        playUiSound('tap', soundMuted);
      }
    }
    room.sendGameAction(action);
  };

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
        mutedIds={mutedIds}
        onToggleMute={(memberId) => {
          const found = members.find((m) => m.id === memberId)?.name;
          if (found) setMutedNames((prev) => ({ ...prev, [memberId]: found }));
          setMutedIds((current) => (
            current.includes(memberId)
              ? current.filter((id) => id !== memberId)
              : [...current, memberId]
          ));
        }}
      />
    );
  }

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
          <strong className="demo-topbar__brand">КОДИК</strong>
          <UiButton
            className="demo-topbar__admin"
            active={rulesOpen}
            onClick={() => setRulesOpen(true)}
            aria-label="Правила игры"
          >
            <RulesIcon />
            <span>Правила</span>
          </UiButton>
          {view.mode === 'advanced' && (
            <DictionaryPopover open={dictionaryOpen} onOpenChange={setDictionaryOpen} />
          )}
        </div>

        <div className="demo-topbar__center">
          <UiChip className="demo-topbar__pill">
            <Tooltip content={view.mode === 'advanced' ? 'Режим Advanced' : 'Режим Casual'}>
              <UiModeBadge mode={view.mode} uppercase className="demo-topbar__pill-mode" />
            </Tooltip>
            <Tooltip content={linkCopied ? 'Скопировано' : 'Скопировать ссылку'}>
              <button
                type="button"
                className={`demo-topbar__pill-copy${linkCopied ? ' is-copied' : ''}`}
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
                  ? `Пинг: ${room.pingMs} мс`
                  : 'Подключено'
            }
          >
            <span
              className="demo-topbar__icon-button ui-button"
              role="status"
              aria-label={!room.connected ? 'Переподключение' : room.pingMs !== null ? `Пинг ${room.pingMs} мс` : 'Подключено'}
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
                className={`demo-topbar__admin${spectatorsOpen ? ' is-open' : ''}`}
                active={spectatorsOpen}
                aria-expanded={spectatorsOpen}
                aria-controls="room-spectators-popover"
                aria-label={`Зрители: ${spectators.length}`}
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
                <Tooltip content={you.role === 'spectator' ? 'Вы уже в зрителях' : 'Перейти в зрители (покинуть команду)'}>
                  <UiIconButton
                    variant="compact"
                    size="sm"
                    disabled={you.role === 'spectator'}
                    aria-label="Перейти в зрители"
                    onClick={() => {
                      room.sendSeat({ action: 'set_role', targetPlayerId: you.playerId, role: 'spectator' });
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
                className={`demo-topbar__icon-button${settingsOpen ? ' is-open' : ''}`}
                active={settingsOpen}
                aria-expanded={viewerIsHost ? undefined : settingsOpen}
                aria-controls={viewerIsHost ? undefined : 'room-info-popover'}
                onClick={() => setSettingsOpen((current) => !current)}
                aria-label={viewerIsHost ? 'Настройки комнаты' : 'Параметры комнаты'}
              >
                {viewerIsHost ? <SettingsIcon /> : <RoomInfoIcon />}
                {!viewerIsHost && settings.ruleTags.length > 0 && (
                  <span className="demo-topbar__info-dot" aria-hidden="true" />
                )}
              </UiIconButton>
            </Tooltip>
            {!viewerIsHost && (
              <RoomInfoPopover
                open={settingsOpen}
                anchor={settingsTriggerRef.current}
                settings={settings}
                members={members}
                currentPlayerId={you.playerId}
                onClose={() => setSettingsOpen(false)}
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
          <Tooltip content={!settings.chatEnabled ? 'Чат отключён хостом комнаты' : chatOpen ? 'Скрыть чат' : 'Открыть чат'}>
            <UiIconButton
              className="demo-topbar__icon-button tt-chat-header-trigger"
              active={chatOpen && settings.chatEnabled}
              disabled={!settings.chatEnabled}
              aria-expanded={chatOpen && settings.chatEnabled}
              aria-controls="room-feed-panel"
              aria-label={!settings.chatEnabled ? 'Чат отключён хостом' : chatOpen ? 'Скрыть чат' : 'Открыть чат'}
              badge={settings.chatEnabled && !chatOpen && unreadChatCount > 0 ? (unreadMention ? '@' : unreadChatCount > 9 ? '9+' : unreadChatCount) : null}
              badgeAriaLabel={`Непрочитанных сообщений: ${unreadChatCount}`}
              badgeClassName={`demo-topbar__badge ui-chip${unreadMention ? ' is-mention' : ''}`}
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
          <Suspense fallback={<div className="game-loading">Загружаем игровой стол…</div>}>
            <CodenamesArena
              key={state.matchId ?? 'lobby'}
              Tooltip={Tooltip}
              gameId={state.matchId ?? 'lobby'}
              view={view}
              viewer={viewer}
              players={members}
              onPlayerClick={openMemberMenu}
              onPlayerColorChange={handleColorChange}
              errorCode={room.errorCode}
              serverTimeOffset={room.serverTimeOffset}
              rolesLocked={settings.rolesLocked}
              hostActions={viewerIsHost ? (
                <HostTableActions
                  rolesLocked={settings.rolesLocked}
                  gameFinished={view.phase === 'finished'}
                  onToggleLock={() => room.sendSettings({ rolesLocked: !settings.rolesLocked })}
                  onReshuffleWords={() => room.sendHostAction({ action: 'reshuffle_words' })}
                  onNewGame={() => room.sendHostAction({ action: 'new_game' })}
                />
              ) : undefined}
              onJoinSlot={(team, role) => {
                playUiSound('tap', soundMuted);
                room.sendSeat({ action: 'set_slot', targetPlayerId: you.playerId, team, role });
              }}
              onAction={handleGameAction}
              claimPick={claimBridge}
              claimWave={claimWave}
              externalHoveredCardId={claimHoverCardId}
            />
          </Suspense>
        </div>
      </div>

      {settings.chatEnabled && (
        <ChatWindow
          open={chatOpen}
          onOpen={() => setChatOpen(true)}
          unreadCount={unreadChatCount}
          unreadMention={unreadMention}
          messages={room.chat}
          members={members.map((member) => ({
            id: member.id,
            name: member.name,
            team: member.team ?? 'spectator',
            connected: member.connected,
          }))}
          mutedIds={mutedIds}
          mutedNames={mutedNames}
          currentPlayerId={you.playerId}
          currentTeam={you.team ?? 'spectator'}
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
            if (found) setMutedNames((prev) => ({ ...prev, [memberId]: found }));
            setMutedIds((current) => current.includes(memberId) ? current : [...current, memberId]);
          }}
          onUnmute={(memberId) => setMutedIds((current) => current.filter((id) => id !== memberId))}
          onClose={() => {
            stopClaimWave();
            setChatOpen(false);
          }}
          slashCommands={slashCommands}
          onPickStateChange={setClaimBridge}
          getClaimChipTone={getClaimChipTone}
          onClaimMessageClick={handleClaimMessageClick}
          canEditClaim={canEditClaim}
          onEditClaim={handleEditClaim}
          getClaimRevealed={getClaimRevealed}
          claimWave={claimWave}
          claimTurn={view?.turn ?? 0}
          ClaimContent={ClaimDotsLazy}
          editClaim={editClaim}
          onHoverClaimCard={setClaimHoverCardId}
          clearStorageKey={clearKey}
          {...(room.clearedBeforeSeq !== null ? { clearedBeforeSeq: room.clearedBeforeSeq } : {})}
          onLocalClear={handleLocalClear}
        />
      )}

      {viewerIsHost && settingsOpen && (
        <HostSettings
          settings={settings}
          viewerIsHost={viewerIsHost}
          members={members}
          bannedMembers={[]}
          journalEntries={viewerIsHost ? combinedJournal : []}
          currentPlayerId={you.playerId}
          onChangeSettings={(patch) => room.sendSettings(patch)}
          onChangeMode={handleChangeMode}
          onApplyTimerConfig={handleApplyTimerConfig}
          onApplyBoardLayout={handleApplyBoardLayout}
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
          anchor={menuAnchor}
          point={menuPoint}
          chatEnabled={settings.chatEnabled}
          muted={mutedIds.includes(menuMember.id)}
          onToggleMute={() => {
            setMutedNames((prev) => ({ ...prev, [menuMember.id]: menuMember.name }));
            setMutedIds((current) => (
              current.includes(menuMember.id)
                ? current.filter((id) => id !== menuMember.id)
                : [...current, menuMember.id]
            ));
          }}
          onTransferHost={() => handleTransferHost(menuMember.id)}
          onOpenProfile={(profile) => { setProfileModal(profile); setMenuMemberId(null); }}
          onClose={() => setMenuMemberId(null)}
          onRole={(role) => handleRole(menuMember.id, role)}
          onTeam={(team) => handleTeam(menuMember.id, team)}
          onRename={(name) => handleRename(menuMember.id, name)}
          onKick={() => handleKick(menuMember.id)}
          onBan={() => handleBan(menuMember.id)}
        />
      )}

      {rulesOpen && <RulesModal mode={view.mode} onClose={() => setRulesOpen(false)} />}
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
            onClick={() => navigate(`/room/${room.migrateTo!.nextRoomKey}`)}
          >
            Перейти
          </UiButton>
        )}
      />
    </div>
  );
}

export function RoomPage({ code }: { code: string }) {
  const session = useSession();
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);

  if (!session.ready) {
    return (
      <div className="home ui-canvas">
        <p className="home__subtitle">Загрузка…</p>
      </div>
    );
  }

  if (!session.session) {
    return (
      <div className="home ui-canvas">
        <header className="home__header">
          <strong className="home__brand">КОДИК</strong>
          <span className="home__subtitle">Введите ник, чтобы войти в комнату</span>
        </header>
        <form
          className="home__card ui-surface"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            void session.create(nickname).finally(() => setBusy(false));
          }}
        >
          <label className="home__label">Ваш никнейм</label>
          <UiInput
            className="home__input"
            value={nickname}
            maxLength={20}
            placeholder="Например, Аня"
            autoFocus
            onChange={(event) => setNickname(event.target.value)}
          />
          <UiButton variant="primary" fullWidth type="submit" disabled={busy}>
            {busy ? 'Входим…' : 'Войти в комнату'}
          </UiButton>
        </form>
        {session.error && <p className="home__error">{session.error}</p>}
      </div>
    );
  }

  return <RoomInner code={code} />;
}

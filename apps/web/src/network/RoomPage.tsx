import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';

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

import { readClearedSeq } from '../chat/clear';
import { normalizeSlashText, sortSlashSuggestions } from '../chat/slash';
import { ChatWindow } from '../chat/ChatWindow';
import type { ClaimEditRequest } from '../chat/types';
import { ClaimDotsLazy } from '../games/codenames/ClaimDotsLazy';
import { canEditClaimWindow, canSubmitClaim, claimSubmitHint, resolveClaimChipTone } from '../games/codenames/claim';
import type {
  ChatClaimMessage,
  ChatClaimWave,
  ChatPickBridge,
  ChatSlashCommand,
  ClaimChipTone,
  SlashTokenSuggestion,
} from '../chat/types';
import { HostSettings } from '../games/codenames/HostSettings';
import { MemberMenu } from '../games/codenames/MemberMenu';
import { DisputesModal, JournalModal, RulesModal } from '../games/codenames/RoomModals';
import {
  ChatIcon,
  EnterSpectatorsIcon,
  EyeIcon,
  JournalIcon,
  NewGameDiceIcon,
  ReshuffleCardsIcon,
  RulesIcon,
  SettingsIcon,
} from '../games/codenames/icons';
import { SoundPopover } from '../games/codenames/SoundPopover';
import { UiPopover } from '../components/UiPopover';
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
    case 'CHAT_CLEARED_BY_HOST':
      return `Хост ${String(p.nickname)} очистил чат.`;
    default:
      return entry.code;
  }
}

const CLAIM_WAVE_STAGGER_MS = 140;
const CLAIM_WAVE_HOLD_MS = 1_800;

export function RoomInner({ code }: { code: string }) {
  const room = useRoom(code);
  const { state } = room;

  const [menuMemberId, setMenuMemberId] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const [disputesOpen, setDisputesOpen] = useState(false);
  const [spectatorsOpen, setSpectatorsOpen] = useState(false);
  const [disputeSecLeft, setDisputeSecLeft] = useState(0);

  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const clearKey = `tt-chat:room:${code}`;
  const [localClearedSeq, setLocalClearedSeq] = useState(() => readClearedSeq(clearKey));
  const [claimBridge, setClaimBridge] = useState<ChatPickBridge | null>(null);
  const [claimWave, setClaimWave] = useState<ChatClaimWave | null>(null);
  const [claimHoverCardId, setClaimHoverCardId] = useState<string | null>(null);
  const [editClaim, setEditClaim] = useState<ClaimEditRequest | null>(null);
  const [mutedIds, setMutedIds] = useState<string[]>([]);
  const [soundMuted, setSoundMuted] = useState<boolean>(loadSoundMuted);
  const [soundVolume, setSoundVolume] = useState<number>(loadMasterVolume);
  const lastNonZeroVolumeRef = useRef<number>(loadMasterVolume() > 0 ? loadMasterVolume() : 0.8);
  const [chatSoundMuted, setChatSoundMuted] = useState<boolean>(loadChatSoundMuted);

  useEffect(() => {
    setLocalClearedSeq(readClearedSeq(clearKey));
    setUnreadChatCount(0);
  }, [clearKey]);

  const lastPlayedCueSeq = useRef<number>(0);
  const lastUrgentSec = useRef<number>(-1);
  const lastAutoOpenedDisputeId = useRef<number | null>(null);
  const seenChatCount = useRef(0);
  const spectatorsTriggerRef = useRef<HTMLButtonElement>(null);
  const claimWaveTimers = useRef<number[]>([]);
  const claimBridgeRef = useRef<ChatPickBridge | null>(null);
  claimBridgeRef.current = claimBridge;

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
    description: 'Очистить чат для всех',
    priority: 20,
    argMode: 'none',
    isAvailable: () => viewerIsHost,
    onExecute: () => room.sendFullClear(),
  }), [room.sendFullClear, viewerIsHost]);

  const slashCommands = useMemo(
    () => [claimCommand, fullClearCommand],
    [claimCommand, fullClearCommand],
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
    const cutoff = Math.max(localClearedSeq, room.clearedBeforeSeq ?? 0);
    const incoming = fresh.filter((message) => (
      message.seq > cutoff
      && message.senderId !== you.playerId
      && (!message.senderId || !mutedIds.includes(message.senderId))
    ));
    if (incoming.length > 0) {
      setUnreadChatCount((count) => count + incoming.length);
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
      const modalOpen = settingsOpen || menuMemberId !== null || rulesOpen || journalOpen || disputesOpen || spectatorsOpen;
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
  }, [chatOpen, claimBridge, state?.room.chatEnabled, settingsOpen, menuMemberId, rulesOpen, journalOpen, disputesOpen, spectatorsOpen]);

  if (room.removed) {
    return (
      <div className="home ui-canvas">
        <header className="home__header">
          <strong className="home__brand">CODENAMES</strong>
        </header>
        <div className="home__card ui-surface">
          <p className="home__subtitle">
            {room.removed === 'banned'
              ? 'Вы забанены в этой комнате. Доступ закрыт.'
              : 'Вас исключили из комнаты. Можно вернуться по той же ссылке.'}
          </p>
          <button
            className="home__button home__button--primary ui-button ui-button--primary"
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
      <div className="demo-room ui-canvas">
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
        mutedIds={mutedIds}
        onToggleMute={(memberId) => setMutedIds((current) => (
          current.includes(memberId)
            ? current.filter((id) => id !== memberId)
            : [...current, memberId]
        ))}
      />
    );
  }

  return (
    <div className="demo-room ui-canvas">
      <header className="demo-topbar">
        <div className="demo-topbar__left">
          <strong className="demo-topbar__brand">CODENAMES</strong>
          <button
            className={`demo-topbar__admin ui-button${rulesOpen ? ' is-active' : ''}`}
            type="button"
            onClick={() => setRulesOpen(true)}
            aria-label="Правила игры"
          >
            <RulesIcon />
            <span>Правила</span>
          </button>
          <button
            className={`demo-topbar__admin ui-button${journalOpen ? ' is-active' : ''}`}
            type="button"
            onClick={() => setJournalOpen(true)}
            aria-label="Журнал партии"
          >
            <JournalIcon />
            <span>Журнал ({combinedJournal.length})</span>
          </button>
        </div>

        <div className="demo-topbar__center">
          <div
            className="demo-topbar__pill ui-chip"
            title={view.mode === 'advanced' ? 'Режим Advanced' : 'Режим Casual'}
          >
            <span className={`demo-topbar__pill-mode demo-topbar__pill-mode--${view.mode}`}>
              {view.mode === 'advanced' ? 'ADVANCED' : 'CASUAL'}
            </span>
            <span className="demo-topbar__pill-sep" aria-hidden="true">·</span>
            <span className="demo-topbar__pill-code">{code.toUpperCase()}</span>
            <span
              className={`net-conn${room.connected ? ' is-online' : ' is-offline'}`}
              title={room.connected ? 'Соединение активно' : 'Переподключение…'}
              aria-label={room.connected ? 'Онлайн' : 'Оффлайн'}
            />
          </div>
        </div>

        <div className="demo-topbar__right">
          {viewerIsHost && view.activeDispute && (
            <button
              className="demo-topbar__dispute-btn ui-button"
              type="button"
              onClick={() => setDisputesOpen(true)}
            >
              Спор · {disputeSecLeft}с
            </button>
          )}
          <div className="demo-spectators-wrap">
            <button
              ref={spectatorsTriggerRef}
              className={`demo-topbar__admin ui-button${spectatorsOpen ? ' is-active is-open' : ''}`}
              type="button"
              aria-expanded={spectatorsOpen}
              aria-controls="room-spectators-popover"
              aria-label={`Зрители: ${spectators.length}`}
              title="Зрители"
              onClick={() => setSpectatorsOpen((current) => !current)}
            >
              <EyeIcon />
              <span>{spectators.length}</span>
            </button>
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
                        onClick={(event) => {
                          openMemberMenu(spec.id, spectatorsTriggerRef.current, { x: event.clientX, y: event.clientY });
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
            </UiPopover>
          </div>
          <button
            className={`demo-topbar__icon-button ui-button ui-button--icon${settingsOpen ? ' is-active' : ''}`}
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Настройки комнаты"
            title="Настройки комнаты"
          >
            <SettingsIcon />
          </button>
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
            className={`demo-topbar__icon-button ui-button ui-button--icon${chatOpen && settings.chatEnabled ? ' is-active' : ''}`}
            type="button"
            disabled={!settings.chatEnabled}
            aria-expanded={chatOpen && settings.chatEnabled}
            aria-controls="room-chat"
            aria-label={chatOpen ? 'Скрыть чат (Esc)' : 'Открыть чат (Enter)'}
            onClick={() => setChatOpen((current) => !current)}
          >
            <ChatIcon />
            {settings.chatEnabled && !chatOpen && unreadChatCount > 0 && (
              <span className="demo-topbar__badge ui-chip">
                {unreadChatCount > 9 ? '9+' : unreadChatCount}
              </span>
            )}
          </button>
          {viewerIsHost && (
            <>
              <button
                className="demo-topbar__icon-button ui-button ui-button--icon"
                type="button"
                onClick={() => room.sendHostAction({ action: 'reshuffle_words' })}
                aria-label="Решафл слов на столе"
                title="Решафл слов на столе (сохранить составы)"
              >
                <ReshuffleCardsIcon />
              </button>
              <button
                className="demo-topbar__icon-button ui-button ui-button--icon"
                type="button"
                onClick={() => room.sendHostAction({ action: 'new_game' })}
                aria-label="Новая партия (перемешать игроков и слова)"
                title="Новая партия (перемешать игроков и слова)"
              >
                <NewGameDiceIcon />
              </button>
            </>
          )}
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
              onPlayerClick={openMemberMenu}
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
              claimPick={claimBridge}
              claimWave={claimWave}
              externalHoveredCardId={claimHoverCardId}
            />
          </Suspense>
        </div>
      </div>

      {settings.chatEnabled && chatOpen && (
        <ChatWindow
          messages={room.chat}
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
          anchor={menuAnchor}
          point={menuPoint}
          chatEnabled={settings.chatEnabled}
          muted={mutedIds.includes(menuMember.id)}
          onToggleMute={() => setMutedIds((current) => (
            current.includes(menuMember.id)
              ? current.filter((id) => id !== menuMember.id)
              : [...current, menuMember.id]
          ))}
          onTransferHost={() => handleTransferHost(menuMember.id)}
          onClose={() => setMenuMemberId(null)}
          onRole={(role) => handleRole(menuMember.id, role)}
          onTeam={(team) => handleTeam(menuMember.id, team)}
          onRename={(name) => handleRename(menuMember.id, name)}
          onKick={() => handleKick(menuMember.id)}
          onBan={() => handleBan(menuMember.id)}
        />
      )}

      {rulesOpen && <RulesModal mode={view.mode} onClose={() => setRulesOpen(false)} />}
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
      <div className="home ui-canvas">
        <p className="home__subtitle">Загрузка…</p>
      </div>
    );
  }

  if (!session.session) {
    return (
      <div className="home ui-canvas">
        <header className="home__header">
          <strong className="home__brand">CODENAMES</strong>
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
          <input
            className="home__input"
            value={nickname}
            maxLength={20}
            placeholder="Например, Аня"
            autoFocus
            onChange={(event) => setNickname(event.target.value)}
          />
          <button className="home__button home__button--primary ui-button ui-button--primary" type="submit" disabled={busy}>
            {busy ? 'Входим…' : 'Войти в комнату'}
          </button>
        </form>
        {session.error && <p className="home__error">{session.error}</p>}
      </div>
    );
  }

  return <RoomInner code={code} />;
}

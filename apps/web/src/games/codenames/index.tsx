import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  applyAction,
  CodenamesRuleError,
  createGame,
  DEFAULT_PACK_SLUGS,
  DEFAULT_TIMER_CONFIG,
  DEFAULT_WORD_PACK,
  expireTurn,
  getRemainingTimerMs,
  isTimerPaused,
  projectState,
  reshuffleWords,
} from '@tabletop/game-codenames/core';
import type {
  CodenamesAction,
  CodenamesErrorCode,
  CodenamesViewer,
  GameMode,
  Team,
  TimerConfig,
} from '@tabletop/game-codenames/core';

import { CHAT_MESSAGE_MAX_LENGTH, sanitizeUserText } from '../../lib/userText';
import { AdminPanel } from './AdminPanel';
import { ChatWindow } from '../../chat/ChatWindow';
import { normalizeSlashText, sortSlashSuggestions } from '../../chat/slash';
import type {
  ChatClaimMessage,
  ChatClaimWave,
  ChatPickBridge,
  ChatSlashCommand,
  ClaimChipTone,
  ClaimEditRequest,
  SlashTokenSuggestion,
} from '../../chat/types';
import { ClaimDotsLazy } from './ClaimDotsLazy';
import { canEditClaimWindow, canSubmitClaim, claimSubmitHint, resolveClaimChipTone } from './claim';
import { HostSettings, RoomInfoPopover } from './HostSettings';
import { HostTableActions } from './HostTableActions';
import { MemberMenu } from './MemberMenu';
import { RulesModal } from './RoomModals';
import {
  ChatIcon,
  DemoIcon,
  EnterSpectatorsIcon,
  EyeIcon,
  RoomInfoIcon,
  RulesIcon,
  SettingsIcon,
} from './icons';
import { SoundPopover } from './SoundPopover';
import { UiPopover } from '../../components/UiPopover';
import { Tooltip } from '../../components/ui';
import { AccountMenu } from '../../profile/ProfileUI';
import {
  addRandomMember,
  assignRole,
  assignTeam,
  formatCoreJournalEntry,
  freeCaptainSlot,
  INITIAL_MEMBERS,
  removeMember,
  removeRandomMember,
  renameMember,
  shuffleTeams,
  transferHost,
} from './lobby';
import type { ChatMessage } from '../../chat/types';
import type { RoomJournalItem, RoomMember, RoomRole, RoomSettings } from './lobby';
import {
  loadChatSoundMuted,
  loadMasterVolume,
  loadSoundMuted,
  playCardPickSound,
  playChatReceiveSound,
  playChatSendSound,
  playCueSound,
  playEndTurnVoteSound,
  playUrgentTick,
  preloadSounds,
  saveChatSoundMuted,
  saveMasterVolume,
  saveSoundMuted,
} from './sound';

const CodenamesArena = lazy(() => import('@tabletop/game-codenames').then((module) => ({
  default: module.CodenamesArena,
})));

const LONGEST_PACK = {
  ...DEFAULT_WORD_PACK,
  slug: 'cluekeys-longest-demo',
  title: 'Длинные слова',
  words: [...DEFAULT_WORD_PACK.words]
    .sort((a, b) => b.raw.length - a.raw.length || a.raw.localeCompare(b.raw, 'ru'))
    .slice(0, 120),
  count: 120,
};

interface CodenamesDemoProps {
  roomCode?: string;
}

const INITIAL_SETTINGS: RoomSettings = {
  mode: 'casual',
  packSlugs: [...DEFAULT_PACK_SLUGS],
  timerConfig: DEFAULT_TIMER_CONFIG,
  rolesLocked: false,
  chatEnabled: true,
};

function nextRandomSeed(): number {
  return Math.floor(Math.random() * 2_147_483_646) + 1;
}

function createDemoGame(
  seed: number,
  pack: typeof DEFAULT_WORD_PACK,
  mode: GameMode,
  timerConfig: TimerConfig,
  recentNorms: readonly string[] = [],
) {
  return createGame({
    packs: [pack],
    recentNorms,
    seed,
    now: Date.now(),
    mode,
    timerConfig,
  });
}

export default function CodenamesDemo(_props: CodenamesDemoProps) {
  const [currentPlayerId, setCurrentPlayerId] = useState('maxim');
  const [matchSeed, setMatchSeed] = useState(nextRandomSeed);
  const [useLongestWords, setUseLongestWords] = useState(false);
  const [settings, setSettings] = useState<RoomSettings>(INITIAL_SETTINGS);
  const [state, setState] = useState(() =>
    createDemoGame(matchSeed, DEFAULT_WORD_PACK, INITIAL_SETTINGS.mode, INITIAL_SETTINGS.timerConfig),
  );
  const [errorCode, setErrorCode] = useState<CodenamesErrorCode | null>(null);
  const [members, setMembers] = useState<RoomMember[]>(INITIAL_MEMBERS);
  const [bannedMembers, setBannedMembers] = useState<RoomMember[]>([]);
  const [roomJournal, setRoomJournal] = useState<RoomJournalItem[]>([]);
  const [adminError, setAdminError] = useState<string | null>(null);

  const [menuMemberId, setMenuMemberId] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [spectatorsOpen, setSpectatorsOpen] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [claimBridge, setClaimBridge] = useState<ChatPickBridge | null>(null);
  const [claimWave, setClaimWave] = useState<ChatClaimWave | null>(null);
  const [claimHoverCardId, setClaimHoverCardId] = useState<string | null>(null);
  const [editClaim, setEditClaim] = useState<ClaimEditRequest | null>(null);
  const claimWaveTimers = useRef<number[]>([]);
  const claimBridgeRef = useRef<ChatPickBridge | null>(null);
  claimBridgeRef.current = claimBridge;
  const [mutedIds, setMutedIds] = useState<string[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [soundMuted, setSoundMuted] = useState<boolean>(loadSoundMuted);
  const [soundVolume, setSoundVolume] = useState<number>(loadMasterVolume);
  const lastNonZeroVolumeRef = useRef<number>(loadMasterVolume() > 0 ? loadMasterVolume() : 0.8);
  const [chatSoundMuted, setChatSoundMuted] = useState<boolean>(loadChatSoundMuted);

  const currentMember = members.find((member) => member.id === currentPlayerId);
  const viewer: CodenamesViewer = useMemo(() => ({
    playerId: currentMember?.id ?? currentPlayerId,
    role: currentMember?.role ?? 'spectator',
    team: currentMember?.team ?? null,
    isHost: currentMember?.isHost ?? false,
  }), [currentMember, currentPlayerId]);

  const menuMember = members.find((member) => member.id === menuMemberId) ?? null;
  const openMemberMenu = (id: string, anchor: HTMLElement | null, point?: { x: number; y: number }) => {
    setMenuMemberId(id);
    setMenuAnchor(anchor);
    setMenuPoint(point ?? null);
  };


  const view = projectState(state, viewer);
  const demoMatchId = String(matchSeed);
  const lastPlayedCueSeq = useRef<number>(0);
  const lastUrgentSec = useRef<number>(-1);
  const seenPingIdsRef = useRef<Set<string>>(new Set());
  const prevEndTurnVotesRef = useRef<string[]>([]);
  const prevMessageCountRef = useRef<number>(0);
  const spectatorsTriggerRef = useRef<HTMLButtonElement>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const spectatorsRef = useRef<HTMLDivElement>(null);

  const activeOperativeIds = useMemo(
    () => members
      .filter((member) => member.team === state.activeTeam && member.role === 'operative' && member.connected)
      .map((member) => member.id),
    [members, state.activeTeam],
  );
  const activeOperativesRef = useRef<readonly string[]>(activeOperativeIds);
  activeOperativesRef.current = activeOperativeIds;

  const appendRoomJournal = (text: string) => {
    setRoomJournal((curr) => [
      { id: `room-${Date.now()}-${curr.length}`, ts: Date.now(), text },
      ...curr,
    ]);
  };

  useEffect(() => {
    const interval = window.setInterval(() => {
      const now = Date.now();
      setState((current) => expireTurn(current, {
        now,
        activeOperativeIds: activeOperativesRef.current,
      }));
    }, 150);

    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    preloadSounds();
  }, []);

  // Play cue sounds (including captain/host clue edit sounds & host dispute alert)
  useEffect(() => {
    if (!view.lastCue || view.lastCue.seq === lastPlayedCueSeq.current) {
      return;
    }
    lastPlayedCueSeq.current = view.lastCue.seq;
    playCueSound(view.lastCue.kind, soundMuted);
  }, [view.lastCue, soundMuted]);

  // Play soft tap when a teammate (not opponent) pings a card (50% quieter during clue phase)
  useEffect(() => {
    let hasTeammatePing = false;
    for (const event of view.recentPingEvents) {
      if (!seenPingIdsRef.current.has(event.id)) {
        seenPingIdsRef.current.add(event.id);
        if (!event.isOpponent && event.playerId !== currentPlayerId) {
          hasTeammatePing = true;
        }
      }
    }
    if (hasTeammatePing) {
      playCardPickSound(soundMuted, view.phase === 'clue' ? 0.5 : 1);
    }
  }, [view.recentPingEvents, view.phase, currentPlayerId, soundMuted]);

  // Play distinct vote sound when a teammate toggles end-turn vote
  useEffect(() => {
    const prev = prevEndTurnVotesRef.current;
    const curr = view.endTurnVotes;
    prevEndTurnVotesRef.current = curr;

    if (view.phase !== 'guess') {
      return;
    }
    const addedByOther = curr.some((id) => !prev.includes(id) && id !== currentPlayerId);
    const removedByOther = prev.some((id) => !curr.includes(id) && id !== currentPlayerId && curr.length > 0);
    if (addedByOther || removedByOther) {
      playEndTurnVoteSound(soundMuted);
    }
  }, [view.endTurnVotes, view.phase, currentPlayerId, soundMuted]);

  // Play soft incoming chat sound when chat window is closed
  useEffect(() => {
    const prevCount = prevMessageCountRef.current;
    prevMessageCountRef.current = messages.length;
    if (messages.length <= prevCount) {
      return;
    }
    const newest = messages[messages.length - 1];
    if (
      newest
      && newest.senderId !== currentPlayerId
      && !mutedIds.includes(newest.senderId ?? '')
      && settings.chatEnabled
      && !chatOpen
    ) {
      playChatReceiveSound(soundMuted || chatSoundMuted);
    }
  }, [messages, currentPlayerId, mutedIds, settings.chatEnabled, chatOpen, soundMuted, chatSoundMuted]);

  // Subtle tick during final 10 seconds when timer is active and running
  useEffect(() => {
    if (soundMuted || isTimerPaused(view.timer, view.phase)) {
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
  }, [view.timer, view.phase, soundMuted]);

  useEffect(() => {
    setErrorCode(null);
  }, [currentPlayerId, state.turn]);

  useEffect(() => {
    if (!members.some((member) => member.id === currentPlayerId)) {
      setCurrentPlayerId(members[0]?.id ?? '');
    }
  }, [currentPlayerId, members]);

  useEffect(() => {
    if (!settings.chatEnabled && chatOpen) {
      setChatOpen(false);
    }
    if (chatOpen) {
      setUnreadChatCount(0);
    }
  }, [settings.chatEnabled, chatOpen]);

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

  const handleAction = (action: CodenamesAction) => {
    try {
      const nextState = applyAction(state, viewer, action, {
        now: Date.now(),
        activeOperativeIds: activeOperativesRef.current,
      });
      setState(nextState);
      setErrorCode(null);
      if (action.type === 'ping_card' && viewer.team === state.activeTeam) {
        playCardPickSound(soundMuted, state.phase === 'clue' ? 0.5 : 1);
      } else if (action.type === 'end_turn') {
        playEndTurnVoteSound(soundMuted);
      }
      return true;
    } catch (error) {
      if (error instanceof CodenamesRuleError) {
        setErrorCode(error.code);
      } else {
        setErrorCode('ERR_INVALID_ACTION');
      }
      return false;
    }
  };

  const activePack = () => (useLongestWords ? LONGEST_PACK : DEFAULT_WORD_PACK);

  const handleNewGame = (
    overrideMode?: GameMode,
    overrideTimers?: TimerConfig,
  ) => {
    const nextSeed = nextRandomSeed();
    const mode = overrideMode ?? settings.mode;
    const timerConfig = overrideTimers ?? settings.timerConfig;
    setMatchSeed(nextSeed);
    setMembers((curr) => shuffleTeams(curr));
    setState(createDemoGame(nextSeed, activePack(), mode, timerConfig, state.recentNorms));
    setMessages((current) => current.filter((message) => message.kind !== 'claim'));
    setEditClaim(null);
    setErrorCode(null);
    playCueSound('game_reshuffled', soundMuted);
  };

  const handleReshuffleWords = () => {
    const nextSeed = nextRandomSeed();
    setMatchSeed(nextSeed);
    setState((current) => reshuffleWords(current, {
      packs: [activePack()],
      recentNorms: current.recentNorms,
      seed: nextSeed,
      now: Date.now(),
    }));
    setMessages((current) => current.filter((message) => message.kind !== 'claim'));
    setEditClaim(null);
    setErrorCode(null);
    setSettingsOpen(false);
  };

  const handleToggleLongest = () => {
    const next = !useLongestWords;
    setUseLongestWords(next);
    const nextSeed = nextRandomSeed();
    setMatchSeed(nextSeed);
    setState((current) => reshuffleWords(current, {
      packs: [next ? LONGEST_PACK : DEFAULT_WORD_PACK],
      recentNorms: current.recentNorms,
      seed: nextSeed,
      now: Date.now(),
    }));
    setErrorCode(null);
  };

  const handleRole = (memberId: string, role: RoomRole) => {
    const res = assignRole(members, memberId, role);
    if (!res.ok) {
      setAdminError(res.error ?? 'Не удалось сменить роль.');
      return;
    }
    setAdminError(null);
    setMembers(res.members);
    setMenuMemberId(null);
  };

  const handleFreeCaptain = (team: Team) => {
    const res = freeCaptainSlot(members, team);
    if (!res.ok) {
      setAdminError(res.error ?? 'Слот уже свободен.');
      return;
    }
    setAdminError(null);
    setMembers(res.members);
    setMenuMemberId(null);
  };

  const handleTeam = (memberId: string, team: Team) => {
    const res = assignTeam(members, memberId, team);
    if (!res.ok) {
      setAdminError(res.error ?? 'Не удалось сменить команду.');
      return;
    }
    setAdminError(null);
    setMembers(res.members);
    setMenuMemberId(null);
  };

  const handleRenameMember = (memberId: string, newName: string) => {
    const res = renameMember(members, memberId, newName);
    if (!res.ok) {
      setAdminError(res.error ?? 'Не удалось сменить никнейм.');
      return;
    }
    setAdminError(null);
    setMembers(res.members);
    if (res.oldName && res.newName) {
      appendRoomJournal(`Игрок «${res.oldName}» сменил ник на «${res.newName}».`);
    }
    setMenuMemberId(null);
  };

  const handleKick = () => {
    if (menuMemberId) {
      const target = members.find((m) => m.id === menuMemberId);
      setMembers((current) => removeMember(current, menuMemberId));
      if (target) {
        appendRoomJournal(`Хост исключил игрока ${target.name} из комнаты.`);
      }
    }
    setMenuMemberId(null);
  };

  const handleBan = () => {
    if (menuMemberId) {
      const target = members.find((member) => member.id === menuMemberId);
      if (target) {
        setBannedMembers((current) => [...current, target]);
        setMembers((current) => removeMember(current, menuMemberId));
        appendRoomJournal(`Хост забанил игрока ${target.name}.`);
      }
    }
    setMenuMemberId(null);
  };

  const handleUnban = (memberId: string) => {
    const target = bannedMembers.find((member) => member.id === memberId);
    setBannedMembers((current) => current.filter((member) => member.id !== memberId));
    if (target) {
      setMembers((current) => [...current, { ...target, role: 'spectator', team: null }]);
      appendRoomJournal(`Хост разбанил игрока ${target.name}.`);
    }
  };

  const handleTransferHost = (memberId: string) => {
    const target = members.find((m) => m.id === memberId);
    setMembers((current) => transferHost(current, memberId));
    if (target) {
      appendRoomJournal(`Права хоста переданы игроку ${target.name}.`);
    }
    setMenuMemberId(null);
    setSettingsOpen(false);
  };

  const handleUpdateSettings = (patch: Partial<RoomSettings>) => {
    if (patch.rolesLocked !== undefined && patch.rolesLocked !== settings.rolesLocked) {
      appendRoomJournal(
        patch.rolesLocked ? 'Хост заблокировал переходы по слотам.' : 'Хост разблокировал переходы по слотам.',
      );
    }
    if (patch.chatEnabled !== undefined && patch.chatEnabled !== settings.chatEnabled) {
      appendRoomJournal(
        patch.chatEnabled ? 'Хост включил текстовый чат в комнате.' : 'Хост отключил текстовый чат в комнате.',
      );
    }
    setSettings((current) => ({ ...current, ...patch }));
  };

  const handleChangeMode = (mode: GameMode) => {
    setSettings((curr) => ({ ...curr, mode }));
    handleNewGame(mode, settings.timerConfig);
  };

  const handleApplyTimerConfig = (timerConfig: TimerConfig) => {
    setSettings((curr) => ({ ...curr, timerConfig }));
    handleNewGame(settings.mode, timerConfig);
    setSettingsOpen(false);
  };

  const handleSendMessage = (rawText: string) => {
    if (!settings.chatEnabled) {
      return;
    }
    const text = sanitizeUserText(rawText, CHAT_MESSAGE_MAX_LENGTH);
    if (!text) {
      return;
    }

    setMessages((current) => {
      const now = Date.now();
      const seq = (current[current.length - 1]?.seq ?? 0) + 1;
      return [
        ...current,
        {
          kind: 'text',
          id: `local-${now}-${seq}`,
          seq,
          ts: now,
          senderId: currentPlayerId,
          senderName: currentMember?.name ?? 'Вы',
          teamAtSend: currentMember?.team ?? 'spectator',
          text,
        },
      ];
    });
    if (!chatOpen) {
      setUnreadChatCount((curr) => curr + 1);
    }
    playChatSendSound(soundMuted || chatSoundMuted);
  };

  const handleMute = (memberId: string) => {
    setMutedIds((current) => (current.includes(memberId) ? current : [...current, memberId]));
  };

  const handleUnmute = (memberId: string) => {
    setMutedIds((current) => current.filter((id) => id !== memberId));
  };

  const handleToggleSound = () => {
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
  };

  const handleVolumeChange = (nextPct: number) => {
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
  };

  const handleToggleChatSound = () => {
    setChatSoundMuted((curr) => {
      const next = !curr;
      saveChatSoundMuted(next);
      return next;
    });
  };

  const handlePlayerColorChange = (playerId: string, color: string) => {
    setMembers((curr) => curr.map((member) => (
      member.id === playerId ? { ...member, color } : member
    )));
  };

  const visibleMessages = messages.filter((message) => (
    !message.senderId || !mutedIds.includes(message.senderId)
  ));

  const combinedJournal = useMemo<RoomJournalItem[]>(() => {
    const coreItems: RoomJournalItem[] = view.journal.map((entry) => ({
      id: `core-${entry.id}`,
      ts: entry.ts,
      text: formatCoreJournalEntry(entry),
    }));
    return [...coreItems, ...roomJournal].sort((a, b) => b.ts - a.ts);
  }, [view.journal, roomJournal]);

  const viewerIsHost = currentMember?.isHost ?? false;
  const viewerIsCaptain = currentMember?.role === 'captain';
  const hasSentThisTurn = useMemo(() => messages.some((message) => (
    message.kind === 'claim'
    && message.matchId === demoMatchId
    && message.turn === state.turn
    && message.senderId === currentPlayerId
  )), [currentPlayerId, demoMatchId, messages, state.turn]);

  const claimCommand = useMemo<ChatSlashCommand>(() => ({
    name: 'claim',
    description: 'Отметить слова по порядку',
    priority: 100,
    argMode: 'ordered-tokens',
    maxTokens: 10,
    isAvailable: () => Boolean(
      viewer.role === 'operative'
      && (view.phase === 'clue' || view.phase === 'guess'),
    ),
    getSuggestions: (query: string, selectedIds: readonly string[]): SlashTokenSuggestion[] => (
      sortSlashSuggestions(
        query,
        view.cards
          .filter((card) => !card.revealed && !selectedIds.includes(card.id))
          .map((card) => ({
            id: card.id,
            label: card.text.raw,
            searchText: normalizeSlashText(card.text.raw),
          })),
      )
    ),
    canSubmit: ({ messageId }) => canSubmitClaim({
      phase: view.phase,
      activeTeam: view.activeTeam,
      viewerTeam: viewer.team,
      hasSentClaim: hasSentThisTurn,
      editing: Boolean(messageId),
    }),
    submitHint: ({ messageId }) => claimSubmitHint({
      phase: view.phase,
      activeTeam: view.activeTeam,
      viewerTeam: viewer.team,
      hasSentClaim: hasSentThisTurn,
      editing: Boolean(messageId),
    }),
    onExecute: ({ tokenIds, messageId }) => {
      if (tokenIds.length === 0) {
        return;
      }
      const items = tokenIds
        .map((cardId) => {
          const card = view.cards.find((candidate) => candidate.id === cardId);
          return card ? { cardId, word: card.text.raw } : null;
        })
        .filter((item): item is { cardId: string; word: string } => item !== null);
      if (items.length === 0) {
        return;
      }
      if (messageId) {
        setMessages((current) => current.map((message) => (
          message.id === messageId && message.kind === 'claim'
            ? { ...message, items }
            : message
        )));
        setEditClaim(null);
        return;
      }
      const now = Date.now();
      setMessages((current) => {
        const seq = (current[current.length - 1]?.seq ?? 0) + 1;
        return [...current, {
          kind: 'claim',
          id: `local-claim-${now}-${seq}`,
          seq,
          ts: now,
          senderId: currentPlayerId,
          senderName: currentMember?.name ?? 'Вы',
          teamAtSend: currentMember?.team ?? 'spectator',
          gameId: 'cluekeys',
          matchId: demoMatchId,
          turn: state.turn,
          items,
        }];
      });
      if (!chatOpen) {
        setUnreadChatCount((count) => count + 1);
      }
      setEditClaim(null);
    },
  }), [chatOpen, currentMember?.name, currentMember?.team, currentPlayerId, demoMatchId, hasSentThisTurn, state.turn, view, viewer.role, viewer.team]);

  const getClaimRevealed = useCallback((
    _message: ChatClaimMessage,
    item: { cardId: string },
  ): boolean => {
    const card = view.cards.find((candidate) => candidate.id === item.cardId);
    return card?.revealed ?? false;
  }, [view]);

  const getClaimChipTone = useCallback((
    message: ChatClaimMessage,
    item: { cardId: string },
  ): ClaimChipTone => {
    const card = view.cards.find((candidate) => candidate.id === item.cardId);
    return resolveClaimChipTone({
      sameMatch: message.matchId === demoMatchId,
      cardExists: Boolean(card),
      isCaptain: viewer.role === 'captain',
      cardRole: card?.role ?? null,
      revealed: card?.revealed ?? false,
    });
  }, [demoMatchId, view, viewer.role]);

  const stopClaimWave = useCallback(() => {
    for (const timer of claimWaveTimers.current) {
      window.clearTimeout(timer);
    }
    claimWaveTimers.current = [];
    setClaimWave(null);
  }, []);

  const startClaimWave = useCallback((message: ChatClaimMessage) => {
    if (message.matchId !== demoMatchId) {
      return;
    }
    stopClaimWave();
    const cardIds = message.items.map((item) => item.cardId);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setClaimWave({ messageId: message.id, cardIds, activeStep: cardIds.length - 1 });
      claimWaveTimers.current.push(window.setTimeout(stopClaimWave, 2_000));
      return;
    }
    cardIds.forEach((_, index) => {
      claimWaveTimers.current.push(window.setTimeout(() => {
        setClaimWave({ messageId: message.id, cardIds, activeStep: index });
      }, index * 140));
    });
    claimWaveTimers.current.push(window.setTimeout(
      stopClaimWave,
      cardIds.length * 140 + 1_800,
    ));
  }, [demoMatchId, stopClaimWave]);

  useEffect(() => {
    stopClaimWave();
  }, [matchSeed, state.turn, stopClaimWave]);

  useEffect(() => {
    claimBridgeRef.current?.clearDraft();
    setEditClaim(null);
  }, [matchSeed]);

  useEffect(() => {
    if (!editClaim) {
      return;
    }
    const exists = messages.some((message) => message.id === editClaim.messageId);
    if (!exists) {
      setEditClaim(null);
    }
  }, [editClaim, messages]);

  const handleClaimMessageClick = useCallback((message: ChatClaimMessage) => {
    if (message.matchId !== demoMatchId) {
      return;
    }
    startClaimWave(message);
  }, [demoMatchId, startClaimWave]);

  const canEditClaim = useCallback((message: ChatClaimMessage) => canEditClaimWindow({
    isSelf: message.senderId === currentPlayerId,
    sameMatch: message.matchId === demoMatchId,
    sameTurn: message.turn === state.turn,
    isOperative: currentMember?.role === 'operative',
    phase: view.phase,
    activeTeam: view.activeTeam,
    viewerTeam: currentMember?.team,
  }), [currentMember?.role, currentMember?.team, currentPlayerId, demoMatchId, state.turn, view.activeTeam, view.phase]);

  const handleEditClaim = useCallback((message: ChatClaimMessage) => {
    setEditClaim({ messageId: message.id, items: message.items, nonce: Date.now() });
  }, []);

  const handleLocalClear = useCallback(() => {
    setUnreadChatCount(0);
  }, []);

  useEffect(() => {
    if (!editClaim) {
      return;
    }
    const message = messages.find((entry) => entry.id === editClaim.messageId);
    const stillValid = Boolean(
      message
      && message.kind === 'claim'
      && view.phase === 'clue'
      && view.activeTeam === currentMember?.team
      && state.turn === message.turn
      && demoMatchId === message.matchId,
    );
    if (!stillValid) {
      setEditClaim(null);
      claimBridgeRef.current?.clearDraft();
    }
  }, [currentMember?.team, demoMatchId, editClaim, messages, state.turn, view.activeTeam, view.phase]);

  useEffect(() => () => {
    for (const timer of claimWaveTimers.current) {
      window.clearTimeout(timer);
    }
    claimWaveTimers.current = [];
  }, []);

  useEffect(() => {
    if (!claimBridge) {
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

  const fullClearCommand = useMemo<ChatSlashCommand>(() => ({
    name: 'fullclear',
    description: 'Очистить чат для всех',
    priority: 20,
    argMode: 'none',
    isAvailable: () => viewerIsHost,
    onExecute: () => {
      const now = Date.now();
      const seq = (messages[messages.length - 1]?.seq ?? 0) + 2;
      setMessages([{
        kind: 'system',
        id: `local-clear-${now}`,
        seq,
        ts: now,
        senderId: null,
        senderName: currentMember?.name ?? 'Хост',
        teamAtSend: 'spectator',
        code: 'CHAT_CLEARED_BY_HOST',
      }]);
      setUnreadChatCount(0);
    },
  }), [currentMember?.name, messages, viewerIsHost]);

  const slashCommands = useMemo(() => [claimCommand, fullClearCommand], [claimCommand, fullClearCommand]);
  const spectators = useMemo(
    () => members.filter((member) => member.role === 'spectator'),
    [members],
  );

  return (
    <div className="demo-room ui-canvas">
      <header className="demo-topbar">
        <div className="demo-topbar__left">
          <strong className="demo-topbar__brand">КОДИК</strong>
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
            className={`demo-topbar__admin ui-button${adminOpen ? ' is-active' : ''}`}
            type="button"
            aria-expanded={adminOpen}
            aria-controls="demo-admin"
            aria-label="Открыть демо-панель"
            onClick={() => {
              setAdminError(null);
              setAdminOpen(true);
            }}
          >
            <DemoIcon />
            <span>Демо</span>
          </button>
        </div>

        <div className="demo-topbar__center">
          <Tooltip content={view.mode === 'advanced' ? 'Режим Advanced' : 'Режим Casual'}>
            <div className="demo-topbar__pill ui-chip">
              <span className={`demo-topbar__pill-mode demo-topbar__pill-mode--${view.mode}`}>
                {view.mode === 'advanced' ? 'ADVANCED' : 'CASUAL'}
              </span>
              <span className="demo-topbar__pill-sep" aria-hidden="true">·</span>
              <span className="demo-topbar__pill-code">{(_props.roomCode ?? 'DEMO').toUpperCase()}</span>
            </div>
          </Tooltip>
        </div>

        <div className="demo-topbar__right">
          <div className="demo-spectators-wrap" ref={spectatorsRef}>
            <Tooltip content="Зрители">
              <button
                ref={spectatorsTriggerRef}
                className={`demo-topbar__admin ui-button${spectatorsOpen ? ' is-active is-open' : ''}`}
                type="button"
                aria-expanded={spectatorsOpen}
                aria-controls="room-spectators-popover"
                aria-label={`Зрители: ${spectators.length}`}
                onClick={() => setSpectatorsOpen((curr) => !curr)}
              >
                <EyeIcon />
                <span>{spectators.length}</span>
              </button>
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
                <Tooltip content={viewer.role === 'spectator' ? 'Вы уже в зрителях' : 'Перейти в зрители (покинуть команду)'}>
                  <button
                    className="demo-popover-icon-btn"
                    type="button"
                    disabled={viewer.role === 'spectator'}
                    aria-label="Перейти в зрители"
                    onClick={() => {
                      handleRole(currentPlayerId, 'spectator');
                    }}
                  >
                    <EnterSpectatorsIcon />
                  </button>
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
                        className={`demo-spectators-popover__item${spec.id === currentPlayerId ? ' is-self' : ''}`}
                        onClick={(event) => {
                          openMemberMenu(spec.id, spectatorsTriggerRef.current, { x: event.clientX, y: event.clientY });
                          setSpectatorsOpen(false);
                        }}
                      >
                        <span className={`demo-spectator-dot${spec.connected ? ' is-online' : ''}`} />
                        <span>{spec.name}{spec.id === currentPlayerId ? ' (вы)' : ''}</span>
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
              <button
                ref={settingsTriggerRef}
                className={`demo-topbar__icon-button ui-button ui-button--icon${settingsOpen ? ' is-active is-open' : ''}`}
                type="button"
                aria-expanded={viewerIsHost ? undefined : settingsOpen}
                aria-controls={viewerIsHost ? undefined : 'room-info-popover'}
                onClick={() => setSettingsOpen((curr) => !curr)}
                aria-label={viewerIsHost ? 'Настройки комнаты' : 'Параметры комнаты'}
              >
                {viewerIsHost ? <SettingsIcon /> : <RoomInfoIcon />}
              </button>
            </Tooltip>
            {!viewerIsHost && (
              <RoomInfoPopover
                open={settingsOpen}
                anchor={settingsTriggerRef.current}
                settings={settings}
                members={members}
                currentPlayerId={currentPlayerId}
                onClose={() => setSettingsOpen(false)}
              />
            )}
          </div>
          <SoundPopover
            muted={soundMuted}
            volume={soundVolume}
            onToggleMute={handleToggleSound}
            onVolumeChange={handleVolumeChange}
          />
          <Tooltip content={!settings.chatEnabled ? 'Чат отключён хостом комнаты' : chatOpen ? 'Скрыть чат' : 'Открыть чат'}>
            <button
              className={`demo-topbar__icon-button ui-button ui-button--icon${chatOpen && settings.chatEnabled ? ' is-active' : ''}`}
              type="button"
              disabled={!settings.chatEnabled}
              aria-expanded={chatOpen && settings.chatEnabled}
              aria-controls="room-chat"
              aria-label={!settings.chatEnabled ? 'Чат отключён хостом' : chatOpen ? 'Скрыть чат' : 'Открыть чат'}
              onClick={() => setChatOpen((current) => !current)}
            >
              <ChatIcon />
              {settings.chatEnabled && !chatOpen && unreadChatCount > 0 && (
                <span className="demo-topbar__badge ui-chip" aria-label={`Непрочитанных сообщений: ${unreadChatCount}`}>
                  {unreadChatCount > 9 ? '9+' : unreadChatCount}
                </span>
              )}
            </button>
          </Tooltip>
          <span className="demo-topbar__account-divider" aria-hidden="true" />
          <AccountMenu />
        </div>
      </header>

      <div className="tabletop-game">
        <div className="demo-game-area">
          <Suspense fallback={<div className="game-loading">Загружаем игровой стол…</div>}>
            <CodenamesArena
              key={matchSeed}
              gameId={matchSeed}
              view={view}
              viewer={viewer}
              players={members}
              onPlayerClick={openMemberMenu}
              onPlayerColorChange={handlePlayerColorChange}
              errorCode={errorCode}
              rolesLocked={settings.rolesLocked}
              hostActions={viewerIsHost ? (
                <HostTableActions
                  rolesLocked={settings.rolesLocked}
                  onToggleLock={() => handleUpdateSettings({ rolesLocked: !settings.rolesLocked })}
                  onReshuffleWords={handleReshuffleWords}
                  onNewGame={() => handleNewGame()}
                />
              ) : undefined}
              onJoinSlot={(team, role) => {
                setMembers((curr) => assignRole(
                  assignTeam(curr, currentPlayerId, team).members,
                  currentPlayerId,
                  role,
                ).members);
              }}
              onAction={handleAction}
              claimPick={claimBridge}
              claimWave={claimWave}
              externalHoveredCardId={claimHoverCardId}
            />
          </Suspense>
        </div>
      </div>

      {settings.chatEnabled && chatOpen && (
        <ChatWindow
          messages={visibleMessages}
          members={members}
          mutedIds={mutedIds}
          currentPlayerId={currentPlayerId}
          soundMuted={chatSoundMuted}
          onToggleSound={handleToggleChatSound}
          onSend={handleSendMessage}
          onMute={handleMute}
          onUnmute={handleUnmute}
          onClose={() => setChatOpen(false)}
          slashCommands={slashCommands}
          onPickStateChange={setClaimBridge}
          getClaimChipTone={getClaimChipTone}
          onClaimMessageClick={handleClaimMessageClick}
          canEditClaim={canEditClaim}
          onEditClaim={handleEditClaim}
          getClaimRevealed={getClaimRevealed}
          claimWave={claimWave}
          claimTurn={state.turn}
          ClaimContent={ClaimDotsLazy}
          editClaim={editClaim}
          onHoverClaimCard={setClaimHoverCardId}
          clearStorageKey="tt-chat:demo"
          onLocalClear={handleLocalClear}
        />
      )}

      {adminOpen && (
        <AdminPanel
          members={members}
          currentPlayerId={currentPlayerId}
          useLongestWords={useLongestWords}
          actionError={adminError}
          onWatch={setCurrentPlayerId}
          onToggleLongest={handleToggleLongest}
          onAddRandom={() => setMembers((curr) => addRandomMember(curr))}
          onRemoveRandom={() => setMembers((curr) => removeRandomMember(curr))}
          onRole={handleRole}
          onFreeCaptain={handleFreeCaptain}
          onTeam={handleTeam}
          onTransferHost={handleTransferHost}
          onClose={() => setAdminOpen(false)}
        />
      )}

      {viewerIsHost && settingsOpen && (
        <HostSettings
          settings={settings}
          viewerIsHost={viewerIsHost}
          members={members}
          bannedMembers={bannedMembers}
          journalEntries={viewerIsHost ? combinedJournal : []}
          currentPlayerId={currentPlayerId}
          onChangeSettings={handleUpdateSettings}
          onChangeMode={handleChangeMode}
          onApplyTimerConfig={handleApplyTimerConfig}
          onReshuffleWords={handleReshuffleWords}
          onNewGame={() => {
            handleNewGame();
            setSettingsOpen(false);
          }}
          onTransferHost={handleTransferHost}
          onUnban={handleUnban}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {menuMember && (
        <MemberMenu
          member={menuMember}
          members={members}
          isSelf={menuMember.id === currentPlayerId}
          viewerIsHost={viewerIsHost}
          rolesLocked={settings.rolesLocked}
          anchor={menuAnchor}
          point={menuPoint}
          chatEnabled={settings.chatEnabled}
          muted={mutedIds.includes(menuMember.id)}
          onToggleMute={() => (
            mutedIds.includes(menuMember.id) ? handleUnmute(menuMember.id) : handleMute(menuMember.id)
          )}
          onTransferHost={() => handleTransferHost(menuMember.id)}
          onClose={() => setMenuMemberId(null)}
          onRole={(role) => handleRole(menuMember.id, role)}
          onTeam={(team) => handleTeam(menuMember.id, team)}
          onRename={(newName) => handleRenameMember(menuMember.id, newName)}
          onWatch={() => {
            setCurrentPlayerId(menuMember.id);
            setMenuMemberId(null);
          }}
          onKick={handleKick}
          onBan={handleBan}
        />
      )}

      {rulesOpen && <RulesModal mode={view.mode} onClose={() => setRulesOpen(false)} />}
    </div>
  );
}

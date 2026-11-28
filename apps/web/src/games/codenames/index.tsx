import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';

import {
  applyAction,
  CodenamesRuleError,
  createGame,
  DEFAULT_TIMER_CONFIG,
  DEFAULT_WORDS,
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
  HyphenatedText,
  Team,
  TimerConfig,
} from '@tabletop/game-codenames/core';

import { CHAT_MESSAGE_MAX_LENGTH, sanitizeUserText } from '../../lib/userText';
import { AdminPanel } from './AdminPanel';
import { ChatWindow } from './ChatWindow';
import { HostSettings } from './HostSettings';
import { MemberMenu } from './MemberMenu';
import { DisputesModal, JournalModal, RulesModal } from './RoomModals';
import {
  ChatIcon,
  DemoIcon,
  EyeIcon,
  JournalIcon,
  RulesIcon,
  SettingsIcon,
  SoundOffIcon,
  SoundOnIcon,
} from './icons';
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
import type { ChatMessage, RoomJournalItem, RoomMember, RoomRole, RoomSettings } from './lobby';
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

const LONGEST_WORDS = [...DEFAULT_WORDS]
  .sort((a, b) => b.raw.length - a.raw.length || a.raw.localeCompare(b.raw, 'ru'))
  .slice(0, 25);

interface CodenamesDemoProps {
  roomCode?: string;
}

const INITIAL_SETTINGS: RoomSettings = {
  mode: 'casual',
  timerConfig: DEFAULT_TIMER_CONFIG,
  rolesLocked: false,
  chatEnabled: true,
};

function createDemoGame(seed: number, words: readonly HyphenatedText[], mode: GameMode, timerConfig: TimerConfig) {
  return createGame({
    words: [...words],
    seed,
    now: Date.now(),
    mode,
    timerConfig,
    noRandomGuess: true,
  });
}

export default function CodenamesDemo(_props: CodenamesDemoProps) {
  const [currentPlayerId, setCurrentPlayerId] = useState('maxim');
  const [matchSeed, setMatchSeed] = useState(20261127);
  const [useLongestWords, setUseLongestWords] = useState(false);
  const [settings, setSettings] = useState<RoomSettings>(INITIAL_SETTINGS);
  const [state, setState] = useState(() =>
    createDemoGame(20261127, DEFAULT_WORDS, INITIAL_SETTINGS.mode, INITIAL_SETTINGS.timerConfig),
  );
  const [errorCode, setErrorCode] = useState<CodenamesErrorCode | null>(null);
  const [members, setMembers] = useState<RoomMember[]>(INITIAL_MEMBERS);
  const [bannedMembers, setBannedMembers] = useState<RoomMember[]>([]);
  const [roomJournal, setRoomJournal] = useState<RoomJournalItem[]>([]);
  const [adminError, setAdminError] = useState<string | null>(null);

  const [menuMemberId, setMenuMemberId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const [disputesOpen, setDisputesOpen] = useState(false);
  const [spectatorsOpen, setSpectatorsOpen] = useState(false);
  const [disputeSecLeft, setDisputeSecLeft] = useState(0);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mutedIds, setMutedIds] = useState<string[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [soundMuted, setSoundMuted] = useState<boolean>(loadSoundMuted);
  const [soundVolume, setSoundVolume] = useState<number>(loadMasterVolume);
  const [soundPopoverOpen, setSoundPopoverOpen] = useState(false);
  const [chatSoundMuted, setChatSoundMuted] = useState<boolean>(loadChatSoundMuted);

  const currentMember = members.find((member) => member.id === currentPlayerId);
  const viewer: CodenamesViewer = useMemo(() => ({
    playerId: currentMember?.id ?? currentPlayerId,
    role: currentMember?.role ?? 'spectator',
    team: currentMember?.team ?? null,
    isHost: currentMember?.isHost ?? false,
  }), [currentMember, currentPlayerId]);

  const menuMember = members.find((member) => member.id === menuMemberId) ?? null;
  const view = projectState(state, viewer);
  const lastPlayedCueSeq = useRef<number>(0);
  const lastUrgentSec = useRef<number>(-1);
  const lastAutoOpenedDisputeId = useRef<number | null>(null);
  const seenPingIdsRef = useRef<Set<string>>(new Set());
  const prevEndTurnVotesRef = useRef<string[]>([]);
  const prevMessageCountRef = useRef<number>(0);
  const spectatorsRef = useRef<HTMLDivElement>(null);
  const soundPopoverRef = useRef<HTMLDivElement>(null);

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
      && newest.authorId !== currentPlayerId
      && !mutedIds.includes(newest.authorId)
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

  // Auto-open dispute dialog for Host when a dispute appears; close when resolved or auto-rejected (30s)
  useEffect(() => {
    if (viewer.isHost && view.activeDispute) {
      if (lastAutoOpenedDisputeId.current !== view.activeDispute.id) {
        lastAutoOpenedDisputeId.current = view.activeDispute.id;
        setDisputesOpen(true);
      }
    } else if (!view.activeDispute && disputesOpen) {
      setDisputesOpen(false);
    }
  }, [viewer.isHost, view.activeDispute, disputesOpen]);

  useEffect(() => {
    if (view.disputeExpiresAt === null) {
      setDisputeSecLeft(0);
      return;
    }
    const update = () => {
      setDisputeSecLeft(Math.max(0, Math.ceil(((view.disputeExpiresAt ?? 0) - Date.now()) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [view.disputeExpiresAt]);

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

  useEffect(() => {
    if (!soundPopoverOpen) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (soundPopoverRef.current && !soundPopoverRef.current.contains(event.target as Node)) {
        setSoundPopoverOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSoundPopoverOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [soundPopoverOpen]);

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

  const activeWords = () => (useLongestWords ? LONGEST_WORDS : DEFAULT_WORDS);

  const handleNewGame = (overrideMode?: GameMode, overrideTimers?: TimerConfig) => {
    const nextSeed = matchSeed + 1;
    const mode = overrideMode ?? settings.mode;
    const timerConfig = overrideTimers ?? settings.timerConfig;
    setMatchSeed(nextSeed);
    setMembers((curr) => shuffleTeams(curr));
    setState(createDemoGame(nextSeed, activeWords(), mode, timerConfig));
    setErrorCode(null);
    setDisputesOpen(false);
    playCueSound('game_reshuffled', soundMuted);
  };

  const handleReshuffleWords = () => {
    const nextSeed = matchSeed + 1;
    setMatchSeed(nextSeed);
    setState((current) => reshuffleWords(current, {
      words: [...activeWords()],
      seed: nextSeed,
      now: Date.now(),
    }));
    setErrorCode(null);
    setSettingsOpen(false);
  };

  const handleToggleLongest = () => {
    const next = !useLongestWords;
    setUseLongestWords(next);
    const nextSeed = matchSeed + 1;
    setMatchSeed(nextSeed);
    setState((current) => reshuffleWords(current, {
      words: [...(next ? LONGEST_WORDS : DEFAULT_WORDS)],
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
    setSettingsOpen(false);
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

    setMessages((current) => [
      ...current,
      { id: Date.now() + current.length, authorId: currentPlayerId, text, ts: Date.now() },
    ]);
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
    setSoundMuted((curr) => {
      const next = !curr;
      saveSoundMuted(next);
      return next;
    });
  };

  const handleVolumeChange = (nextPct: number) => {
    const nextVol = Math.max(0, Math.min(1, nextPct / 100));
    setSoundVolume(nextVol);
    saveMasterVolume(nextVol);
    if (nextVol > 0 && soundMuted) {
      setSoundMuted(false);
      saveSoundMuted(false);
    } else if (nextVol === 0 && !soundMuted) {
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

  const visibleMessages = messages.filter((message) => !mutedIds.includes(message.authorId));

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
  const spectators = useMemo(
    () => members.filter((member) => member.role === 'spectator'),
    [members],
  );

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
          <button
            className={`demo-topbar__admin${adminOpen ? ' is-active' : ''}`}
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
          <span
            className={`demo-topbar__mode demo-topbar__mode--${view.mode}`}
            title={view.mode === 'advanced' ? 'Режим Advanced' : 'Режим Casual'}
          >
            {view.mode === 'advanced' ? 'ADVANCED' : 'CASUAL'}
          </span>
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
              aria-label={`Зрители в лобби: ${spectators.length}`}
              title="Зрители в лобби"
              onClick={() => setSpectatorsOpen((curr) => !curr)}
            >
              <EyeIcon />
              <span>{spectators.length}</span>
            </button>
            {spectatorsOpen && (
              <div className="demo-spectators-popover" role="dialog" aria-label="Список зрителей">
                <header className="demo-spectators-popover__header">
                  <strong>Зрители в лобби</strong>
                  <span>{spectators.length}</span>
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
                          onClick={() => {
                            setMenuMemberId(spec.id);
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
              </div>
            )}
          </div>
          <button
            className={`demo-topbar__icon-button${settingsOpen ? ' is-active' : ''}`}
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Настройки комнаты"
            title="Настройки комнаты"
          >
            <SettingsIcon />
          </button>
          <div className="demo-sound-wrap" ref={soundPopoverRef}>
            <button
              className={`demo-topbar__icon-button${soundMuted || soundVolume === 0 ? '' : ' is-active'}${soundPopoverOpen ? ' is-open' : ''}`}
              type="button"
              aria-expanded={soundPopoverOpen}
              aria-label="Громкость и звук"
              title={soundMuted || soundVolume === 0 ? 'Звук выключен' : `Громкость: ${Math.round(soundVolume * 100)}%`}
              onClick={() => setSoundPopoverOpen((curr) => !curr)}
            >
              {soundMuted || soundVolume === 0 ? <SoundOffIcon /> : <SoundOnIcon />}
            </button>
            {soundPopoverOpen && (
              <div className="demo-sound-popover" role="dialog" aria-label="Настройка громкости">
                <header className="demo-sound-popover__header">
                  <strong>Громкость</strong>
                  <span>{soundMuted || soundVolume === 0 ? 'Выкл' : `${Math.round(soundVolume * 100)}%`}</span>
                </header>
                <div className="demo-sound-popover__row">
                  <input
                    className="demo-sound-popover__slider"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={soundMuted ? 0 : Math.round(soundVolume * 100)}
                    onChange={(event) => handleVolumeChange(Number(event.target.value))}
                    aria-label="Общая громкость"
                  />
                </div>
                <button
                  className="demo-sound-popover__mute"
                  type="button"
                  onClick={handleToggleSound}
                >
                  {soundMuted || soundVolume === 0 ? 'Включить звук' : 'Выключить звук (Mute)'}
                </button>
              </div>
            )}
          </div>
          <button
            className={`demo-topbar__icon-button${chatOpen && settings.chatEnabled ? ' is-active' : ''}`}
            type="button"
            disabled={!settings.chatEnabled}
            aria-expanded={chatOpen && settings.chatEnabled}
            aria-controls="room-chat"
            aria-label={
              !settings.chatEnabled
                ? 'Чат отключён хостом'
                : chatOpen
                  ? 'Скрыть чат'
                  : 'Открыть чат'
            }
            title={!settings.chatEnabled ? 'Чат отключён хостом комнаты' : chatOpen ? 'Скрыть чат' : 'Открыть чат'}
            onClick={() => setChatOpen((current) => !current)}
          >
            <ChatIcon />
            {settings.chatEnabled && !chatOpen && unreadChatCount > 0 && (
              <span className="demo-topbar__badge" aria-label={`Непрочитанных сообщений: ${unreadChatCount}`}>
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
              key={matchSeed}
              gameId={matchSeed}
              view={view}
              viewer={viewer}
              players={members}
              onPlayerClick={setMenuMemberId}
              onPlayerColorChange={handlePlayerColorChange}
              onOpenDisputes={() => setDisputesOpen(true)}
              errorCode={errorCode}
              onAction={handleAction}
              onRestart={() => handleNewGame()}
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
          chatSoundMuted={chatSoundMuted}
          onToggleChatSound={handleToggleChatSound}
          onSend={handleSendMessage}
          onMute={handleMute}
          onUnmute={handleUnmute}
          onClose={() => setChatOpen(false)}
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

      {settingsOpen && (
        <HostSettings
          settings={settings}
          noRandomGuess={view.noRandomGuess}
          viewerIsHost={viewerIsHost}
          viewerIsCaptain={viewerIsCaptain}
          members={members}
          bannedMembers={bannedMembers}
          currentPlayerId={currentPlayerId}
          onChangeSettings={handleUpdateSettings}
          onChangeMode={handleChangeMode}
          onToggleNoRandomGuess={() => handleAction({ type: 'toggle_no_random_guess' })}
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
          onClose={() => setMenuMemberId(null)}
          onRole={(role) => handleRole(menuMember.id, role)}
          onFreeCaptain={handleFreeCaptain}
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

      {rulesOpen && <RulesModal onClose={() => setRulesOpen(false)} />}
      {journalOpen && <JournalModal entries={combinedJournal} onClose={() => setJournalOpen(false)} />}
      {disputesOpen && viewerIsHost && (
        <DisputesModal
          activeDispute={view.activeDispute}
          disputes={view.disputes}
          onResolve={(disputeId, uphold) => handleAction({ type: 'resolve_dispute', disputeId, uphold })}
          onClose={() => setDisputesOpen(false)}
        />
      )}
    </div>
  );
}

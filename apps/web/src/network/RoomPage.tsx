import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { DEFAULT_TIMER_CONFIG, normalizeBoardLayout } from '@tabletop/game-codenames/core';
import type {
  BoardLayoutConfig,
  CodenamesAction,
  CodenamesView,
  CodenamesViewer,
  GameMode,
  Team,
  TimerConfig,
} from '@tabletop/game-codenames/core';
import type { PublicProfile } from '@tabletop/shared';

import { normalizeSlashText, sortSlashSuggestions } from '../chat/slash';
import type {
  ChatClaimMessage,
  ChatClaimWave,
  ChatPickBridge,
  ChatSlashCommand,
  ClaimChipTone,
  ClaimEditRequest,
  SlashTokenSuggestion,
} from '../chat/types';
import { ClaimDotsLazy } from '../games/codenames/ClaimDotsLazy';
import { canEditClaimWindow, canSubmitClaim, claimSubmitHint, resolveClaimChipTone } from '../games/codenames/claim';
import { DictionaryPopover } from '../games/codenames/DictionaryPopover';
import { CodenamesGameSettingsTab, CodenamesRoomInfoGameSection } from '../games/codenames/GameSettingsTab';
import { HostTableActions } from '../games/codenames/HostTableActions';
import { RulesModal } from '../games/codenames/RoomModals';
import { UiMenu } from '../components/UiMenu';
import { Tooltip, UiButton, UiInput, UiModeBadge } from '../components/ui';
import { UiCrownIcon, UiEyeIcon, UiOperativeIcon, UiTeamDot } from '../components/UiIcons';
import { useCodenamesAudio } from '../games/codenames/useCodenamesAudio';
import { playCardPickSound, playUiSound } from '../games/codenames/sound';
import {
  formatCoreJournalEntry,
  type RoomJournalItem,
  type RoomMember,
  type RoomRole,
} from '../games/codenames/lobby';
import { RoomShell, toRoomMember } from './RoomShell';
import type { RoomShellSoundState } from './RoomShell';
import { useRoom } from './useRoom';
import type { RoomState } from './useRoom';
import { useSession } from './useSession';
import { Lobby } from './Lobby';

const CodenamesArena = lazy(() => import('@tabletop/game-codenames').then((module) => ({
  default: module.CodenamesArena,
})));

const HatRoomView = lazy(() => import('../games/hat').then((module) => ({
  default: module.HatRoomView,
})));

const CLAIM_WAVE_STAGGER_MS = 140;
const CLAIM_WAVE_HOLD_MS = 1_800;

function CodenamesMemberGameMenu({
  member,
  members,
  isSelf,
  viewerIsHost,
  rolesLocked,
  onRole,
  onTeam,
}: {
  member: RoomMember;
  members: RoomMember[];
  isSelf: boolean;
  viewerIsHost: boolean;
  rolesLocked: boolean;
  onRole: (role: RoomRole) => void;
  onTeam: (team: Team) => void;
}) {
  const canEditRoles = viewerIsHost || (isSelf && !rolesLocked);
  if (!canEditRoles) {
    return <UiMenu.Item disabled>Слоты закрыты хостом</UiMenu.Item>;
  }

  const currentTeam = member.team;
  const oppositeTeam: Team | null = currentTeam === 'red' ? 'blue' : currentTeam === 'blue' ? 'red' : null;
  const existingCaptain = currentTeam
    ? members.find((candidate) => (
        candidate.id !== member.id && candidate.team === currentTeam && candidate.role === 'captain'
      ))
    : undefined;

  if (member.role === 'captain' && currentTeam) {
    return (
      <>
        <UiMenu.Item icon={<UiOperativeIcon />} onSelect={() => onRole('operative')}>В отгадывающие</UiMenu.Item>
        <UiMenu.Item icon={<UiEyeIcon />} onSelect={() => onRole('spectator')}>В зрители</UiMenu.Item>
        {oppositeTeam && (
          <UiMenu.Item icon={<UiTeamDot team={oppositeTeam} />} onSelect={() => onTeam(oppositeTeam)}>
            В {oppositeTeam === 'red' ? 'красные' : 'синие'}
          </UiMenu.Item>
        )}
      </>
    );
  }

  if (member.role === 'operative' && currentTeam) {
    return (
      <>
        <UiMenu.Item
          icon={<UiCrownIcon />}
          disabled={Boolean(existingCaptain)}
          trailing={existingCaptain ? 'Занят' : undefined}
          onSelect={() => onRole('captain')}
        >
          {viewerIsHost && !isSelf ? 'Назначить капитаном' : 'Стать капитаном'}
        </UiMenu.Item>
        <UiMenu.Item icon={<UiEyeIcon />} onSelect={() => onRole('spectator')}>В зрители</UiMenu.Item>
        {oppositeTeam && (
          <UiMenu.Item icon={<UiTeamDot team={oppositeTeam} />} onSelect={() => onTeam(oppositeTeam)}>
            В {oppositeTeam === 'red' ? 'красные' : 'синие'}
          </UiMenu.Item>
        )}
      </>
    );
  }

  return (
    <>
      <UiMenu.Item icon={<UiTeamDot team="red" />} onSelect={() => onTeam('red')}>В красные</UiMenu.Item>
      <UiMenu.Item icon={<UiTeamDot team="blue" />} onSelect={() => onTeam('blue')}>В синие</UiMenu.Item>
    </>
  );
}

interface CodenamesGameProps {
  room: RoomState;
  sound: RoomShellSoundState;
  chatOpen: boolean;
  mutedIds: readonly string[];
  members: RoomMember[];
  view: CodenamesView;
  viewer: CodenamesViewer;
  rolesLocked: boolean;
  openMemberMenu: (playerId: string, anchor: HTMLElement | null, point?: { x: number; y: number }) => void;
  onPlayerColorChange: (playerId: string, color: string) => void;
  onJoinSlot: (team: Team, role: 'captain' | 'operative') => void;
  claimBridge: ChatPickBridge | null;
  claimWave: ChatClaimWave | null;
  claimHoverCardId: string | null;
  onToggleLock: () => void;
  onReshuffleWords: () => void;
  onNewGame: () => void;
}

function CodenamesGame({
  room,
  sound,
  chatOpen,
  mutedIds,
  members,
  view,
  viewer,
  rolesLocked,
  openMemberMenu,
  onPlayerColorChange,
  onJoinSlot,
  claimBridge,
  claimWave,
  claimHoverCardId,
  onToggleLock,
  onReshuffleWords,
  onNewGame,
}: CodenamesGameProps) {
  useCodenamesAudio({
    view,
    currentPlayerId: viewer.playerId,
    currentTeam: viewer.team ?? null,
    soundMuted: sound.soundMuted,
    chatSoundMuted: sound.chatSoundMuted,
    chatEnabled: room.state?.room.chatEnabled ?? false,
    chatOpen,
    messages: room.chat,
    mutedIds,
    errorCode: room.errorCode,
    skipInitialSnapshot: true,
  });

  const handleAction = (action: CodenamesAction) => {
    if (action.type === 'ping_card' && viewer.team === view.activeTeam) {
      playCardPickSound(sound.soundMuted, view.phase === 'clue' ? 0.5 : 1);
    } else if (action.type === 'end_turn') {
      playUiSound('tap', sound.soundMuted);
    }
    room.sendGameAction(action);
  };

  const matchId = room.state?.matchId ?? null;

  return (
    <CodenamesArena
      key={matchId ?? 'lobby'}
      Tooltip={Tooltip}
      gameId={matchId ?? 'lobby'}
      view={view}
      viewer={viewer}
      players={members}
      onPlayerClick={openMemberMenu}
      onPlayerColorChange={onPlayerColorChange}
      errorCode={room.errorCode}
      serverTimeOffset={room.serverTimeOffset}
      rolesLocked={rolesLocked}
      hostActions={viewer.isHost ? (
        <HostTableActions
          rolesLocked={rolesLocked}
          gameFinished={view.phase === 'finished'}
          onToggleLock={onToggleLock}
          onReshuffleWords={onReshuffleWords}
          onNewGame={onNewGame}
        />
      ) : undefined}
      onJoinSlot={onJoinSlot}
      onAction={handleAction}
      claimPick={claimBridge}
      claimWave={claimWave}
      externalHoveredCardId={claimHoverCardId}
    />
  );
}

function CodenamesRoomInner({ room, code }: { room: RoomState; code: string }) {
  const navigate = useNavigate();
  const { state } = room;

  const [dictionaryOpen, setDictionaryOpen] = useState(false);
  const [mutedIds, setMutedIds] = useState<string[]>([]);
  const [mutedNames, setMutedNames] = useState<Record<string, string>>({});
  const [claimBridge, setClaimBridge] = useState<ChatPickBridge | null>(null);
  const [claimWave, setClaimWave] = useState<ChatClaimWave | null>(null);
  const [claimHoverCardId, setClaimHoverCardId] = useState<string | null>(null);
  const [editClaim, setEditClaim] = useState<ClaimEditRequest | null>(null);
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

  const viewerIsHost = you?.isHost ?? false;
  const viewerIsCaptain = you?.role === 'captain';

  const settings = {
    mode: state?.room.mode ?? 'casual' as GameMode,
    packSlugs: state?.room.packSlugs ?? [],
    timerConfig: state?.room.timerConfig ?? DEFAULT_TIMER_CONFIG,
    boardLayout: normalizeBoardLayout(state?.room.boardLayout),
    rolesLocked: state?.room.rolesLocked ?? false,
    chatEnabled: state?.room.chatEnabled ?? false,
    ruleTags: state?.room.ruleTags ?? [],
  };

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

  const gameJournalEntries = useMemo<RoomJournalItem[]>(() => (view?.journal ?? []).map((entry) => ({
    id: 'core-' + entry.id,
    ts: entry.ts,
    text: formatCoreJournalEntry(entry),
  })), [view?.journal]);

  const handleRole = (memberId: string, role: RoomRole) => {
    room.sendSeat({ action: 'set_role', targetPlayerId: memberId, role });
  };

  const handleFreeCaptain = (team: Team) => {
    room.sendSeat({ action: 'free_captain', team });
  };

  const handleTeam = (memberId: string, team: Team) => {
    room.sendSeat({ action: 'set_team', targetPlayerId: memberId, team });
  };

  const handleColorChange = (playerId: string, color: string) => {
    room.sendMemberUpdate({ action: 'set_color', targetPlayerId: playerId, color });
  };

  const handleChangeMode = (mode: GameMode) => {
    room.sendSettings({ mode });
  };

  const handleApplyTimerConfig = (timerConfig: TimerConfig) => {
    room.sendSettings({ timerConfig });
  };

  const handleApplyBoardLayout = (boardLayout: BoardLayoutConfig) => {
    room.sendSettings({ boardLayout });
  };

  const toggleMute = (memberId: string) => {
    const found = members.find((m) => m.id === memberId)?.name;
    if (found) setMutedNames((prev) => ({ ...prev, [memberId]: found }));
    setMutedIds((current) => (
      current.includes(memberId)
        ? current.filter((id) => id !== memberId)
        : [...current, memberId]
    ));
  };

  if (state && you && viewer && !view) {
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
        onRename={(memberId, name) => {
          room.sendMemberUpdate({ action: 'rename', targetPlayerId: memberId, name });
        }}
        onKick={(memberId) => {
          room.sendHostAction({ action: 'kick', targetPlayerId: memberId });
        }}
        onBan={(memberId) => {
          room.sendHostAction({ action: 'ban', targetPlayerId: memberId });
        }}
        onStart={() => room.sendHostAction({ action: 'new_game' })}
        onSettings={(patch) => room.sendSettings(patch)}
        onChangeMode={handleChangeMode}
        onApplyTimerConfig={handleApplyTimerConfig}
        onReshuffleWords={() => room.sendHostAction({ action: 'reshuffle_words' })}
        onTransferHost={(memberId) => room.sendHostAction({ action: 'transfer_host', targetPlayerId: memberId })}
        mutedIds={mutedIds}
        onToggleMute={toggleMute}
      />
    );
  }

  return (
    <RoomShell
      room={room}
      code={code}
      brand={<strong className="demo-topbar__brand">КОДИК</strong>}
      centerBadge={view ? (
        <Tooltip content={view.mode === 'advanced' ? 'Режим Advanced' : 'Режим Casual'}>
          <UiModeBadge mode={view.mode} uppercase className="demo-topbar__pill-mode" />
        </Tooltip>
      ) : null}
      headerLeftExtra={view?.mode === 'advanced' ? (
        <DictionaryPopover open={dictionaryOpen} onOpenChange={setDictionaryOpen} />
      ) : undefined}
      spectators={spectators}
      isViewerSpectator={you?.role === 'spectator'}
      onBecomeSpectator={() => {
        if (you) {
          room.sendSeat({ action: 'set_role', targetPlayerId: you.playerId, role: 'spectator' });
        }
      }}
      resolveChatTeam={(member) => member.team ?? 'spectator'}
      extraSlashCommands={[claimCommand]}
      chatExtensions={{
        getClaimChipTone,
        onClaimMessageClick: handleClaimMessageClick,
        canEditClaim,
        onEditClaim: handleEditClaim,
        getClaimRevealed,
        claimWave,
        claimTurn: view?.turn ?? 0,
        ClaimContent: ClaimDotsLazy,
        editClaim,
        onHoverClaimCard: setClaimHoverCardId,
        onPickStateChange: setClaimBridge,
      }}
      gameJournalEntries={gameJournalEntries}
      renderHostGameSettings={() => (
        <CodenamesGameSettingsTab
          settings={settings}
          onChangeMode={handleChangeMode}
          onApplyTimerConfig={handleApplyTimerConfig}
          onApplyBoardLayout={handleApplyBoardLayout}
        />
      )}
      renderRoomInfoGameSection={() => (
        <CodenamesRoomInfoGameSection settings={settings} />
      )}
      renderRulesModal={({ close }) => (view ? <RulesModal mode={view.mode} onClose={close} /> : null)}
      renderMemberGameMenu={({ member, isSelf, close }) => (
        <CodenamesMemberGameMenu
          member={member}
          members={members}
          isSelf={isSelf}
          viewerIsHost={viewerIsHost}
          rolesLocked={settings.rolesLocked}
          onRole={(role) => { handleRole(member.id, role); close(); }}
          onTeam={(team) => { handleTeam(member.id, team); close(); }}
        />
      )}
      mutedIds={mutedIds}
      mutedNames={mutedNames}
      onMuteMember={(memberId, name) => {
        setMutedNames((prev) => ({ ...prev, [memberId]: name }));
        setMutedIds((current) => current.includes(memberId) ? current : [...current, memberId]);
      }}
      onUnmuteMember={(memberId) => setMutedIds((current) => current.filter((id) => id !== memberId))}
    >
      {({ members: shellMembers, sound, mutedIds: shellMutedIds, chatOpen, openMemberMenu }) => (
        view && viewer ? (
          <Suspense fallback={<div className="game-loading">Загружаем игровой стол…</div>}>
          <CodenamesGame
            room={room}
            sound={sound}
            chatOpen={chatOpen}
            mutedIds={shellMutedIds}
            members={shellMembers}
            view={view}
            viewer={viewer}
            rolesLocked={settings.rolesLocked}
            openMemberMenu={openMemberMenu}
            onPlayerColorChange={handleColorChange}
            onJoinSlot={(team, role) => {
              playUiSound('tap', sound.soundMuted);
              if (you) {
                room.sendSeat({ action: 'set_slot', targetPlayerId: you.playerId, team, role });
              }
            }}
            claimBridge={claimBridge}
            claimWave={claimWave}
            claimHoverCardId={claimHoverCardId}
            onToggleLock={() => room.sendSettings({ rolesLocked: !settings.rolesLocked })}
            onReshuffleWords={() => room.sendHostAction({ action: 'reshuffle_words' })}
            onNewGame={() => room.sendHostAction({ action: 'new_game' })}
          />
          </Suspense>
        ) : (
          <div className="game-loading">Загружаем игровой стол…</div>
        )
      )}
    </RoomShell>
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

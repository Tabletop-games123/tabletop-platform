import { lazy, Suspense, useEffect, useMemo, useState } from 'react';

import {
  applyAction,
  CodenamesRuleError,
  createGame,
  DEFAULT_WORDS,
  expireTurn,
  projectState,
} from '@tabletop/game-codenames/core';
import type {
  CodenamesAction,
  CodenamesErrorCode,
  CodenamesViewer,
  HyphenatedText,
} from '@tabletop/game-codenames/core';

import { CHAT_MESSAGE_MAX_LENGTH, sanitizeUserText } from '../../lib/userText';
import { MemberMenu } from './MemberMenu';
import { HostSettings } from './HostSettings';
import { ChatWindow } from './ChatWindow';
import { AdminPanel } from './AdminPanel';
import { ChatIcon, DemoIcon, SettingsIcon } from './icons';
import {
  addRandomMember,
  assignRole,
  assignTeam,
  INITIAL_MEMBERS,
  removeMember,
  removeRandomMember,
  shuffleTeams,
  transferHost,
} from './lobby';
import type { ChatMessage, RoomMember, RoomSettings } from './lobby';

const CodenamesArena = lazy(() => import('@tabletop/game-codenames').then((module) => ({
  default: module.CodenamesArena,
})));

const LONGEST_WORDS = [...DEFAULT_WORDS]
  .sort((a, b) => b.raw.length - a.raw.length || a.raw.localeCompare(b.raw, 'ru'))
  .slice(0, 25);

interface CodenamesDemoProps {
  roomCode: string;
}

const INITIAL_SETTINGS: RoomSettings = {
  clueSeconds: 90,
  guessSeconds: 90,
  rolesLocked: false,
};

function createDemoGame(seed: number, words: readonly HyphenatedText[]) {
  return createGame({
    words: [...words],
    seed,
    now: Date.now(),
    startingTeam: 'red',
  });
}

export default function CodenamesDemo({ roomCode }: CodenamesDemoProps) {
  const [currentPlayerId, setCurrentPlayerId] = useState('anya');
  const [matchSeed, setMatchSeed] = useState(20261126);
  const [useLongestWords, setUseLongestWords] = useState(false);
  const [state, setState] = useState(() => createDemoGame(20261126, DEFAULT_WORDS));
  const [errorCode, setErrorCode] = useState<CodenamesErrorCode | null>(null);
  const [members, setMembers] = useState<RoomMember[]>(INITIAL_MEMBERS);
  const [bannedMembers, setBannedMembers] = useState<RoomMember[]>([]);
  const [settings, setSettings] = useState<RoomSettings>(INITIAL_SETTINGS);
  const [menuMemberId, setMenuMemberId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mutedIds, setMutedIds] = useState<string[]>([]);
  const [chatOpen, setChatOpen] = useState(true);

  const currentMember = members.find((member) => member.id === currentPlayerId);
  const viewer: CodenamesViewer = useMemo(() => ({
    playerId: currentMember?.id ?? currentPlayerId,
    role: currentMember?.role ?? 'spectator',
    team: currentMember?.team ?? null,
  }), [currentMember, currentPlayerId]);
  const menuMember = members.find((member) => member.id === menuMemberId) ?? null;
  const view = projectState(state, viewer);

  const gameContext = () => ({
    now: Date.now(),
    clueDurationMs: settings.clueSeconds * 1000,
    guessDurationMs: settings.guessSeconds * 1000,
  });

  useEffect(() => {
    const interval = window.setInterval(() => {
      setState((current) => expireTurn(current, gameContext()));
    }, 500);

    return () => window.clearInterval(interval);
  }, [settings.clueSeconds, settings.guessSeconds]);

  useEffect(() => {
    setErrorCode(null);
  }, [currentPlayerId, state.turn]);

  useEffect(() => {
    if (!members.some((member) => member.id === currentPlayerId)) {
      setCurrentPlayerId(members[0]?.id ?? '');
    }
  }, [currentPlayerId, members]);

  const handleAction = (action: CodenamesAction) => {
    try {
      const nextState = applyAction(state, viewer, action, gameContext());
      setState(nextState);
      setErrorCode(null);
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

  const handleRestart = () => {
    const nextSeed = matchSeed + 1;
    setMatchSeed(nextSeed);
    setState(createDemoGame(nextSeed, useLongestWords ? LONGEST_WORDS : DEFAULT_WORDS));
    setErrorCode(null);
  };

  const handleToggleLongest = () => {
    const next = !useLongestWords;
    setUseLongestWords(next);
    const nextSeed = matchSeed + 1;
    setMatchSeed(nextSeed);
    setState(createDemoGame(nextSeed, next ? LONGEST_WORDS : DEFAULT_WORDS));
    setErrorCode(null);
  };

  const handleRole = (memberId: string, role: 'captain' | 'operative' | 'spectator') => {
    setMembers((current) => assignRole(current, memberId, role));
    setMenuMemberId(null);
  };

  const handleTeam = (memberId: string, team: 'red' | 'blue') => {
    setMembers((current) => assignTeam(current, memberId, team));
    setMenuMemberId(null);
  };

  const handleKick = () => {
    if (menuMemberId) {
      setMembers((current) => removeMember(current, menuMemberId));
    }
    setMenuMemberId(null);
  };

  const handleBan = () => {
    if (menuMemberId) {
      const target = members.find((member) => member.id === menuMemberId);
      if (target) {
        setBannedMembers((current) => [...current, target]);
        setMembers((current) => removeMember(current, menuMemberId));
      }
    }
    setMenuMemberId(null);
  };

  const handleUnban = (memberId: string) => {
    const target = bannedMembers.find((member) => member.id === memberId);
    setBannedMembers((current) => current.filter((member) => member.id !== memberId));
    if (target) {
      setMembers((current) => [...current, { ...target, role: 'spectator', team: null }]);
    }
  };

  const handleShuffleTeams = () => {
    setMembers((current) => shuffleTeams(current));
    setSettingsOpen(false);
  };

  const handleShuffleWords = () => {
    handleRestart();
    setSettingsOpen(false);
  };

  const handleTransferHost = (memberId: string) => {
    setMembers((current) => transferHost(current, memberId));
    setMenuMemberId(null);
    setSettingsOpen(false);
  };

  const handleAddRandom = () => {
    setMembers((current) => addRandomMember(current));
  };

  const handleRemoveRandom = () => {
    setMembers((current) => removeRandomMember(current));
  };

  const handleSendMessage = (rawText: string) => {
    const text = sanitizeUserText(rawText, CHAT_MESSAGE_MAX_LENGTH);
    if (!text) {
      return;
    }

    setMessages((current) => [
      ...current,
      { id: Date.now() + current.length, authorId: currentPlayerId, text, ts: Date.now() },
    ]);
  };

  const handleMute = (memberId: string) => {
    setMutedIds((current) => current.includes(memberId) ? current : [...current, memberId]);
  };

  const visibleMessages = messages.filter((message) => !mutedIds.includes(message.authorId));

  return (
    <div className="demo-room">
      <header className="demo-topbar">
        <div className="demo-topbar__identity">
          <strong>КОДОВЫЕ СЛОВА</strong>
          <span>КОМНАТА · {roomCode.toUpperCase()}</span>
        </div>
        <div className="demo-topbar__actions">
          <button
            className={`demo-topbar__admin${adminOpen ? ' is-active' : ''}`}
            type="button"
            aria-expanded={adminOpen}
            aria-controls="demo-admin"
            aria-label="Открыть демо-панель"
            onClick={() => setAdminOpen(true)}
          >
            <DemoIcon />
            <span>Демо</span>
          </button>
          {(currentMember?.isHost ?? false) && (
            <button
              className="demo-topbar__icon-button"
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Настройки лобби"
            >
              <SettingsIcon />
            </button>
          )}
          <button
            className={`demo-topbar__icon-button${chatOpen ? ' is-active' : ''}`}
            type="button"
            aria-expanded={chatOpen}
            aria-controls="room-chat"
            aria-label={chatOpen ? 'Скрыть чат' : 'Открыть чат'}
            onClick={() => setChatOpen((current) => !current)}
          >
            <ChatIcon />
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
              errorCode={errorCode}
              onAction={handleAction}
              onRestart={handleRestart}
            />
          </Suspense>
        </div>
      </div>

      {chatOpen && (
        <ChatWindow
          messages={visibleMessages}
          members={members}
          currentPlayerId={currentPlayerId}
          onSend={handleSendMessage}
          onMute={handleMute}
          onClose={() => setChatOpen(false)}
        />
      )}

      {adminOpen && (
        <AdminPanel
          members={members}
          currentPlayerId={currentPlayerId}
          useLongestWords={useLongestWords}
          onWatch={setCurrentPlayerId}
          onToggleLongest={handleToggleLongest}
          onAddRandom={handleAddRandom}
          onRemoveRandom={handleRemoveRandom}
          onRole={handleRole}
          onTeam={handleTeam}
          onTransferHost={handleTransferHost}
          onClose={() => setAdminOpen(false)}
        />
      )}

      {settingsOpen && (
        <HostSettings
          settings={settings}
          members={members}
          bannedMembers={bannedMembers}
          currentPlayerId={currentPlayerId}
          onChange={(patch) => setSettings((current) => ({ ...current, ...patch }))}
          onShuffleWords={handleShuffleWords}
          onShuffleTeams={handleShuffleTeams}
          onTransferHost={handleTransferHost}
          onUnban={handleUnban}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {menuMember && (
        <MemberMenu
          member={menuMember}
          isSelf={menuMember.id === currentPlayerId}
          viewerIsHost={currentMember?.isHost ?? false}
          rolesLocked={settings.rolesLocked}
          onClose={() => setMenuMemberId(null)}
          onRole={(role) => handleRole(menuMember.id, role)}
          onTeam={(team) => handleTeam(menuMember.id, team)}
          onWatch={() => {
            setCurrentPlayerId(menuMember.id);
            setMenuMemberId(null);
          }}
          onKick={handleKick}
          onBan={handleBan}
        />
      )}
    </div>
  );
}

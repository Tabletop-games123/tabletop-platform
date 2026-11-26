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
} from '@tabletop/game-codenames/core';

import { MemberMenu } from './MemberMenu';
import { HostSettings } from './HostSettings';
import { ChatPreview } from './ChatPreview';
import { ChatHistory } from './ChatHistory';
import {
  assignRole,
  assignTeam,
  INITIAL_MEMBERS,
  removeMember,
  shuffleTeams,
  transferHost,
} from './lobby';
import type { ChatMessage, RoomMember, RoomSettings } from './lobby';

const CodenamesArena = lazy(() => import('@tabletop/game-codenames').then((module) => ({
  default: module.CodenamesArena,
})));

const LONGEST_WORDS = [...DEFAULT_WORDS]
  .sort((a, b) => b.length - a.length || a.localeCompare(b, 'ru'))
  .slice(0, 25);

interface CodenamesDemoProps {
  roomCode: string;
}

const INITIAL_SETTINGS: RoomSettings = {
  clueSeconds: 90,
  guessSeconds: 90,
  rolesLocked: false,
};

function createDemoGame(seed: number, words: readonly string[]) {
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
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [previewMessage, setPreviewMessage] = useState<ChatMessage | null>(null);
  const [chatHistoryOpen, setChatHistoryOpen] = useState(false);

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
    const latest = messages[messages.length - 1] ?? null;
    setPreviewMessage(latest);
    if (!latest) {
      return;
    }

    const timeout = window.setTimeout(() => {
      setPreviewMessage((current) => current?.id === latest.id ? null : current);
    }, 6000);

    return () => window.clearTimeout(timeout);
  }, [messages]);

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

  const handleRole = (role: 'captain' | 'operative' | 'spectator') => {
    if (menuMemberId) {
      setMembers((current) => assignRole(current, menuMemberId, role));
    }
    setMenuMemberId(null);
  };

  const handleTeam = (team: 'red' | 'blue') => {
    if (menuMemberId) {
      setMembers((current) => assignTeam(current, menuMemberId, team));
    }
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

  const handleSendMessage = (text: string) => {
    setMessages((current) => [
      ...current,
      { id: Date.now() + current.length, authorId: currentPlayerId, text, ts: Date.now() },
    ]);
  };

  const previewAuthorName = previewMessage
    ? members.find((member) => member.id === previewMessage.authorId)?.name ?? previewMessage.authorId
    : null;

  return (
    <div className="demo-room">
      <header className="demo-topbar">
        <div className="demo-topbar__identity">
          <strong>КОДОВЫЕ СЛОВА</strong>
          <span>КОМНАТА · {roomCode.toUpperCase()}</span>
        </div>
        <div className="demo-topbar__actions">
          <button
            className={`demo-topbar__toggle${useLongestWords ? ' is-active' : ''}`}
            type="button"
            onClick={handleToggleLongest}
          >
            Длинные слова
          </button>
          {(currentMember?.isHost ?? false) && (
            <button className="demo-topbar__toggle" type="button" onClick={() => setSettingsOpen(true)}>
              Настройки
            </button>
          )}
        </div>
        <label className="demo-viewer-select">
          <span>Смотреть как</span>
          <select value={currentPlayerId} onChange={(event) => setCurrentPlayerId(event.target.value)}>
            {members.map((member) => (
              <option value={member.id} key={member.id}>
                {member.name} · {member.role === 'captain' ? 'Капитан' : member.role === 'operative' ? 'Отгадывающий' : 'Зритель'}
              </option>
            ))}
          </select>
        </label>
      </header>
      <div className="tabletop-game">
        <div className="demo-game-area">
          <Suspense fallback={<div className="game-loading">Загружаем игровой стол…</div>}>
            <CodenamesArena
              key={`${matchSeed}:${currentPlayerId}`}
              view={view}
              viewer={viewer}
              players={members}
              onPlayerClick={setMenuMemberId}
              renderTeamFooter={(team) => {
                if (team === 'blue') {
                  return null;
                }

                return chatHistoryOpen ? (
                  <ChatHistory
                    messages={messages}
                    members={members}
                    currentPlayerId={currentPlayerId}
                    onSend={handleSendMessage}
                    onClose={() => setChatHistoryOpen(false)}
                  />
                ) : (
                  <ChatPreview
                    message={previewMessage}
                    authorName={previewAuthorName}
                    onOpen={() => setChatHistoryOpen(true)}
                  />
                );
              }}
              errorCode={errorCode}
              onAction={handleAction}
              onRestart={handleRestart}
            />
          </Suspense>
        </div>
      </div>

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
          onRole={handleRole}
          onTeam={handleTeam}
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

import { lazy, Suspense, useEffect, useMemo, useState } from 'react';

import {
  applyAction,
  CodenamesRuleError,
  createGame,
  DEFAULT_CLUE_DURATION_MS,
  DEFAULT_GUESS_DURATION_MS,
  DEFAULT_WORDS,
  expireTurn,
  projectState,
} from '@tabletop/game-codenames/core';
import type {
  CodenamesAction,
  CodenamesErrorCode,
  CodenamesViewer,
} from '@tabletop/game-codenames/core';

const CodenamesArena = lazy(() => import('@tabletop/game-codenames').then((module) => ({
  default: module.CodenamesArena,
})));

interface DemoMember {
  id: string;
  name: string;
  role: 'captain' | 'operative';
  team: 'red' | 'blue';
  connected: boolean;
}

const DEMO_MEMBERS: DemoMember[] = [
  { id: 'anya', name: 'Аня', role: 'operative', team: 'red', connected: true },
  { id: 'maxim', name: 'Максим', role: 'captain', team: 'red', connected: true },
  { id: 'ilya', name: 'Илья', role: 'operative', team: 'blue', connected: true },
  { id: 'sofia', name: 'София', role: 'captain', team: 'blue', connected: true },
];

interface CodenamesDemoProps {
  roomCode: string;
}

const LONGEST_WORDS = [...DEFAULT_WORDS]
  .sort((a, b) => b.length - a.length || a.localeCompare(b, 'ru'))
  .slice(0, 25);

function gameContext() {
  return {
    now: Date.now(),
    clueDurationMs: DEFAULT_CLUE_DURATION_MS,
    guessDurationMs: DEFAULT_GUESS_DURATION_MS,
  };
}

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
  const currentMember = DEMO_MEMBERS.find((member) => member.id === currentPlayerId) ?? DEMO_MEMBERS[0];
  const viewer: CodenamesViewer = useMemo(() => ({
    playerId: currentMember?.id ?? 'spectator',
    role: currentMember?.role ?? 'spectator',
    team: currentMember?.team ?? null,
  }), [currentMember]);
  const view = projectState(state, viewer);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setState((current) => expireTurn(current, gameContext()));
    }, 500);

    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    setErrorCode(null);
  }, [currentPlayerId, state.turn]);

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

  return (
    <div className="demo-room">
      <header className="demo-topbar">
        <div className="demo-topbar__identity">
          <strong>КОДОВЫЕ СЛОВА</strong>
          <span>КОМНАТА · {roomCode.toUpperCase()}</span>
        </div>
        <button
          className={`demo-topbar__toggle${useLongestWords ? ' is-active' : ''}`}
          type="button"
          onClick={handleToggleLongest}
        >
          Длинные слова
        </button>
        <label className="demo-viewer-select">
          <span>Смотреть как</span>
          <select value={currentPlayerId} onChange={(event) => setCurrentPlayerId(event.target.value)}>
            {DEMO_MEMBERS.map((member) => (
              <option value={member.id} key={member.id}>
                {member.name} · {member.role === 'captain' ? 'Капитан' : 'Отгадывающий'}
              </option>
            ))}
          </select>
        </label>
      </header>
      <div className="tabletop-game">
        <Suspense fallback={<div className="game-loading">Загружаем игровой стол…</div>}>
          <CodenamesArena
            key={`${matchSeed}:${currentPlayerId}`}
            view={view}
            viewer={viewer}
            players={DEMO_MEMBERS}
            onPlayerClick={setCurrentPlayerId}
            errorCode={errorCode}
            onAction={handleAction}
            onRestart={handleRestart}
          />
        </Suspense>
      </div>
    </div>
  );
}

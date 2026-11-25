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

import { GameShell } from '../../shell/GameShell';
import type { RoomMember } from '../../shell/GameShell';

const CodenamesArena = lazy(() => import('@tabletop/game-codenames').then((module) => ({
  default: module.CodenamesArena,
})));

const DEMO_MEMBERS: RoomMember[] = [
  { id: 'anya', name: 'Аня', role: 'operative', team: 'red', connected: true },
  { id: 'maxim', name: 'Максим', role: 'captain', team: 'red', connected: true },
  { id: 'ilya', name: 'Илья', role: 'operative', team: 'blue', connected: true },
  { id: 'sofia', name: 'София', role: 'captain', team: 'blue', connected: true },
];

interface CodenamesDemoProps {
  roomCode: string;
  onExit: () => void;
}

function gameContext() {
  return {
    now: Date.now(),
    clueDurationMs: DEFAULT_CLUE_DURATION_MS,
    guessDurationMs: DEFAULT_GUESS_DURATION_MS,
  };
}

function createDemoGame(seed: number) {
  return createGame({
    words: [...DEFAULT_WORDS],
    seed,
    now: Date.now(),
    startingTeam: 'red',
  });
}

export default function CodenamesDemo({ roomCode, onExit }: CodenamesDemoProps) {
  const [currentPlayerId, setCurrentPlayerId] = useState('anya');
  const [matchSeed, setMatchSeed] = useState(20261126);
  const [state, setState] = useState(() => createDemoGame(20261126));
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
    } catch (error) {
      if (error instanceof CodenamesRuleError) {
        setErrorCode(error.code);
      } else {
        setErrorCode('ERR_INVALID_ACTION');
      }
    }
  };

  const handleRestart = () => {
    const nextSeed = matchSeed + 1;
    setMatchSeed(nextSeed);
    setState(createDemoGame(nextSeed));
    setErrorCode(null);
  };

  return (
    <GameShell
      roomCode={roomCode.toUpperCase()}
      gameTitle="Кодовые слова"
      members={DEMO_MEMBERS}
      currentPlayerId={currentPlayerId}
      onExit={onExit}
      onSelectMember={setCurrentPlayerId}
    >
      <div className="tabletop-game">
        <Suspense fallback={<div className="game-loading"><span /> Загружаем игровой стол…</div>}>
          <CodenamesArena
            key={`${matchSeed}:${currentPlayerId}`}
            view={view}
            viewer={viewer}
            errorCode={errorCode}
            onAction={handleAction}
            onRestart={handleRestart}
          />
        </Suspense>
      </div>
    </GameShell>
  );
}

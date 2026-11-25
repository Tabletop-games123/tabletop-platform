import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';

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
  CodenamesChatMessage,
  CodenamesClueHistoryEntry,
  CodenamesErrorCode,
  CodenamesViewer,
  PlayerRole,
} from '@tabletop/game-codenames';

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

const INITIAL_HISTORY: CodenamesClueHistoryEntry[] = [
  {
    id: 'demo-red-1',
    team: 'red',
    word: 'ОГОНЬ',
    count: 2,
    results: [
      { word: 'ФАКЕЛ', correct: true },
      { word: 'ЛЁД', correct: false },
    ],
  },
  {
    id: 'demo-red-2',
    team: 'red',
    word: 'МОРЕ',
    count: 3,
    results: [
      { word: 'БЕРЕГ', correct: true },
      { word: 'ВОЛНА', correct: true },
    ],
  },
  {
    id: 'demo-blue-1',
    team: 'blue',
    word: 'ТЕХНИКА',
    count: 2,
    results: [
      { word: 'РАДАР', correct: true },
      { word: 'ЦИФРА', correct: true },
    ],
  },
  {
    id: 'demo-blue-2',
    team: 'blue',
    word: 'НЕБО',
    count: 1,
    results: [
      { word: 'СИГНАЛ', correct: false },
    ],
  },
];

const INITIAL_CHAT: CodenamesChatMessage[] = [
  { id: 'chat-1', author: 'Аня', team: 'red', text: 'Я вижу ФАКЕЛ и ОГОНЬ рядом.', time: '21:04' },
  { id: 'chat-2', author: 'Максим', team: 'red', text: 'Берём подсказку «огонь 2».', time: '21:05' },
  { id: 'chat-3', author: 'Илья', team: 'blue', text: 'У нас всё ещё живой РАДАР.', time: '21:05' },
  { id: 'chat-4', author: 'София', team: 'blue', text: 'Не спешим, у красных открыто два слова.', time: '21:06' },
];

interface CodenamesDemoProps {
  roomCode: string;
}

function gameContext() {
  return {
    now: Date.now(),
    clueDurationMs: DEFAULT_CLUE_DURATION_MS,
    guessDurationMs: DEFAULT_GUESS_DURATION_MS,
  };
}

function createDemoGame(seed: number) {
  const state = createGame({
    words: [...DEFAULT_WORDS],
    seed,
    now: Date.now(),
    startingTeam: 'red',
  });
  const revealedIds = new Set<number>();

  for (const kind of ['red', 'red', 'blue', 'blue', 'neutral'] as const) {
    const card = state.cards.find((candidate) => candidate.kind === kind && !revealedIds.has(candidate.id));
    if (card) {
      revealedIds.add(card.id);
    }
  }

  return {
    ...state,
    cards: state.cards.map((card) => revealedIds.has(card.id) ? { ...card, revealed: true } : card),
  };
}

export default function CodenamesDemo({ roomCode }: CodenamesDemoProps) {
  const [currentPlayerId, setCurrentPlayerId] = useState('maxim');
  const [matchSeed, setMatchSeed] = useState(20261126);
  const [state, setState] = useState(() => createDemoGame(20261126));
  const [errorCode, setErrorCode] = useState<CodenamesErrorCode | null>(null);
  const [history, setHistory] = useState<CodenamesClueHistoryEntry[]>(INITIAL_HISTORY);
  const [chat, setChat] = useState<CodenamesChatMessage[]>(INITIAL_CHAT);
  const messageCounter = useRef(0);
  const currentMember = DEMO_MEMBERS.find((member) => member.id === currentPlayerId);
  const viewer: CodenamesViewer = useMemo(() => currentMember
    ? {
        playerId: currentMember.id,
        role: currentMember.role,
        team: currentMember.team,
      }
    : {
        playerId: 'spectator',
        role: 'spectator',
        team: null,
      }, [currentMember]);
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

      if (action.type === 'submit_clue') {
        setHistory((current) => [
          {
            id: `clue-${Date.now()}-${messageCounter.current += 1}`,
            team: state.activeTeam,
            word: action.word.trim().toUpperCase(),
            count: action.count,
            results: [],
          },
          ...current,
        ]);
      }

      if (action.type === 'reveal_card') {
        const card = state.cards.find((candidate) => candidate.id === action.cardId);
        if (card) {
          const correct = card.kind === state.activeTeam;
          setHistory((current) => {
            const index = current.findIndex((entry) => entry.team === state.activeTeam);
            if (index === -1) {
              return current;
            }

            return current.map((entry, entryIndex) => entryIndex === index
              ? {
                  ...entry,
                  results: [...entry.results, { word: card.word.toUpperCase(), correct }],
                }
              : entry);
          });
        }
      }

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
    setState(createDemoGame(nextSeed));
    setHistory(INITIAL_HISTORY);
    setErrorCode(null);
  };

  const handleViewerChange = (role: PlayerRole) => {
    if (role === 'spectator') {
      setCurrentPlayerId('spectator');
      return;
    }

    const team = currentMember?.team ?? 'red';
    const target = DEMO_MEMBERS.find((member) => member.team === team && member.role === role);
    if (target) {
      setCurrentPlayerId(target.id);
    }
  };

  const handleSendChat = (text: string) => {
    const message = text.trim();
    if (!message) {
      return;
    }

    setChat((current) => [
      ...current,
      {
        id: `chat-${Date.now()}-${messageCounter.current += 1}`,
        author: currentMember?.name ?? 'Гость',
        team: currentMember?.team ?? null,
        text: message,
        time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  return (
    <div className="demo-room">
      <div className="tabletop-game">
        <Suspense fallback={<div className="game-loading">Загружаем игровой стол…</div>}>
          <CodenamesArena
            view={view}
            viewer={viewer}
            players={DEMO_MEMBERS}
            onPlayerClick={setCurrentPlayerId}
            onViewerChange={handleViewerChange}
            history={history}
            chat={chat}
            onSendChat={handleSendChat}
            roomCode={roomCode}
            spectatorCount={2}
            errorCode={errorCode}
            onAction={handleAction}
            onRestart={handleRestart}
            onExit={() => window.history.back()}
          />
        </Suspense>
      </div>
    </div>
  );
}

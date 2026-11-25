import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FocusEvent, FormEvent } from 'react';

import { KIND_LABELS } from '../core/constants';
import type {
  ClueCount,
  CodenamesAction,
  CodenamesView,
  CodenamesViewer,
  Team,
} from '../core/types';

const CARD_WIDTH = 176;
const CARD_HEIGHT = 108;
const BOARD_GAP = 14;
const BOARD_WIDTH = CARD_WIDTH * 5 + BOARD_GAP * 4;
const BOARD_HEIGHT = CARD_HEIGHT * 5 + BOARD_GAP * 4;
const MAX_BOARD_SCALE = 1.15;

export interface CodenamesTablePlayer {
  id: string;
  name: string;
  role: 'captain' | 'operative' | 'spectator';
  team: Team | null;
  connected: boolean;
}

export interface CodenamesLabels {
  redTeam: string;
  blueTeam: string;
  captain: string;
  operative: string;
  cluePhase: string;
  guessPhase: string;
  finished: string;
  clueFieldLabel: string;
  cluePlaceholder: string;
  countLabel: string;
  unlimited: string;
  submitClue: string;
  reveal: string;
  endTurn: string;
  cancelClue: string;
  selectCard: string;
  waitingCaptain: string;
  waitingTeam: string;
  observer: string;
  newGame: string;
  victory: string;
  assassinEnding: string;
  allWordsEnding: string;
  unlimited: string;
  attempts: string;
  wordsLeft: string;
  emptyTeam: string;
  errors: Record<string, string>;
}

export interface CodenamesArenaProps {
  view: CodenamesView;
  viewer: CodenamesViewer;
  onAction: (action: CodenamesAction) => boolean | void;
  onRestart?: (() => void) | undefined;
  players?: readonly CodenamesTablePlayer[] | undefined;
  onPlayerClick?: ((playerId: string) => void) | undefined;
  errorCode?: string | null | undefined;
  now?: number | undefined;
  labels?: Partial<CodenamesLabels> | undefined;
  className?: string | undefined;
}

export const DEFAULT_CODENAMES_LABELS: CodenamesLabels = {
  redTeam: 'Красные',
  blueTeam: 'Синие',
  captain: 'Капитан',
  operative: 'Полевой игрок',
  cluePhase: 'Придумайте подсказку',
  guessPhase: 'Команда выбирает',
  finished: 'Партия завершена',
  clueFieldLabel: 'Слово или фраза',
  cluePlaceholder: 'Что объединяет ваших агентов?',
  countLabel: 'Сколько слов?',
  unlimited: 'Безлимит',
  submitClue: 'Передать',
  reveal: 'Открыть',
  endTurn: 'Завершить ход',
  cancelClue: 'Отменить подсказку',
  selectCard: 'Выберите карту на столе',
  waitingCaptain: 'Капитан придумывает подсказку',
  waitingTeam: 'Сейчас ходит другая команда',
  observer: 'Режим наблюдателя',
  newGame: 'Новая партия',
  victory: 'Победа',
  assassinEnding: 'Открыт убийца',
  allWordsEnding: 'Все агенты найдены',
  unlimited: 'Безлимит',
  attempts: 'попыток',
  wordsLeft: 'слов осталось',
  emptyTeam: 'Свободные места',
  errors: {
    ERR_GAME_FINISHED: 'Партия уже завершена',
    ERR_NOT_YOUR_TURN: 'Сейчас не ваш ход',
    ERR_INVALID_ACTION: 'Действие недоступно в текущей фазе',
    ERR_INVALID_CLUE: 'Введите непустую подсказку длиной до 64 символов',
    ERR_CARD_NOT_FOUND: 'Карта больше не доступна',
    ERR_CARD_REVEALED: 'Эта карта уже открыта',
  },
};

function useLocalNow(enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const interval = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, [enabled]);

  return now;
}

function formatTime(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

interface TeamPanelProps {
  team: Team;
  view: CodenamesView;
  viewer: CodenamesViewer;
  players: readonly CodenamesTablePlayer[];
  onPlayerClick: ((playerId: string) => void) | undefined;
  labels: CodenamesLabels;
}

function TeamPanel({ team, view, viewer, players, onPlayerClick, labels }: TeamPanelProps) {
  const members = players.filter((player) => player.team === team);
  const teamName = team === 'red' ? labels.redTeam : labels.blueTeam;

  return (
    <aside className={`cn-team-panel cn-team-panel--${team}${view.activeTeam === team ? ' is-active' : ''}`}>
      <header className="cn-team-panel__header">
        <div>
          <span className="cn-team-panel__dot" aria-hidden="true" />
          <strong>{teamName}</strong>
        </div>
        {view.activeTeam === team && view.phase !== 'finished' && <span className="cn-team-panel__turn">ХОД</span>}
      </header>

      <div className="cn-team-panel__players">
        {members.length > 0 ? members.map((member) => (
          <button
            className={`cn-player${viewer.playerId === member.id ? ' is-viewer' : ''}`}
            type="button"
            key={member.id}
            disabled={!onPlayerClick}
            onClick={() => onPlayerClick?.(member.id)}
          >
            <span className={`cn-player__status${member.connected ? ' is-online' : ''}`} />
            <span className="cn-player__name">{member.name}</span>
            <span className="cn-player__role">
              {member.role === 'captain' ? labels.captain : labels.operative}
            </span>
          </button>
        )) : <span className="cn-team-panel__empty">{labels.emptyTeam}</span>}
      </div>

      <div className="cn-team-panel__count">
        <strong>{view.remaining[team]}</strong>
        <span>{labels.wordsLeft}</span>
      </div>
    </aside>
  );
}

export function CodenamesArena({
  view,
  viewer,
  onAction,
  onRestart,
  players = [],
  onPlayerClick,
  errorCode,
  now,
  labels: labelOverrides,
  className,
}: CodenamesArenaProps) {
  const labels = useMemo(
    () => ({ ...DEFAULT_CODENAMES_LABELS, ...labelOverrides }),
    [labelOverrides],
  );
  const viewportRef = useRef<HTMLDivElement>(null);
  const [boardScale, setBoardScale] = useState(1);
  const [selectedCardId, setSelectedCardId] = useState<number | null>(null);
  const [clueWord, setClueWord] = useState('');
  const [clueCount, setClueCount] = useState('3');
  const localNow = useLocalNow(view.phase !== 'finished');
  const currentTime = now ?? localNow;
  const selectedCard = view.cards.find((card) => card.id === selectedCardId) ?? null;
  const isActivePlayer = viewer.team === view.activeTeam && viewer.role !== 'spectator';
  const canGiveClue = viewer.role === 'captain' && isActivePlayer && view.phase === 'clue';
  const canCancelClue = viewer.role === 'captain'
    && isActivePlayer
    && view.phase === 'guess'
    && view.revealedThisTurn === 0;
  const canSelect = viewer.role === 'operative' && isActivePlayer && view.phase === 'guess';
  const canReveal = canSelect && selectedCard !== null && !selectedCard.revealed;
  const phaseLabel = view.phase === 'clue'
    ? labels.cluePhase
    : view.phase === 'guess'
      ? labels.guessPhase
      : labels.finished;
  const timeLabel = view.phase === 'finished' ? '—' : formatTime(view.timer.endsAt - currentTime);
  const errorMessage = errorCode ? labels.errors[errorCode] ?? errorCode : null;
  const teamLabel = (team: Team) => team === 'red' ? labels.redTeam : labels.blueTeam;

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }

    const updateScale = () => {
      const { width, height } = viewport.getBoundingClientRect();
      const nextScale = Math.min(width / BOARD_WIDTH, height / BOARD_HEIGHT, MAX_BOARD_SCALE);
      if (Number.isFinite(nextScale) && nextScale > 0) {
        setBoardScale(nextScale);
      }
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setSelectedCardId(null);
    setClueWord('');
    setClueCount('3');
  }, [view.turn, viewer.playerId]);

  const handleCardClick = (cardId: number) => {
    if (!canSelect) {
      return;
    }

    setSelectedCardId(cardId);
    onAction({ type: 'toggle_ping', cardId });
  };

  const handleCountChange = (event: ChangeEvent<HTMLInputElement>) => {
    setClueCount(event.target.value.replace(/\D/g, '').slice(0, 1));
  };

  const handleCountBlur = (event: FocusEvent<HTMLInputElement>) => {
    if (event.target.value === '') {
      setClueCount('3');
      return;
    }

    const parsedCount = Math.min(9, Math.max(0, Number(event.target.value)));
    setClueCount(String(parsedCount));
  };

  const handleToggleUnlimited = () => {
    setClueCount((current) => current === 'unlimited' ? '3' : 'unlimited');
  };

  const handleClueSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const count: ClueCount = clueCount === 'unlimited' ? 'unlimited' : Number.parseInt(clueCount || '3', 10);
    const word = clueWord.trim();

    if (!word) {
      return;
    }

    const accepted = onAction({ type: 'submit_clue', word, count });
    if (accepted !== false) {
      setClueWord('');
      setSelectedCardId(null);
    }
  };

  const handleReveal = () => {
    if (!selectedCard || !canReveal) {
      return;
    }

    const cardId = selectedCard.id;
    setSelectedCardId(null);
    onAction({ type: 'reveal_card', cardId });
  };

  const rootClassName = ['cn-arena', className].filter(Boolean).join(' ');

  return (
    <section className={rootClassName} aria-label="Кодовые слова">
      <TeamPanel
        team="red"
        view={view}
        viewer={viewer}
        players={players}
        onPlayerClick={onPlayerClick}
        labels={labels}
      />

      <div className="cn-center">
        <header className="cn-table-status">
          <div className={`cn-phase cn-phase--${view.activeTeam}`}>
            <span>{view.phase === 'finished' ? labels.finished : teamLabel(view.activeTeam)}</span>
            <strong>{phaseLabel}</strong>
          </div>
          <div className="cn-current-clue" aria-live="polite">
            {view.clue ? (
              <>
                <span>Подсказка</span>
                <strong>{view.clue.word}</strong>
                <b>{view.clue.count === 'unlimited' ? '∞' : view.clue.count}</b>
                {view.phase === 'guess' && (
                  <small>{view.guessesRemaining === null ? labels.unlimited : `${view.guessesRemaining} ${labels.attempts}`}</small>
                )}
              </>
            ) : <span>Подсказки пока нет</span>}
          </div>
          <time className={view.timer.endsAt - currentTime <= 10_000 ? 'is-urgent' : ''}>{timeLabel}</time>
        </header>

        <div className="cn-board-viewport" ref={viewportRef}>
          <div
            className="cn-board-frame"
            style={{ width: BOARD_WIDTH * boardScale, height: BOARD_HEIGHT * boardScale }}
          >
            <div
              className="cn-board"
              role="grid"
              aria-label="Поле 5 на 5"
              style={{ transform: `scale(${boardScale})` }}
            >
              {view.cards.map((card) => {
                const visibleKind = viewer.role === 'captain' || card.revealed || view.phase === 'finished'
                  ? card.kind
                  : null;
                const pings = Object.entries(view.pings).filter(([, cardId]) => cardId === card.id);
                const isSelected = selectedCardId === card.id && canSelect;
                const cardLabel = visibleKind ? `${card.word}, ${KIND_LABELS[visibleKind]}` : card.word;
                const classes = [
                  'cn-card',
                  `cn-card--${visibleKind ?? 'closed'}`,
                  card.revealed ? 'is-revealed' : '',
                  isSelected ? 'is-selected' : '',
                ].filter(Boolean).join(' ');

                return (
                  <button
                    className={classes}
                    type="button"
                    role="gridcell"
                    key={card.id}
                    aria-label={cardLabel}
                    aria-pressed={isSelected}
                    disabled={!canSelect || card.revealed || view.phase === 'finished'}
                    onClick={() => handleCardClick(card.id)}
                  >
                    <span className="cn-card__word">{card.word}</span>
                    {pings.length > 0 && !card.revealed && (
                      <span className="cn-card__pings" aria-label={`Меток: ${pings.length}`}>
                        {pings.slice(0, 3).map(([playerId]) => (
                          <span className="cn-ping" key={playerId}>{playerId.slice(0, 1).toUpperCase()}</span>
                        ))}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="cn-control-zone">
          {errorMessage && <div className="cn-error" role="alert">{errorMessage}</div>}

          {view.phase === 'finished' ? (
            <div className="cn-finished">
              <div>
                <strong>{view.winner ? `${labels.victory}: ${teamLabel(view.winner)}` : labels.finished}</strong>
                <span>{view.finishReason === 'assassin' ? labels.assassinEnding : labels.allWordsEnding}</span>
              </div>
              {onRestart && <button className="cn-primary-button" type="button" onClick={onRestart}>{labels.newGame}</button>}
            </div>
          ) : canGiveClue ? (
            <form className="cn-clue-form" onSubmit={handleClueSubmit}>
              <label className="cn-clue-input">
                <span>{labels.clueFieldLabel}</span>
                <input
                  value={clueWord}
                  onChange={(event) => setClueWord(event.target.value)}
                  placeholder={labels.cluePlaceholder}
                  maxLength={64}
                  autoComplete="off"
                />
              </label>
              <div className="cn-count-input-wrap">
                <label className="cn-count-input">
                  <span>{labels.countLabel}</span>
                  <input
                    value={clueCount === 'unlimited' ? '∞' : clueCount}
                    onChange={handleCountChange}
                    onBlur={handleCountBlur}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="off"
                    aria-label={labels.countLabel}
                    disabled={clueCount === 'unlimited'}
                  />
                </label>
                <button
                  className={`cn-infinity-button${clueCount === 'unlimited' ? ' is-active' : ''}`}
                  type="button"
                  aria-label={labels.unlimited}
                  aria-pressed={clueCount === 'unlimited'}
                  title={labels.unlimited}
                  onClick={handleToggleUnlimited}
                >
                  ∞
                </button>
              </div>
              <button className="cn-primary-button" type="submit" disabled={!clueWord.trim()}>{labels.submitClue}</button>
            </form>
          ) : canSelect ? (
            <div className="cn-selection-controls">
              <div className="cn-selection">
                <span>{labels.selectCard}</span>
                <strong>{selectedCard?.word ?? '—'}</strong>
              </div>
              <button className="cn-secondary-button" type="button" onClick={() => onAction({ type: 'end_turn' })}>{labels.endTurn}</button>
              <button className="cn-primary-button" type="button" disabled={!canReveal} onClick={handleReveal}>{labels.reveal}</button>
            </div>
          ) : (
            <div className="cn-status-message">
              <span>
                {viewer.role === 'spectator'
                  ? labels.observer
                  : !isActivePlayer
                    ? labels.waitingTeam
                    : view.phase === 'clue'
                      ? labels.waitingCaptain
                      : labels.selectCard}
              </span>
              {canCancelClue && (
                <button className="cn-secondary-button" type="button" onClick={() => onAction({ type: 'cancel_clue' })}>{labels.cancelClue}</button>
              )}
            </div>
          )}
        </div>
      </div>

      <TeamPanel
        team="blue"
        view={view}
        viewer={viewer}
        players={players}
        onPlayerClick={onPlayerClick}
        labels={labels}
      />
    </section>
  );
}

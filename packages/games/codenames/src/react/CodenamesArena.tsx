import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';

import { KIND_LABELS, OTHER_TEAM, TEAM_LABELS } from '../core/constants';
import type {
  CardKind,
  ClueCount,
  CodenamesAction,
  CodenamesView,
  CodenamesViewer,
  Team,
} from '../core/types';

export interface CodenamesLabels {
  redTeam: string;
  blueTeam: string;
  cluePhase: string;
  guessPhase: string;
  finished: string;
  cluePlaceholder: string;
  clueNumber: string;
  submitClue: string;
  reveal: string;
  endTurn: string;
  cancelClue: string;
  hideKey: string;
  showKey: string;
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
  pingHint: string;
  errors: Record<string, string>;
}

export interface CodenamesArenaProps {
  view: CodenamesView;
  viewer: CodenamesViewer;
  onAction: (action: CodenamesAction) => void;
  onRestart?: (() => void) | undefined;
  errorCode?: string | null | undefined;
  now?: number | undefined;
  labels?: Partial<CodenamesLabels> | undefined;
  className?: string | undefined;
}

export const DEFAULT_CODENAMES_LABELS: CodenamesLabels = {
  redTeam: 'Красные',
  blueTeam: 'Синие',
  cluePhase: 'Капитан даёт подсказку',
  guessPhase: 'Команда отгадывает',
  finished: 'Партия завершена',
  cluePlaceholder: 'Одно слово',
  clueNumber: 'Число',
  submitClue: 'Дать подсказку',
  reveal: 'Открыть',
  endTurn: 'Завершить ход',
  cancelClue: 'Отменить подсказку',
  hideKey: 'Спрятать ключ',
  showKey: 'Показать ключ',
  selectCard: 'Выберите карту на столе',
  waitingCaptain: 'Ждём подсказку капитана',
  waitingTeam: 'Сейчас ходит другая команда',
  observer: 'Вы наблюдаете за партией',
  newGame: 'Новая партия',
  victory: 'Победа',
  assassinEnding: 'Открыт убийца',
  allWordsEnding: 'Все агенты найдены',
  unlimited: 'Безлимит',
  attempts: 'попыток',
  pingHint: 'Первый тап ставит метку. Открытие — только через подтверждение.',
  errors: {
    ERR_GAME_FINISHED: 'Партия уже завершена',
    ERR_NOT_YOUR_TURN: 'Сейчас не ваш ход или роль не позволяет это действие',
    ERR_INVALID_ACTION: 'Действие недоступно в текущей фазе',
    ERR_INVALID_CLUE: 'Подсказка нарушает правила: выберите одно независимое слово',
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

function kindSymbol(kind: CardKind): string {
  switch (kind) {
    case 'red':
      return '◆';
    case 'blue':
      return '●';
    case 'neutral':
      return '—';
    case 'assassin':
      return '✕';
  }
}

export function CodenamesArena({
  view,
  viewer,
  onAction,
  onRestart,
  errorCode,
  now,
  labels: labelOverrides,
  className,
}: CodenamesArenaProps) {
  const labels = useMemo(
    () => ({ ...DEFAULT_CODENAMES_LABELS, ...labelOverrides }),
    [labelOverrides],
  );
  const [selectedCardId, setSelectedCardId] = useState<number | null>(null);
  const [keyHidden, setKeyHidden] = useState(false);
  const [clueWord, setClueWord] = useState('');
  const [clueCount, setClueCount] = useState('3');
  const localNow = useLocalNow(view.phase !== 'finished');
  const currentTime = now ?? localNow;
  const selectedCard = view.cards.find((card) => card.id === selectedCardId) ?? null;
  const isActivePlayer = viewer.team === view.activeTeam && viewer.role !== 'spectator';
  const canReveal = viewer.role === 'operative'
    && isActivePlayer
    && view.phase === 'guess'
    && selectedCard !== null
    && !selectedCard.revealed;
  const canPing = viewer.role === 'operative' && isActivePlayer && view.phase === 'guess';
  const canGiveClue = viewer.role === 'captain' && isActivePlayer && view.phase === 'clue';
  const canCancelClue = viewer.role === 'captain'
    && isActivePlayer
    && view.phase === 'guess'
    && view.revealedThisTurn === 0;
  const canEndTurn = viewer.role === 'operative' && isActivePlayer && view.phase === 'guess';
  const phaseLabel = view.phase === 'clue'
    ? labels.cluePhase
    : view.phase === 'guess'
      ? labels.guessPhase
      : labels.finished;
  const timeLabel = view.phase === 'finished' ? '—' : formatTime(view.timer.endsAt - currentTime);
  const errorMessage = errorCode ? labels.errors[errorCode] ?? errorCode : null;
  const teamLabel = (team: Team) => team === 'red' ? labels.redTeam : labels.blueTeam;

  useEffect(() => {
    setSelectedCardId(null);
    setKeyHidden(false);
  }, [view.turn, view.phase, viewer.playerId]);

  const handleCardClick = (cardId: number) => {
    const card = view.cards.find((candidate) => candidate.id === cardId);

    if (!card || card.revealed || view.phase === 'finished' || viewer.role === 'spectator') {
      return;
    }

    setSelectedCardId(cardId);
    if (canPing) {
      onAction({ type: 'toggle_ping', cardId });
    }
  };

  const handleClueSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const count: ClueCount = clueCount === 'unlimited' ? 'unlimited' : Number(clueCount);
    const word = clueWord.trim();

    if (!word) {
      return;
    }

    onAction({ type: 'submit_clue', word, count });
    setClueWord('');
    setSelectedCardId(null);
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
      <header className="cn-scoreboard">
        {(['red', 'blue'] as const).map((team) => (
          <div
            className={`cn-team-score cn-team-score--${team}${view.activeTeam === team ? ' is-active' : ''}`}
            key={team}
          >
            <span className="cn-team-score__name">
              <span className="cn-team-dot" aria-hidden="true" />
              {teamLabel(team)}
            </span>
            <strong>{view.remaining[team]}</strong>
          </div>
        ))}
        <div className="cn-turn-status">
          <span>{phaseLabel}</span>
          <strong className={view.timer.endsAt - currentTime <= 10_000 ? 'is-urgent' : ''}>
            {timeLabel}
          </strong>
        </div>
      </header>

      <div className="cn-clue-strip" aria-live="polite">
        {view.clue ? (
          <>
            <span className="cn-clue-strip__label">Подсказка</span>
            <strong>{view.clue.word}</strong>
            <span className="cn-clue-strip__count">
              {view.clue.count === 'unlimited' ? '∞' : view.clue.count}
            </span>
            {view.phase === 'guess' && (
              <span className="cn-clue-strip__attempts">
                {view.guessesRemaining === null ? labels.unlimited : `${view.guessesRemaining} ${labels.attempts}`}
              </span>
            )}
          </>
        ) : (
          <span>{teamLabel(view.activeTeam)} · {phaseLabel}</span>
        )}
      </div>

      {viewer.role === 'captain' && view.phase !== 'finished' && (
        <button
          className="cn-key-toggle"
          type="button"
          onClick={() => setKeyHidden((hidden) => !hidden)}
        >
          {keyHidden ? labels.showKey : labels.hideKey}
        </button>
      )}

      <div className="cn-board" role="grid" aria-label="Поле 5 на 5">
        {view.cards.map((card) => {
          const keyKind = viewer.role === 'captain' && !keyHidden ? card.kind : null;
          const visibleKind = card.revealed ? card.kind : keyKind;
          const pings = Object.entries(view.pings).filter(([, cardId]) => cardId === card.id);
          const isSelected = selectedCardId === card.id;
          const cardLabel = visibleKind ? `${card.word}, ${KIND_LABELS[visibleKind]}` : card.word;
          const classes = [
            'cn-card',
            visibleKind ? `cn-card--${visibleKind}` : 'cn-card--closed',
            keyKind && !card.revealed ? 'cn-card--key' : '',
            isSelected ? 'is-selected' : '',
            card.revealed ? 'is-revealed' : '',
          ].filter(Boolean).join(' ');

          return (
            <button
              className={classes}
              type="button"
              role="gridcell"
              key={card.id}
              aria-label={cardLabel}
              aria-pressed={isSelected}
              disabled={card.revealed || view.phase === 'finished' || viewer.role === 'spectator'}
              onClick={() => handleCardClick(card.id)}
            >
              <span className="cn-card__word">{card.word}</span>
              {visibleKind && (
                <span className="cn-card__mark" aria-hidden="true">{kindSymbol(visibleKind)}</span>
              )}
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

      <footer className="cn-action-dock">
        {errorMessage && <div className="cn-error" role="alert">{errorMessage}</div>}

        {view.phase === 'finished' ? (
          <div className="cn-finished">
            <div>
              <span className="cn-eyebrow">{labels.finished}</span>
              <strong>
                {view.winner ? `${labels.victory}: ${teamLabel(view.winner)}` : labels.finished}
              </strong>
              <span>{view.finishReason === 'assassin' ? labels.assassinEnding : labels.allWordsEnding}</span>
            </div>
            {onRestart && (
              <button className="cn-primary-button" type="button" onClick={onRestart}>
                {labels.newGame}
              </button>
            )}
          </div>
        ) : canGiveClue ? (
          <form className="cn-clue-form" onSubmit={handleClueSubmit}>
            <label className="cn-clue-input">
              <span>{labels.cluePlaceholder}</span>
              <input
                value={clueWord}
                onChange={(event) => setClueWord(event.target.value)}
                placeholder={labels.cluePlaceholder}
                maxLength={24}
                autoComplete="off"
              />
            </label>
            <label className="cn-count-select">
              <span>{labels.clueNumber}</span>
              <select value={clueCount} onChange={(event) => setClueCount(event.target.value)}>
                {Array.from({ length: 10 }, (_, count) => (
                  <option value={count} key={count}>{count}</option>
                ))}
                <option value="unlimited">∞</option>
              </select>
            </label>
            <button className="cn-primary-button" type="submit" disabled={!clueWord.trim()}>
              {labels.submitClue}
            </button>
          </form>
        ) : canReveal ? (
          <div className="cn-confirm">
            <div className="cn-selected-word">
              <span>{labels.selectCard}</span>
              <strong>{selectedCard?.word}</strong>
            </div>
            <button className="cn-primary-button" type="button" onClick={handleReveal}>
              {labels.reveal}
            </button>
          </div>
        ) : (
          <div className="cn-waiting">
            <span>
              {viewer.role === 'spectator'
                ? labels.observer
                : !isActivePlayer
                  ? labels.waitingTeam
                  : view.phase === 'clue'
                    ? labels.waitingCaptain
                    : labels.selectCard}
            </span>
          </div>
        )}

        <div className="cn-secondary-actions">
          {canEndTurn && (
            <button type="button" onClick={() => onAction({ type: 'end_turn' })}>
              {labels.endTurn}
            </button>
          )}
          {canCancelClue && (
            <button type="button" onClick={() => onAction({ type: 'cancel_clue' })}>
              {labels.cancelClue}
            </button>
          )}
          {viewer.role === 'operative' && <span>{labels.pingHint}</span>}
          {viewer.role === 'captain' && !canGiveClue && !canCancelClue && (
            <span>{TEAM_LABELS[OTHER_TEAM[view.activeTeam]]} · {phaseLabel}</span>
          )}
        </div>
      </footer>
    </section>
  );
}

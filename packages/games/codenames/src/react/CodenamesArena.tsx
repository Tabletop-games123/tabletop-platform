import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, FormEvent } from 'react';

import { KIND_LABELS } from '../core/constants';
import {
  hasClueCharacterSpam,
  isValidClue,
  MAX_CLUE_LENGTH,
  normalizeClueText,
} from '../core/engine';
import type {
  ClueCount,
  CodenamesAction,
  CodenamesView,
  CodenamesViewer,
  Team,
} from '../core/types';
import { ClueHistory } from './ClueHistory';

const CARD_WIDTH = 196;
const CARD_HEIGHT = 118;
const BOARD_GAP = 15;
const BOARD_WIDTH = CARD_WIDTH * 5 + BOARD_GAP * 4;
const BOARD_HEIGHT = CARD_HEIGHT * 5 + BOARD_GAP * 4;
const MAX_BOARD_SCALE = 1.4;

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
  cluePlaceholder: string;
  clueFormatHint: string;
  clueLengthHint: string;
  clueSpamHint: string;
  clueCountLimit: (remaining: number) => string;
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
  wordsLeft: string;
  emptyTeam: string;
  historyTitle: string;
  noClues: string;
  waitingPicks: string;
  skippedTurn: string;
  captainGroup: string;
  operativesGroup: string;
  errors: Record<string, string>;
}

export interface CodenamesArenaProps {
  view: CodenamesView;
  viewer: CodenamesViewer;
  onAction: (action: CodenamesAction) => boolean | void;
  onRestart?: (() => void) | undefined;
  gameId?: string | number | undefined;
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
  operative: 'Отгадывающий',
  cluePhase: 'Придумайте подсказку',
  guessPhase: 'Команда выбирает',
  finished: 'Партия завершена',
  cluePlaceholder: 'Подсказка и число, например: космос 3',
  clueFormatHint: 'Формат: слово до 28 символов, пробел и число из одной или двух цифр',
  clueLengthHint: 'Слово-подсказка должно содержать от 1 до 28 символов',
  clueSpamHint: 'Не повторяйте один символ больше четырёх раз подряд',
  clueCountLimit: (remaining) => `Максимум для вашей команды сейчас: ${remaining}. Введите целое число от 0 до ${remaining}`,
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
  wordsLeft: 'слов осталось',
  emptyTeam: 'Свободные места',
  historyTitle: 'Подсказки',
  noClues: 'Пока без подсказок',
  waitingPicks: 'Ожидание выбора…',
  skippedTurn: 'Пропуск хода',
  captainGroup: 'Капитан',
  operativesGroup: 'Отгадывающие',
  errors: {
    ERR_GAME_FINISHED: 'Партия уже завершена',
    ERR_NOT_YOUR_TURN: 'Сейчас не ваш ход',
    ERR_INVALID_ACTION: 'Действие недоступно в текущей фазе',
    ERR_INVALID_CLUE: 'Проверьте слово и целое число подсказки: число не может превышать остаток слов команды',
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

type ClueInputError = 'format' | 'length' | 'spam' | 'count';
type ParsedClueInput =
  | { value: { word: string; count: ClueCount }; error?: never }
  | { value?: never; error: ClueInputError };

function constrainClueInput(rawValue: string): string {
  const separator = /\s/u.exec(rawValue);
  const rawWord = separator ? rawValue.slice(0, separator.index) : rawValue;
  const word = Array.from(rawWord).slice(0, MAX_CLUE_LENGTH).join('');

  if (!separator) {
    return word;
  }

  const count = rawValue.slice(separator.index + 1).replace(/\D/g, '').slice(0, 2);
  return `${word} ${count}`;
}

function parseClueInput(rawValue: string, remainingTeamWords: number): ParsedClueInput {
  const input = normalizeClueText(rawValue);
  const match = input.match(/^(\S+)\s+(\S+)$/u);

  if (!match?.[1] || !match[2]) {
    return { error: 'format' };
  }

  const word = match[1];
  if (hasClueCharacterSpam(word)) {
    return { error: 'spam' };
  }
  if (Array.from(word).length > MAX_CLUE_LENGTH) {
    return { error: 'length' };
  }
  if (!isValidClue(word)) {
    return { error: 'format' };
  }

  const countToken = match[2];
  const count = Number(countToken);
  if (!/^\d{1,2}$/u.test(countToken) || !Number.isInteger(count) || count > remainingTeamWords) {
    return { error: 'count' };
  }

  return { value: { word, count } };
}

function getCardTextSize(raw: string): 'md' | 'sm' {
  const longestToken = Math.max(0, ...raw.split(/[\s-]+/).map((token) => token.length));
  return raw.length >= 11 && raw.length <= 13 && longestToken === raw.length ? 'sm' : 'md';
}

function CheckIcon() {
  return (
    <svg className="cn-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3.5 8.5 L6.5 11.5 L12.5 4.5" />
    </svg>
  );
}

function CaptainIcon() {
  return (
    <svg className="cn-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2.5 10.8 L1.9 4.6 L5.4 6.9 L8 3.3 L10.6 6.9 L14.1 4.6 L13.5 10.8 Z" />
      <path d="M3.2 13.2 H12.8" />
    </svg>
  );
}

function OperativeIcon() {
  return (
    <svg className="cn-icon" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="5.4" r="2.6" />
      <path d="M3.2 13.4 C4 10.6 5.8 9.4 8 9.4 C10.2 9.4 12 10.6 12.8 13.4" />
    </svg>
  );
}

interface TeamPanelProps {
  team: Team;
  view: CodenamesView;
  viewer: CodenamesViewer;
  players: readonly CodenamesTablePlayer[];
  onPlayerClick: ((playerId: string) => void) | undefined;
  onHoverCard: (cardId: string | null) => void;
  onCounterHighlight: (team: Team, active: boolean) => void;
  labels: CodenamesLabels;
}

function TeamPanel({ team, view, viewer, players, onPlayerClick, onHoverCard, onCounterHighlight, labels }: TeamPanelProps) {
  const members = players.filter((player) => player.team === team);
  const captain = members.find((member) => member.role === 'captain');
  const operatives = members.filter((member) => member.role !== 'captain');
  const teamName = team === 'red' ? labels.redTeam : labels.blueTeam;
  const teamLog = [...view.turnLog].filter((record) => record.team === team).reverse();

  const renderMember = (member: CodenamesTablePlayer) => (
    <button
      className={`cn-player${viewer.playerId === member.id ? ' is-viewer' : ''}`}
      type="button"
      key={member.id}
      disabled={!onPlayerClick}
      onClick={() => onPlayerClick?.(member.id)}
    >
      <span className={`cn-player__status${member.connected ? ' is-online' : ''}`} />
      <span className="cn-player__name">{member.name}</span>
    </button>
  );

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
        <div className="cn-player-group">
          <h4 className="cn-player-group__title"><CaptainIcon />{labels.captainGroup}</h4>
          {captain ? renderMember(captain) : <span className="cn-team-panel__empty">—</span>}
        </div>
        <div className="cn-player-group">
          <h4 className="cn-player-group__title"><OperativeIcon />{labels.operativesGroup}</h4>
          {operatives.length > 0 ? operatives.map(renderMember) : (
            <span className="cn-team-panel__empty">{labels.emptyTeam}</span>
          )}
        </div>
      </div>

      <div
        className="cn-team-panel__count"
        onMouseEnter={() => onCounterHighlight(team, true)}
        onMouseLeave={() => onCounterHighlight(team, false)}
      >
        <strong>{view.remaining[team]}</strong>
        <span>{labels.wordsLeft}</span>
      </div>

      <div className="cn-team-panel__log">
        <h3 className="cn-team-panel__log-title">{labels.historyTitle}</h3>
        {teamLog.length === 0 ? (
          <span className="cn-team-panel__log-empty">{labels.noClues}</span>
        ) : (
          <ClueHistory
            records={teamLog}
            waitingLabel={labels.waitingPicks}
            skippedLabel={labels.skippedTurn}
            onHoverCard={onHoverCard}
          />
        )}
      </div>
    </aside>
  );
}

export function CodenamesArena({
  view,
  viewer,
  onAction,
  onRestart,
  gameId = 'current-match',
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
  const clueInputRef = useRef<HTMLInputElement>(null);
  const clueHintId = useId();
  const [boardScale, setBoardScale] = useState(1);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [clueText, setClueText] = useState('');
  const [clueInputError, setClueInputError] = useState<ClueInputError | null>(null);
  const [captainWaveActive, setCaptainWaveActive] = useState(false);
  const [counterHighlightActive, setCounterHighlightActive] = useState(false);
  const captainWaveStartRef = useRef<number | null>(null);
  const captainWaveEndRef = useRef<number | null>(null);
  const captainWaveSeenRef = useRef<Set<string>>(new Set());
  const localNow = useLocalNow(view.phase !== 'finished');
  const currentTime = now ?? localNow;
  const selectedCard = view.cards.find((card) => card.id === selectedCardId) ?? null;
  const isCaptain = viewer.role === 'captain';
  const isCaptainHighlightActive = captainWaveActive || counterHighlightActive;
  const isActivePlayer = viewer.team === view.activeTeam && viewer.role !== 'spectator';
  const canGiveClue = viewer.role === 'captain' && isActivePlayer && view.phase === 'clue';
  const remainingTeamWords = view.remaining[view.activeTeam];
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

  const clearCaptainWaveTimers = useCallback(() => {
    if (captainWaveStartRef.current !== null) {
      window.clearTimeout(captainWaveStartRef.current);
      captainWaveStartRef.current = null;
    }
    if (captainWaveEndRef.current !== null) {
      window.clearTimeout(captainWaveEndRef.current);
      captainWaveEndRef.current = null;
    }
  }, []);

  const cancelCaptainWave = useCallback(() => {
    clearCaptainWaveTimers();
    setCaptainWaveActive(false);
  }, [clearCaptainWaveTimers]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }

    const updateScale = () => {
      const { width, height } = viewport.getBoundingClientRect();
      const { paddingLeft, paddingRight, paddingTop, paddingBottom } = getComputedStyle(viewport);
      const availableWidth = Math.max(0, width - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight));
      const availableHeight = Math.max(0, height - Number.parseFloat(paddingTop) - Number.parseFloat(paddingBottom));
      const nextScale = Math.min(
        availableWidth / BOARD_WIDTH,
        availableHeight / BOARD_HEIGHT,
        MAX_BOARD_SCALE,
      );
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
    setClueText('');
    setClueInputError(null);
  }, [view.turn, viewer.playerId]);

  useEffect(() => {
    if (canGiveClue) {
      clueInputRef.current?.focus();
    }
  }, [canGiveClue]);

  useEffect(() => {
    cancelCaptainWave();
    setCounterHighlightActive(false);

    if (!isCaptain || !viewer.team) {
      return;
    }

    const waveKey = `${gameId}:${viewer.team}:true`;
    if (captainWaveSeenRef.current.has(waveKey)) {
      return;
    }

    captainWaveStartRef.current = window.setTimeout(() => {
      captainWaveSeenRef.current.add(waveKey);
      setCaptainWaveActive(true);
      captainWaveStartRef.current = null;
    }, 250);
    captainWaveEndRef.current = window.setTimeout(() => {
      setCaptainWaveActive(false);
      captainWaveEndRef.current = null;
    }, 1950);

    return clearCaptainWaveTimers;
  }, [gameId, viewer.playerId, viewer.role, viewer.team, isCaptain, cancelCaptainWave, clearCaptainWaveTimers]);

  const handleCounterHighlight = (team: Team, active: boolean) => {
    if (!isCaptain || viewer.team !== team) {
      return;
    }
    if (active && !window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      return;
    }
    setCounterHighlightActive(active);
  };

  const handleCardMouseEnter = (card: CodenamesView['cards'][number]) => {
    const isOwnHiddenCard = isCaptain && card.role === viewer.team && !card.revealed;
    if (captainWaveActive && !isOwnHiddenCard) {
      cancelCaptainWave();
    }
  };

  const handleCardClick = (cardId: string) => {
    if (!canSelect) {
      return;
    }

    const accepted = onAction({ type: 'toggle_ping', cardId });
    if (accepted !== false) {
      setSelectedCardId((current) => (current === cardId ? null : cardId));
    }
  };

  const handleClueChange = (event: ChangeEvent<HTMLInputElement>) => {
    cancelCaptainWave();
    setClueText(constrainClueInput(event.target.value));
    setClueInputError(null);
  };

  const handleClueSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parseClueInput(clueText, remainingTeamWords);

    if (parsed.error) {
      setClueInputError(parsed.error);
      return;
    }

    const accepted = onAction({
      type: 'submit_clue',
      word: parsed.value.word,
      count: parsed.value.count,
    });
    if (accepted !== false) {
      setClueText('');
      setClueInputError(null);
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
        onHoverCard={setHoveredCardId}
        onCounterHighlight={handleCounterHighlight}
        labels={labels}
      />
      <div className="cn-center">
        <header className="cn-table-status">
          <div className={`cn-phase cn-phase--${view.activeTeam}`}>
            <span>{view.phase === 'finished' ? labels.finished : teamLabel(view.activeTeam)}</span>
            <strong>{phaseLabel}</strong>
          </div>
          <time
            className={[
              'cn-timer',
              `cn-timer--${view.phase === 'finished' ? 'finished' : view.activeTeam}`,
              view.phase !== 'finished' && view.timer.endsAt - currentTime <= 10_000 ? 'is-urgent' : '',
            ].filter(Boolean).join(' ')}
          >
            {timeLabel}
          </time>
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
              {view.cards.map((card, index) => {
                const visibleKind = viewer.role === 'captain' || card.revealed || view.phase === 'finished'
                  ? card.role ?? null
                  : null;
                const pings = Object.entries(view.pings).filter(([, cardId]) => cardId === card.id);
                const isSelected = selectedCardId === card.id && canSelect;
                const hasPings = pings.length > 0 && !card.revealed && viewer.team !== null;
                const cardLabel = visibleKind ? `${card.text.raw}, ${KIND_LABELS[visibleKind]}` : card.text.raw;
                const isInteractive = canSelect && !card.revealed && view.phase !== 'finished';
                const textSize = getCardTextSize(card.text.raw);
                const isOwnHighlightedCard = isCaptainHighlightActive
                  && isCaptain
                  && card.role === viewer.team
                  && !card.revealed;
                const isCaptainDimmed = isCaptainHighlightActive
                  && isCaptain
                  && !isOwnHighlightedCard
                  && card.id !== hoveredCardId;
                const classes = [
                  'cn-card',
                  `cn-card--${visibleKind ?? 'closed'}`,
                  `cn-card--text-${textSize}`,
                  card.revealed ? 'is-revealed' : '',
                  card.revealed && viewer.role === 'captain' ? 'is-spent' : '',
                  hasPings ? `cn-card--ping-${viewer.team}` : '',
                  isSelected ? 'is-selected' : '',
                  isOwnHighlightedCard ? 'is-captain-highlight' : '',
                  isCaptainDimmed ? 'is-captain-dimmed' : '',
                  card.revealed && card.id === hoveredCardId ? 'is-history-hovered' : '',
                  !isInteractive ? 'is-disabled' : '',
                ].filter(Boolean).join(' ');

                return (
                  <div
                    className={classes}
                    role="gridcell"
                    key={card.id}
                    style={{
                      '--row': Math.floor(index / 5),
                      '--col': index % 5,
                    } as CSSProperties}
                    aria-label={cardLabel}
                    aria-pressed={isSelected}
                    aria-disabled={!isInteractive || undefined}
                    tabIndex={isInteractive ? 0 : undefined}
                    onClick={isInteractive ? () => handleCardClick(card.id) : undefined}
                    onMouseEnter={() => handleCardMouseEnter(card)}
                    onKeyDown={(event) => {
                      if (isInteractive && (event.key === 'Enter' || event.key === ' ')) {
                        event.preventDefault();
                        handleCardClick(card.id);
                      }
                    }}
                  >
                    <span className="cn-card__word">{card.text.formatted}</span>
                    {card.revealed && (
                      <span className="cn-card__done" aria-hidden="true"><CheckIcon /></span>
                    )}
                    {pings.length > 0 && !card.revealed && (
                      <span className="cn-card__pings" aria-label={`Меток: ${pings.length}`}>
                        {pings.slice(0, 3).map(([playerId]) => (
                          <span className="cn-ping" key={playerId}>{playerId.slice(0, 1).toUpperCase()}</span>
                        ))}
                      </span>
                    )}
                  </div>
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
              <input
                ref={clueInputRef}
                value={clueText}
                onChange={handleClueChange}
                onFocus={cancelCaptainWave}
                placeholder={labels.cluePlaceholder}
                maxLength={MAX_CLUE_LENGTH + 3}
                autoComplete="off"
                enterKeyHint="send"
                aria-label={labels.cluePlaceholder}
                aria-invalid={clueInputError ? true : undefined}
                aria-describedby={clueInputError ? clueHintId : undefined}
                className={clueInputError ? 'is-invalid' : undefined}
              />
              <button className="cn-primary-button" type="submit" disabled={!clueText.trim()}>{labels.submitClue}</button>
              {clueInputError && (
                <span className="cn-clue-hint" id={clueHintId} role="alert">
                  {clueInputError === 'spam'
                    ? labels.clueSpamHint
                    : clueInputError === 'length'
                      ? labels.clueLengthHint
                      : clueInputError === 'count'
                        ? labels.clueCountLimit(remainingTeamWords)
                        : labels.clueFormatHint}
                </span>
              )}
            </form>
          ) : canSelect ? (
            <div className="cn-selection-controls">
              <div className="cn-selection">
                <span>{labels.selectCard}</span>
                <strong>{selectedCard?.text.raw ?? '—'}</strong>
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
        onHoverCard={setHoveredCardId}
        onCounterHighlight={handleCounterHighlight}
        labels={labels}
      />
    </section>
  );
}

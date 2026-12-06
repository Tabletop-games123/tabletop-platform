import { useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentType, ReactElement, ReactNode } from 'react';

import {
  getHatRoundTitle,
  type HatAction,
  type HatTeamId,
  type HatView,
  type HatViewer,
  type HatWordOutcome,
} from '../core/index';

export type HatTooltipComponent = ComponentType<{ content: ReactNode; children: ReactElement }>;

export interface HatParticipant {
  id: string;
  name: string;
  color?: string;
  connected?: boolean;
  isHost?: boolean;
  supporter?: boolean;
}

export interface HatArenaProps {
  view: HatView;
  viewer: HatViewer;
  participants: readonly HatParticipant[];
  onAction: (action: HatAction) => void;
  onPlayerClick?: (playerId: string, anchor: HTMLElement, point?: { x: number; y: number }) => void;
  onNewGame?: () => void;
  /** Быстрые действия Хоста над столом (HostTableActions). */
  hostActions?: ReactNode;
  /** Дополнительные действия в правой части статус-полосы. */
  tableMetaActions?: ReactNode;
  rolesLocked?: boolean;
  onPlayerColorChange?: (playerId: string, color: string) => void;
  Tooltip?: HatTooltipComponent;
  serverTimeOffset?: number;
}

const TEAM_LABELS: Readonly<Record<HatTeamId, string>> = {
  red: 'Красные',
  blue: 'Синие',
  green: 'Зелёные',
  yellow: 'Жёлтые',
};

const TEAM_COLORS: Readonly<Record<HatTeamId, string>> = {
  red: 'var(--hat-red)',
  blue: 'var(--hat-blue)',
  green: 'var(--hat-green)',
  yellow: 'var(--hat-yellow)',
};

const COLOR_PRESETS = [
  '#8db99b',
  '#cf8880',
  '#83abc6',
  '#b4a0ff',
  '#f6c177',
  '#e089b4',
  '#7fd1c7',
  '#d2cfc7',
] as const;

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return min + ':' + String(sec).padStart(2, '0');
}

function formatDelta(value: number): string {
  if (value > 0) return '+' + value;
  return String(value);
}

function getHatWordSize(raw: string): 'lg' | 'md' | 'sm' {
  const len = Array.from(raw).length;
  if (len <= 10) return 'lg';
  if (len <= 14) return 'md';
  return 'sm';
}

function nextOutcome(current: HatWordOutcome): HatWordOutcome {
  if (current === 'guessed') return 'skipped';
  if (current === 'skipped') return 'timeout';
  return 'guessed';
}

function formatBalancedNickname(raw: string): { lines: string[]; compact: boolean } {
  const clean = raw.trim();
  const chars = Array.from(clean);
  if (chars.length <= 14) {
    return { lines: [clean], compact: false };
  }
  const spaceIndexes: number[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    if (clean[i] === ' ') spaceIndexes.push(i);
  }
  if (spaceIndexes.length === 0) {
    return { lines: [clean], compact: chars.length >= 16 };
  }
  let bestIdx = spaceIndexes[0]!;
  let bestScore = Infinity;
  for (const idx of spaceIndexes) {
    const top = clean.slice(0, idx).trim();
    const bottom = clean.slice(idx + 1).trim();
    if (!top || !bottom) continue;
    const topLen = Array.from(top).length;
    const bottomLen = Array.from(bottom).length;
    const penalty = topLen < bottomLen ? 100 : 0;
    const score = penalty + Math.abs(topLen - bottomLen);
    if (score < bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }
  const top = clean.slice(0, bestIdx).trim();
  const bottom = clean.slice(bestIdx + 1).trim();
  if (!top || !bottom) {
    return { lines: [clean], compact: chars.length >= 16 };
  }
  const maxLine = Math.max(Array.from(top).length, Array.from(bottom).length);
  return { lines: [top, bottom], compact: maxLine >= 16 };
}

function HatIcon() {
  return (
    <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 17h18" />
      <path d="M5 17l1.8-9.2A2 2 0 0 1 8.8 6h6.4a2 2 0 0 1 2 1.8L19 17" />
      <path d="M6.3 13h11.4" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg className="cn-timer-pause__icon" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3.5" y="3" width="3" height="10" rx="0.8" />
      <rect x="9.5" y="3" width="3" height="10" rx="0.8" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg className="cn-timer-pause__icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4.6 3.1 L12.9 8 L4.6 12.9 Z" />
    </svg>
  );
}

function TurnArrowIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M8.5 4 L16.5 12 L8.5 20" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <line x1="12" y1="18" x2="12" y2="21" />
    </svg>
  );
}

function HostIcon() {
  return (
    <svg className="hat-member__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3 L5.5 7 L5.5 12.5 C5.5 16.8 8.1 19.8 12 21 C15.9 19.8 18.5 16.8 18.5 12.5 L18.5 7 Z" />
    </svg>
  );
}

function SupporterIcon() {
  return (
    <svg className="hat-member__icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M1.6 15.8L3.5 12.1L8.4 14.1L8.1 18.6L1.6 15.8Z" />
      <path d="M4.2 11.2L8.0 9.6L11.1 16.1L9.2 18.2L9.4 13.4L4.2 11.2Z" />
      <path d="M16.9 6.8L20.5 8.2L17.9 9.4L16.9 6.8Z" />
      <path d="M20.8 9.0L22.4 12.6L18.5 14.3L17.6 10.3L20.8 9.0Z" />
      <path d="M7.6 6.8L10.2 5.7L15.4 16.5L13.7 19.6L7.6 6.8Z" />
      <path d="M11.1 5.3L14.4 4.0L19.6 14.8L16.3 16.1L11.1 5.3Z" />
      <path d="M16.5 17.0L19.8 15.6L20.2 17.3L14.8 19.8L16.5 17.0Z" />
    </svg>
  );
}

export function HatArena({
  view,
  viewer,
  participants,
  onAction,
  onPlayerClick,
  onNewGame,
  hostActions,
  tableMetaActions,
  rolesLocked = false,
  onPlayerColorChange,
  Tooltip,
  serverTimeOffset = 0,
}: HatArenaProps) {
  const Tip: HatTooltipComponent = Tooltip ?? ((({ children }) => children) as HatTooltipComponent);
  const [now, setNow] = useState(() => Date.now() + serverTimeOffset);
  const lastMarkAtRef = useRef(0);
  const [colorPickerMemberId, setColorPickerMemberId] = useState<string | null>(null);
  const colorPickerAnchorRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (view.phase !== 'explaining' || view.timer.paused) {
      setNow(Date.now() + serverTimeOffset);
      return;
    }
    const tick = () => setNow(Date.now() + serverTimeOffset);
    tick();
    const id = window.setInterval(tick, 120);
    return () => window.clearInterval(id);
  }, [view.phase, view.timer.paused, view.timer.endsAt, serverTimeOffset]);

  const remainingMs = useMemo(() => {
    if (view.phase === 'ready') return view.timer.durationMs;
    if (view.phase === 'review' || view.phase === 'finished') return 0;
    if (view.timer.paused) return view.timer.pausedRemainingMs ?? view.timer.durationMs;
    return Math.max(0, view.timer.endsAt - now);
  }, [view.phase, view.timer, now]);

  const progressPct = view.timer.durationMs > 0
    ? Math.max(0, Math.min(100, (remainingMs / view.timer.durationMs) * 100))
    : 0;

  const participantMap = useMemo(() => {
    const map = new Map<string, HatParticipant>();
    for (const p of participants) map.set(p.id, p);
    return map;
  }, [participants]);

  const activeExplainerName = view.activeExplainerId
    ? (participantMap.get(view.activeExplainerId)?.name ?? 'Игрок')
    : null;

  const markWord = (outcome: 'guessed' | 'skipped') => {
    const ts = Date.now();
    if (ts - lastMarkAtRef.current < 260) return;
    lastMarkAtRef.current = ts;
    onAction({ type: 'hat_mark_word', outcome });
  };

  // Горячие клавиши: A/← пропуск, D/→ угадали, Space старт/пауза/передать ход.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target?.isContentEditable);
      if (typing) return;

      if (view.phase === 'explaining' && view.isExplainer && !view.timer.paused) {
        if (event.code === 'KeyA' || event.key === 'ArrowLeft') {
          event.preventDefault();
          markWord('skipped');
          return;
        }
        if (event.code === 'KeyD' || event.key === 'ArrowRight') {
          event.preventDefault();
          markWord('guessed');
          return;
        }
      }

      if (event.code === 'Space') {
        // Не триггерим старт/паузу при фокусе на контроле или открытой модалке.
        const activeEl = document.activeElement as HTMLElement | null;
        const activeTag = activeEl?.tagName ?? '';
        const isInteractiveFocus = activeTag === 'BUTTON' || activeTag === 'A' || activeTag === 'SELECT' || activeTag === 'INPUT' || activeTag === 'TEXTAREA';
        const modalOpen = Boolean(document.querySelector('[role="dialog"], [aria-modal="true"]'));
        if (isInteractiveFocus || modalOpen) return;
        event.preventDefault();
        if (view.phase === 'ready' && view.canStartTurn) {
          onAction({ type: 'hat_start_turn' });
        } else if (view.phase === 'explaining' && view.canPause) {
          onAction({ type: 'hat_toggle_pause' });
        } else if (view.phase === 'review' && view.canFinishTurn) {
          onAction({ type: 'hat_finish_turn' });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view]);

  const isWarning = view.phase === 'explaining' && !view.timer.paused && remainingMs <= 10_000 && remainingMs > 5_000;
  const isUrgent = view.phase === 'explaining' && !view.timer.paused && remainingMs <= 5_000;
  const activeColor = TEAM_COLORS[view.activeTeam];
  const roundTitle = getHatRoundTitle(view.round);
  const deltaSignClass = view.turnDelta > 0 ? 'is-pos' : view.turnDelta < 0 ? 'is-neg' : '';

  const colorPickerMember = colorPickerMemberId ? (participantMap.get(colorPickerMemberId) ?? null) : null;

  const renderMember = (team: HatTeamId, memberId: string) => {
    const member = participantMap.get(memberId);
    const isExplainer = view.teams.find((t) => t.id === team)?.explainerId === memberId;
    const isMe = memberId === viewer.playerId;
    const isOffline = member ? member.connected === false : false;
    const formatted = formatBalancedNickname(member?.name ?? 'Игрок');
    const dot = (
      <span
        className={'hat-member__dot' + (isOffline ? ' is-offline' : '')}
        style={member?.color ? { backgroundColor: member.color } : undefined}
      />
    );

    return (
      <div
        key={memberId}
        className={'hat-member' + (isExplainer ? ' is-explainer' : '') + (isMe ? ' is-me' : '')}
      >
        {isMe && onPlayerColorChange ? (
          <Tip content="Цвет метки">
            <button
              type="button"
              ref={colorPickerAnchorRef}
              className="hat-member__dot-btn"
              aria-label={'Цвет метки игрока ' + (member?.name ?? '')}
              onClick={(event) => {
                event.stopPropagation();
                setColorPickerMemberId((cur) => (cur === memberId ? null : memberId));
              }}
            >
              {dot}
            </button>
          </Tip>
        ) : (
          <span className="hat-member__dot-btn hat-member__dot-btn--static" aria-hidden="true">{dot}</span>
        )}
        <button
          type="button"
          className="hat-member__select"
          onClick={(event) => onPlayerClick?.(memberId, event.currentTarget)}
          onContextMenu={(event) => {
            if (!onPlayerClick) return;
            event.preventDefault();
            onPlayerClick(memberId, event.currentTarget, { x: event.clientX, y: event.clientY });
          }}
        >
          <span className={'hat-member__name' + (formatted.compact ? ' hat-member__name--compact' : '')}>
            {formatted.lines.length > 1 ? (
              <>
                <span className="hat-member__name-line">{formatted.lines[0]}</span>
                <span className="hat-member__name-line">
                  {formatted.lines[1]}
                  {member?.supporter && (
                    <Tip content="Меценат">
                      <span className="hat-member__badge" aria-label="Меценат"><SupporterIcon /></span>
                    </Tip>
                  )}
                </span>
              </>
            ) : (
              <>
                {formatted.lines[0]}
                {member?.supporter && (
                  <Tip content="Меценат">
                    <span className="hat-member__badge" aria-label="Меценат"><SupporterIcon /></span>
                  </Tip>
                )}
              </>
            )}
          </span>
          {member?.isHost && (
            <Tip content="Хост">
              <span className="hat-member__badge" aria-label="Хост комнаты"><HostIcon /></span>
            </Tip>
          )}
          {isExplainer && (
            <Tip content="Объясняет в этом ходе">
              <span className="hat-member__badge" aria-label="Объясняет"><MicIcon /></span>
            </Tip>
          )}
        </button>
      </div>
    );
  };

  return (
    <section className={'hat-arena ui-canvas' + (view.phase === 'explaining' && view.isExplainer ? ' hat-arena--explaining' : '')} aria-label="Шляпа">
      {/* Левая колонка: Очередь команд */}
      <aside className="hat-sidebar hat-sidebar--teams ui-surface" aria-label="Очередь команд">
        <div className="hat-sidebar__head">
          <span className="hat-sidebar__title">Очередь команд</span>
        </div>
        <div className="hat-sidebar__scroll">
          {view.teams.map((team) => {
            const isActive = team.id === view.activeTeam && view.phase !== 'finished';
            const isWinner = view.phase === 'finished' && view.winner === team.id;
            const fillPct = Math.min(100, Math.round((team.score / Math.max(1, view.config.targetScore)) * 100));
            const isInTeam = team.memberIds.includes(viewer.playerId);
            const canJoin = !rolesLocked && !isInTeam;

            return (
              <section
                key={team.id}
                className={'hat-team hat-team--' + team.id + (isActive ? ' is-active' : '') + (isWinner ? ' is-winner' : '')}
              >
                <header className="hat-team__top">
                  <span className="hat-team__name">{TEAM_LABELS[team.id]}</span>
                  <span className="hat-team__top-right">
                    {isWinner ? (
                      <span className="ui-chip hat-team__pill">ПОБЕДА</span>
                    ) : isActive ? (
                      <span className="ui-chip hat-team__pill">ХОД</span>
                    ) : null}
                    {canJoin && (
                      <button
                        type="button"
                        className="hat-team__join-link"
                        onClick={() => onAction({ type: 'hat_join_team', team: team.id })}
                      >
                        Занять
                      </button>
                    )}
                  </span>
                </header>

                <div className="hat-team__score-row">
                  <span className="hat-team__score">{team.score}</span>
                  <span className="hat-team__target">/ {view.config.targetScore}</span>
                </div>

                <div className="hat-team__bar" aria-hidden="true">
                  <div className="hat-team__bar-fill" style={{ width: fillPct + '%' }} />
                </div>

                <div className="ui-divider" />

                <div className="hat-team__members">
                  {team.memberIds.length === 0 ? (
                    <span className="hat-team__empty">Свободно</span>
                  ) : (
                    team.memberIds.map((memberId) => renderMember(team.id, memberId))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </aside>

      {/* Центр: статус-полоса, стопка карт, кнопки действий */}
      <main className="hat-center">
        <header className="hat-table-status" aria-label={'Ход: ' + TEAM_LABELS[view.activeTeam]}>
          <div className="hat-status-host">
            {hostActions ?? <div className="hat-status-spacer" aria-hidden="true" />}
          </div>

          <div className="hat-timer-wrap">
            {view.phase !== 'finished' && (
              <span
                className={'hat-turn-arrow' + (!view.timer.paused && view.phase === 'explaining' ? ' is-pulsing' : ' is-static')}
                style={{ color: activeColor }}
                aria-hidden="true"
              >
                <TurnArrowIcon />
              </span>
            )}
            <span className="hat-timer-box">
              <time
                className={
                  'hat-timer ui-metric ui-metric--timer'
                  + (isWarning ? ' is-warning' : '')
                  + (isUrgent ? ' is-urgent' : '')
                  + (view.timer.paused ? ' is-paused' : '')
                }
              >
                {formatClock(remainingMs)}
              </time>
              {view.timer.paused && !viewer.isHost && view.phase !== 'ready' && (
                <span className="hat-timer-paused-badge" aria-hidden="true"><PauseIcon /></span>
              )}
            </span>
            {view.canPause && (
              <Tip content={view.timer.paused ? 'Продолжить' : 'Пауза'}>
                <button
                  type="button"
                  className={'hat-timer-pause ui-button ui-button--icon' + (view.timer.paused ? ' is-paused' : '')}
                  aria-label={view.timer.paused ? 'Снять таймер с паузы' : 'Поставить таймер на паузу'}
                  onClick={() => onAction({ type: 'hat_toggle_pause' })}
                >
                  {view.timer.paused ? <PlayIcon /> : <PauseIcon />}
                </button>
              </Tip>
            )}
          </div>

          <div className="hat-status-meta">
            {tableMetaActions ?? (
              <>
                <span className="ui-chip hat-round-chip">
                  {view.totalRounds === 3 ? 'Р' + view.round + '/3 · ' + roundTitle.toUpperCase() : 'ДО ' + view.config.targetScore}
                </span>
                <Tip content="Осталось слов в шляпе">
                  <span className="hat-words-chip">{view.wordsRemaining} / {view.wordsTotal}</span>
                </Tip>
              </>
            )}
          </div>
        </header>

        <section className="hat-stage" aria-live="polite">
          <div className="hat-deck">
            {view.phase === 'explaining' && view.isExplainer && view.currentWord ? (
              <div className="hat-card">
                <div className="hat-card__progress" aria-hidden="true">
                  <div className="hat-card__progress-fill" style={{ width: progressPct + '%', backgroundColor: activeColor }} />
                </div>
                <div className="hat-card__meta">
                  <span>СЛОВО #{view.currentWordIndex}</span>
                  <span>{roundTitle.toUpperCase()}</span>
                </div>
                <div className="hat-card__body">
                  <h1 className={'hat-card__word hat-card__word--' + getHatWordSize(view.currentWord)}>{view.currentWord}</h1>
                </div>
                <div className="hat-card__meta">
                  <span>В ШЛЯПЕ: {view.wordsRemaining}</span>
                  <span>ЗА ХОД: {formatDelta(view.turnDelta)}</span>
                </div>
              </div>
            ) : view.phase === 'explaining' ? (
              <div className="hat-card hat-card--back">
                <div className="hat-card__progress" aria-hidden="true">
                  <div className="hat-card__progress-fill" style={{ width: progressPct + '%', backgroundColor: activeColor }} />
                </div>
                <div className="hat-card__meta">
                  <span>СЛОВО #{view.currentWordIndex}</span>
                  <span>{roundTitle.toUpperCase()}</span>
                </div>
                <div className="hat-card__body">
                  <HatIcon />
                  <p className="hat-card__subtitle">
                    <strong>{activeExplainerName ?? 'Объясняющий'}</strong>{' '}
                    {view.timer.paused ? 'поставил(а) таймер на паузу' : 'объясняет…'}
                  </p>
                  <p className="hat-card__series">
                    {view.turnDelta > 0 ? '+' + view.turnDelta : view.turnDelta}
                  </p>
                  {view.timer.paused && view.canPause && (
                    <button
                      type="button"
                      className="ui-button ui-button--primary hat-card__cta"
                      onClick={() => onAction({ type: 'hat_toggle_pause' })}
                    >
                      Продолжить
                    </button>
                  )}
                </div>
                <div className="hat-card__meta">
                  <span>В ШЛЯПЕ: {view.wordsRemaining}</span>
                  <span>{view.timer.paused ? 'НА ПАУЗЕ' : 'ИДЁТ ХОД'}</span>
                </div>
              </div>
            ) : view.phase === 'ready' ? (
              <div className="hat-card hat-card--back">
                <div className="hat-card__meta">
                  <span>ХОД #{view.turnNumber}</span>
                  <span>{view.totalRounds === 3 ? 'РАУНД ' + view.round + ' · ' + roundTitle.toUpperCase() : 'ДО ' + view.config.targetScore}</span>
                </div>
                <div className="hat-card__body">
                  <span className="hat-card__team-dot" style={{ backgroundColor: activeColor }} aria-hidden="true" />
                  <h2 className="hat-card__team-title">{TEAM_LABELS[view.activeTeam]}</h2>
                  <p className="hat-card__subtitle">
                    {activeExplainerName ? 'Объясняет ' + activeExplainerName : 'Нажмите, чтобы вступить и начать'}
                  </p>
                  {view.canStartTurn ? (
                    <button
                      type="button"
                      className="ui-button ui-button--primary hat-card__cta"
                      onClick={() => onAction({ type: 'hat_start_turn' })}
                    >
                      Начать ход
                    </button>
                  ) : (
                    <p className="hat-card__subtitle">Ждём, пока {activeExplainerName ?? 'объясняющий'} начнёт ход…</p>
                  )}
                </div>
                <div className="hat-card__meta">
                  <span>В ШЛЯПЕ: {view.wordsRemaining}</span>
                  <span>ПРОПУСК: {view.config.skipPenalty}</span>
                </div>
              </div>
            ) : view.phase === 'review' ? (
              <div className="hat-stage-panel ui-surface">
                <div className={'hat-stage-panel__delta ' + deltaSignClass}>{formatDelta(view.turnDelta)} за ход</div>
                <p className="hat-stage-panel__hint">
                  Проверьте ленту справа — клик по слову меняет вердикт
                </p>
                {view.wordsRemaining === 0 && view.totalRounds === 3 && view.round < 3 && (
                  <span className="ui-chip hat-stage-panel__badge">Дальше — раунд {view.round + 1}</span>
                )}
                {view.canFinishTurn && (
                  <button
                    type="button"
                    className="ui-button ui-button--primary"
                    onClick={() => onAction({ type: 'hat_finish_turn' })}
                  >
                    Подтвердить и передать ход →
                  </button>
                )}
              </div>
            ) : (
              <div className="hat-stage-panel ui-surface">
                <h2 className="hat-stage-panel__title">
                  {view.winner === 'draw' ? 'НИЧЬЯ' : 'ПОБЕДА: ' + (view.winner ? TEAM_LABELS[view.winner] : '')}
                </h2>
                <div className="hat-stage-panel__scores">
                  {view.teams.map((team) => (
                    <span key={team.id} className="hat-stage-panel__score">
                      <span className="hat-stage-panel__dot" style={{ backgroundColor: TEAM_COLORS[team.id] }} aria-hidden="true" />
                      {TEAM_LABELS[team.id]}: {team.score}
                    </span>
                  ))}
                </div>
                {viewer.isHost && onNewGame && (
                  <button
                    type="button"
                    className="ui-button ui-button--primary"
                    onClick={onNewGame}
                  >
                    Новая партия
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        <footer className="hat-controls">
          {view.phase === 'explaining' && view.isExplainer ? (
            <>
              <button
                type="button"
                className="hat-action-btn hat-action-btn--skip"
                disabled={view.timer.paused || !view.canSkip}
                onClick={() => markWord('skipped')}
              >
                <span>← Пропуск ({view.config.skipPenalty})</span>
                <kbd className="hat-kbd">A</kbd>
              </button>
              <button
                type="button"
                className="hat-action-btn hat-action-btn--ok"
                disabled={view.timer.paused}
                onClick={() => markWord('guessed')}
              >
                <span>Угадали! → (+1)</span>
                <kbd className="hat-kbd">D</kbd>
              </button>
            </>
          ) : (
            <span className="hat-controls__hint">
              {view.phase === 'ready'
                ? 'A / ← пропуск, D / → угадали, Space старт/пауза.'
                : view.phase === 'review'
                  ? 'После разбора нажмите «Передать ход» (Space).'
                  : view.phase === 'explaining'
                    ? 'Слово скрыто от всех, кроме объясняющего.'
                    : 'Партия завершена.'}
            </span>
          )}
        </footer>
      </main>

      {/* Правая колонка: Лента хода */}
      <aside className="hat-sidebar hat-sidebar--log ui-surface" aria-label="Лента хода">
        <div className="hat-sidebar__head">
          <span className="hat-sidebar__title">Лента хода</span>
          <span className={'hat-delta-pill ' + deltaSignClass}>{formatDelta(view.turnDelta)} за ход</span>
        </div>
        <div className="ui-divider" />
        <div className="hat-sidebar__scroll">
          {view.turnLog.length === 0 ? (
            <div className="hat-log-empty">
              Здесь появятся слова текущего хода: угаданные (+1), пропущенные ({view.config.skipPenalty}) и неразыгранные (0).
            </div>
          ) : (
            view.turnLog.map((entry) => {
              const icon = entry.outcome === 'guessed' ? '✓' : entry.outcome === 'skipped' ? '✕' : '—';
              const editable = view.canReviewEdit;
              const item = (
                <button
                  type="button"
                  disabled={!editable}
                  className={'hat-log-item hat-log-item--' + entry.outcome + (editable ? ' is-editable' : '')}
                  onClick={() => {
                    if (!editable) return;
                    onAction({ type: 'hat_toggle_log_outcome', entryId: entry.id, outcome: nextOutcome(entry.outcome) });
                  }}
                >
                  <span className="hat-log-item__word">
                    <span aria-hidden="true">{icon}</span>
                    <span>{entry.word}</span>
                  </span>
                  <span className="hat-log-item__delta">{formatDelta(entry.delta)}</span>
                </button>
              );
              return editable ? (
                <Tip key={entry.id} content="Нажмите, чтобы изменить вердикт">{item}</Tip>
              ) : (
                <span key={entry.id} className="hat-log-item-wrap">{item}</span>
              );
            })
          )}
        </div>
      </aside>

      {colorPickerMember && colorPickerAnchorRef.current && (
        <div className="hat-color-picker" role="dialog" aria-label={'Цвет метки игрока ' + colorPickerMember.name}>
          {COLOR_PRESETS.map((hex) => (
            <button
              key={hex}
              type="button"
              className={'hat-color-picker__swatch' + (colorPickerMember.color === hex ? ' is-selected' : '')}
              style={{ backgroundColor: hex }}
              aria-label={'Выбрать цвет ' + hex}
              onClick={() => {
                onPlayerColorChange?.(colorPickerMember.id, hex);
                setColorPickerMemberId(null);
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}

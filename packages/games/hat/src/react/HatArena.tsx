import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentType, CSSProperties, FormEvent, ReactElement, ReactNode } from 'react';

import {
  DEFAULT_HAT_LABELS,
  type HatAction,
  type HatTeamId,
  type HatTurnLogEntry,
  type HatView,
  type HatViewer,
  type HatWordOutcome,
} from '../core/index';

export type HatTooltipComponent = ComponentType<{ content: ReactNode; children: ReactElement }>;

export interface HatParticipant {
  id: string;
  name: string;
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
  Tooltip?: HatTooltipComponent;
  serverTimeOffset?: number;
}

export { DEFAULT_HAT_LABELS };

const TEAM_LABELS: Readonly<Record<HatTeamId, string>> = {
  red: 'Красные',
  blue: 'Синие',
  green: 'Зелёные',
  yellow: 'Жёлтые',
};

const TEAM_SHORT_LABELS: Readonly<Record<HatTeamId, string>> = {
  red: 'КР',
  blue: 'СИН',
  green: 'ЗЕЛ',
  yellow: 'ЖЁЛ',
};

const TEAM_COLORS: Readonly<Record<HatTeamId, string>> = {
  red: 'var(--hat-red)',
  blue: 'var(--hat-blue)',
  green: 'var(--hat-green)',
  yellow: 'var(--hat-yellow)',
};

interface FlyingCard {
  uid: string;
  word: string;
  outcome: 'guessed' | 'skipped';
  isExplainer: boolean;
  flyX: string;
  flyY: string;
  flyRot: string;
  flyDur: string;
}

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function spawnFlyingCard(entry: HatTurnLogEntry, isExplainer: boolean): FlyingCard {
  const right = entry.outcome === 'guessed';
  const x = right ? randomBetween(115, 145) : -randomBetween(115, 145);
  const y = right ? randomBetween(-26, 22) : randomBetween(-24, 26);
  const rot = right ? randomBetween(10, 22) : -randomBetween(10, 22);
  const dur = isExplainer ? Math.round(randomBetween(420, 500)) : Math.round(randomBetween(680, 780));
  return {
    uid: `${entry.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    word: entry.word,
    outcome: entry.outcome === 'guessed' ? 'guessed' : 'skipped',
    isExplainer,
    flyX: `${x.toFixed(1)}%`,
    flyY: `${y.toFixed(1)}%`,
    flyRot: `${rot.toFixed(1)}deg`,
    flyDur: `${dur}ms`,
  };
}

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
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 17h18" />
      <path d="M5 17l1.8-9.2A2 2 0 0 1 8.8 6h6.4a2 2 0 0 1 2 1.8L19 17" />
      <path d="M6.3 13h11.4" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg className="hat-timer-pause__icon" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3.5" y="3" width="3" height="10" rx="0.8" />
      <rect x="9.5" y="3" width="3" height="10" rx="0.8" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg className="hat-timer-pause__icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4.6 3.1 L12.9 8 L4.6 12.9 Z" />
    </svg>
  );
}

function TurnArrowIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M15.5 4 L7.5 12 L15.5 20" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FlagIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 2.5v11" />
      <path d="M3 3h9l-1.8 2.8L12 8.5H3" />
    </svg>
  );
}

function HostIcon() {
  return (
    <svg className="hat-member__host-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 1.8 L13.4 4 V7.9 C13.4 11.2 11.1 13.5 8 14.5 C4.9 13.5 2.6 11.2 2.6 7.9 V4 Z" />
      <path d="M8 5.2 L8.8 6.9 L10.7 7.1 L9.3 8.4 L9.7 10.2 L8 9.3 L6.3 10.2 L6.7 8.4 L5.3 7.1 L7.2 6.9 Z" />
    </svg>
  );
}

function SupporterIcon() {
  return (
    <svg className="hat-member__supporter-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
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
  Tooltip,
  serverTimeOffset = 0,
}: HatArenaProps) {
  const Tip: HatTooltipComponent = Tooltip ?? ((({ children }) => children) as HatTooltipComponent);
  const [now, setNow] = useState(() => Date.now() + serverTimeOffset);
  const lastMarkAtRef = useRef(0);
  const [disputeDraftEntryId, setDisputeDraftEntryId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');

  // Tinder-анимация улетающих карточек (без реплея при F5).
  const seenLogIdsRef = useRef<Set<string> | null>(null);
  if (seenLogIdsRef.current === null) {
    seenLogIdsRef.current = new Set(view.turnLog.map((e) => e.id));
  }
  const [flyingCards, setFlyingCards] = useState<FlyingCard[]>([]);

  useEffect(() => {
    const seen = seenLogIdsRef.current!;
    const spawned: FlyingCard[] = [];
    for (const entry of view.turnLog) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      if (entry.outcome === 'guessed' || entry.outcome === 'skipped') {
        spawned.push(spawnFlyingCard(entry, view.isExplainer));
      }
    }
    if (spawned.length > 0) {
      setFlyingCards((prev) => [...prev, ...spawned].slice(-5));
    }
  }, [view.turnLog, view.isExplainer]);

  // Страховка на случай, если onAnimationEnd не сработает (например, вкладка в фоне).
  useEffect(() => {
    if (flyingCards.length === 0) return;
    const id = window.setTimeout(() => {
      setFlyingCards((prev) => prev.slice(1));
    }, 950);
    return () => window.clearTimeout(id);
  }, [flyingCards]);

  // Сбрасываем форму спора при выходе из review или появлении активного спора.
  useEffect(() => {
    if (view.phase !== 'review' || view.activeDispute !== null) {
      setDisputeDraftEntryId(null);
      setDisputeReason('');
    }
  }, [view.phase, view.activeDispute]);

  const needFastTick =
    (view.phase === 'explaining' && !view.timer.paused)
    || (view.phase === 'review' && !viewer.isHost && now < view.reviewUnlockAt);

  useEffect(() => {
    if (!needFastTick) {
      setNow(Date.now() + serverTimeOffset);
      return;
    }
    const tick = () => setNow(Date.now() + serverTimeOffset);
    tick();
    const id = window.setInterval(tick, 120);
    return () => window.clearInterval(id);
  }, [needFastTick, view.timer.endsAt, view.reviewUnlockAt, serverTimeOffset]);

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

  const activeTeamState = useMemo(
    () => view.teams.find((t) => t.id === view.activeTeam) ?? view.teams[0],
    [view.teams, view.activeTeam],
  );

  const activeExplainerName = view.activeExplainerId
    ? (participantMap.get(view.activeExplainerId)?.name ?? 'Игрок')
    : null;

  const skipCooldownMs = Math.max(0, view.skipCooldownUntil - now);
  const skipDisabled = view.timer.paused || !view.canSkip || skipCooldownMs > 0;
  const reviewGraceMs = !viewer.isHost && view.phase === 'review'
    ? Math.max(0, view.reviewUnlockAt - now)
    : 0;

  const markWord = useCallback((outcome: 'guessed' | 'skipped') => {
    if (outcome === 'skipped' && skipDisabled) return;
    if (outcome === 'guessed' && view.timer.paused) return;
    const ts = Date.now();
    if (ts - lastMarkAtRef.current < 240) return;
    lastMarkAtRef.current = ts;
    onAction({ type: 'hat_mark_word', outcome });
  }, [onAction, skipDisabled, view.timer.paused]);

  // Горячие клавиши: A/← пропуск, D/→ угадали, Space готов/пауза(хост)/передать ход.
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
        const activeEl = document.activeElement as HTMLElement | null;
        const activeTag = activeEl?.tagName ?? '';
        const isInteractiveFocus =
          activeTag === 'BUTTON' || activeTag === 'A' || activeTag === 'SELECT' || activeTag === 'INPUT' || activeTag === 'TEXTAREA';
        const modalOpen = Boolean(document.querySelector('[role="dialog"], [aria-modal="true"]'));
        if (isInteractiveFocus || modalOpen) return;
        event.preventDefault();
        if (view.phase === 'ready' && view.canToggleReady) {
          onAction({ type: 'hat_toggle_ready' });
        } else if (view.phase === 'explaining' && view.canPause) {
          onAction({ type: 'hat_toggle_pause' });
        } else if (view.phase === 'review' && view.canFinishTurn && reviewGraceMs <= 0) {
          onAction({ type: 'hat_finish_turn' });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view.phase, view.isExplainer, view.timer.paused, view.canToggleReady, view.canPause, view.canFinishTurn, reviewGraceMs, markWord, onAction]);

  const isWarning = view.phase === 'explaining' && !view.timer.paused && remainingMs <= 10_000 && remainingMs > 5_000;
  const isUrgent = view.phase === 'explaining' && !view.timer.paused && remainingMs <= 5_000;
  const activeColor = TEAM_COLORS[view.activeTeam];
  const deltaSignClass = view.turnDelta > 0 ? 'is-pos' : view.turnDelta < 0 ? 'is-neg' : '';
  const deckMode = view.phase === 'review' || view.phase === 'finished'
    ? ' hat-deck--panel'
    : (view.phase === 'explaining' && view.isExplainer && Boolean(view.currentWord))
      ? ' hat-deck--open'
      : ' hat-deck--back';

  const isViewerReady = view.readyPlayerIds.includes(viewer.playerId);
  const lastLogEntry = view.turnLog.length > 0 ? view.turnLog[view.turnLog.length - 1] : null;

  const handleSubmitDispute = (event: FormEvent) => {
    event.preventDefault();
    if (!disputeDraftEntryId) return;
    onAction({
      type: 'hat_file_dispute',
      entryId: disputeDraftEntryId,
      ...(disputeReason.trim() ? { reason: disputeReason.trim() } : {}),
    });
    setDisputeDraftEntryId(null);
    setDisputeReason('');
  };

  const renderMember = (teamId: HatTeamId, memberId: string, isExplainer: boolean) => {
    const member = participantMap.get(memberId);
    const isMe = memberId === viewer.playerId;
    const isOnline = member ? member.connected !== false : true;
    const formatted = formatBalancedNickname(member?.name ?? 'Игрок');

    const row = (
      <div
        key={memberId}
        className={'hat-member' + (isExplainer ? ' is-explainer' : '') + (isMe ? ' is-me' : '')}
      >
        <span className="hat-member__status-wrap" aria-hidden="true">
          <span className={'hat-member__status' + (isOnline ? ' is-online' : '')} />
        </span>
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
                      <span className="hat-member__supporter" aria-label="Меценат"><SupporterIcon /></span>
                    </Tip>
                  )}
                </span>
              </>
            ) : (
              <>
                {formatted.lines[0]}
                {member?.supporter && (
                  <Tip content="Меценат">
                    <span className="hat-member__supporter" aria-label="Меценат"><SupporterIcon /></span>
                  </Tip>
                )}
              </>
            )}
          </span>
          {member?.isHost && (
            <Tip content="Хост">
              <span className="hat-member__host" aria-label="Хост комнаты"><HostIcon /></span>
            </Tip>
          )}
        </button>
      </div>
    );

    if (isExplainer) {
      return (
        <Tip key={`${teamId}-${memberId}`} content="Объясняет в этом ходе">
          {row}
        </Tip>
      );
    }
    return row;
  };

  const skipTooltip = view.freeSkipsLeft === 0
    ? 'Лимит бесплатных пропусков исчерпан'
    : skipCooldownMs > 0
      ? 'Подождите секунду перед следующим пропуском'
      : null;

  const skipButton = (
    <button
      type="button"
      className={
        'ui-button hat-action-btn hat-action-btn--skip '
        + (view.config.skipPenalty === -1 ? 'ui-button--screen-danger' : 'ui-button--secondary')
      }
      disabled={skipDisabled}
      onClick={() => markWord('skipped')}
    >
      <span>
        ← Пропуск
        {view.config.skipPenalty === -1
          ? ' (−1)'
          : view.freeSkipsLeft !== null
            ? ` (${view.freeSkipsLeft})`
            : ''}
      </span>
      <kbd className="hat-kbd">A</kbd>
    </button>
  );

  return (
    <section
      className={
        'hat-arena ui-canvas hat-arena--teams-' + view.teams.length
        + (view.phase === 'explaining' && view.isExplainer ? ' hat-arena--explaining' : '')
      }
      aria-label="Шляпа"
    >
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
            const canJoin = (!rolesLocked || viewer.isHost || view.phase === 'finished') && !isInTeam;

            // Объясняющий всегда рендерится первым.
            const orderedMemberIds = team.explainerId && team.memberIds.includes(team.explainerId)
              ? [team.explainerId, ...team.memberIds.filter((id) => id !== team.explainerId)]
              : team.memberIds;

            return (
              <section
                key={team.id}
                className={'hat-team hat-team--' + team.id + (isActive ? ' is-active' : '') + (isWinner ? ' is-winner' : '')}
              >
                <header className="hat-team__top">
                  <span className="hat-team__name">{TEAM_LABELS[team.id]}</span>
                  <span className="hat-team__top-right">
                    <span className="hat-team__score-inline">
                      <strong className="hat-team__score-val">{team.score}</strong>
                      <span className="hat-team__score-max">/{view.config.targetScore}</span>
                    </span>
                    {isWinner ? (
                      <span className="ui-chip hat-team__pill">ПОБЕДА</span>
                    ) : isActive ? (
                      <span className="ui-chip hat-team__pill">ХОД</span>
                    ) : null}
                  </span>
                </header>

                <div className="hat-team__progress" aria-hidden="true">
                  <div className="hat-team__progress-fill" style={{ width: fillPct + '%' }} />
                </div>

                {canJoin && (
                  <div className="hat-team__join-row">
                    <button
                      type="button"
                      className="hat-team__join-link"
                      onClick={() => onAction({ type: 'hat_join_team', team: team.id })}
                    >
                      Занять
                    </button>
                  </div>
                )}

                <div className="hat-team__members">
                  {orderedMemberIds.length === 0 ? (
                    <span className="hat-team__empty">Свободно</span>
                  ) : (
                    orderedMemberIds.map((memberId) =>
                      renderMember(team.id, memberId, team.explainerId === memberId),
                    )
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </aside>

      {/* Центр: статус-полоса, стопка карт / разбор, кнопки действий */}
      <main className="hat-center">
        {/* Мобильная компактная полоса команд в explaining для объясняющего */}
        {view.phase === 'explaining' && view.isExplainer && (
          <div className="hat-mobile-scores" aria-label="Счёт команд">
            {view.teams.map((team) => (
              <span
                key={team.id}
                className={'hat-mobile-score hat-mobile-score--' + team.id + (team.id === view.activeTeam ? ' is-active' : '')}
              >
                <span>{TEAM_SHORT_LABELS[team.id]}</span>
                <strong>{team.score}</strong>
              </span>
            ))}
          </div>
        )}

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
              {view.timer.paused && !view.canPause && view.phase === 'explaining' && (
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
              view.freeSkipsLeft !== null && view.phase === 'explaining' ? (
                <Tip content="Осталось бесплатных пропусков в этом ходе">
                  <span className="hat-meta-chip">
                    Пропуски: {view.freeSkipsLeft}/{view.config.freeSkipsPerTurn}
                  </span>
                </Tip>
              ) : null
            )}
          </div>
        </header>

        <section className="hat-stage" aria-live="polite">
          <div className={'hat-deck' + deckMode}>
            {view.phase === 'explaining' && view.isExplainer && view.currentWord ? (
              <div className="hat-card">
                <div className="hat-card__progress" aria-hidden="true">
                  <div className="hat-card__progress-fill" style={{ width: progressPct + '%', backgroundColor: activeColor }} />
                </div>
                <div className="hat-card__meta">
                  <span>#{view.currentWordIndex}</span>
                </div>
                <div className="hat-card__body">
                  <h1 className={'hat-card__word hat-card__word--' + getHatWordSize(view.currentWord)}>
                    {view.currentWord}
                  </h1>
                </div>
              </div>
            ) : view.phase === 'explaining' ? (
              <div className="hat-card hat-card--back">
                <div className="hat-card__progress" aria-hidden="true">
                  <div className="hat-card__progress-fill" style={{ width: progressPct + '%', backgroundColor: activeColor }} />
                </div>
                <div className="hat-card__body">
                  <HatIcon />
                  <p className="hat-card__subtitle">
                    {view.timer.paused
                      ? 'Таймер на паузе'
                      : (<><strong>{activeExplainerName ?? 'Объясняющий'}</strong> объясняет…</>)}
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
              </div>
            ) : view.phase === 'ready' ? (
              <div className="hat-card hat-card--back">
                <div className="hat-card__meta">
                  <span>ХОД #{view.turnNumber}</span>
                </div>
                <div className="hat-card__body">
                  <span className="hat-card__team-accent" style={{ backgroundColor: activeColor }} aria-hidden="true" />
                  <h2 className="hat-card__team-title">{TEAM_LABELS[view.activeTeam]}</h2>
                  {activeTeamState && activeTeamState.memberIds.length > 0 ? (
                    <ul className="hat-ready-roster" aria-label="Готовность команды">
                      {activeTeamState.memberIds.map((memberId) => {
                        const isReady = view.readyPlayerIds.includes(memberId);
                        const isExp = activeTeamState.explainerId === memberId;
                        const name = participantMap.get(memberId)?.name ?? 'Игрок';
                        return (
                          <li key={memberId} className={'hat-ready-roster__item' + (isReady ? ' is-ready' : '')}>
                            <span className="hat-ready-roster__mark" aria-hidden="true">
                              {isReady ? '✓' : '○'}
                            </span>
                            <span className="hat-ready-roster__name">{name}</span>
                            {isExp && <span className="hat-ready-roster__role">объясняет</span>}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="hat-card__subtitle">Выберите команду слева</p>
                  )}
                </div>
              </div>
            ) : view.phase === 'review' ? (
              <div className="hat-review-card ui-surface">
                <header className="hat-review-card__head">
                  <div className="hat-review-card__title">
                    <span className="hat-review-card__dot" style={{ backgroundColor: activeColor }} aria-hidden="true" />
                    <strong>Разбор хода · {TEAM_LABELS[view.activeTeam]}</strong>
                  </div>
                  <span className={'hat-review-card__delta ' + deltaSignClass}>
                    {formatDelta(view.turnDelta)} за ход
                  </span>
                </header>
                <div className="ui-divider" />
                <div className="hat-review-card__list">
                  {view.turnLog.length === 0 ? (
                    <div className="hat-log-empty">За ход не сыграно ни одного слова</div>
                  ) : (
                    view.turnLog.map((entry) => {
                      const icon = entry.outcome === 'guessed' ? '✓' : entry.outcome === 'skipped' ? '✕' : '—';
                      const canEditRow = view.canReviewEdit;
                      const canDisputeRow = view.canFileDispute && entry.outcome === 'guessed' && !entry.disputeStatus;
                      const isDisputingThis = disputeDraftEntryId === entry.id;

                      return (
                        <div key={entry.id} className="hat-review-row-wrap">
                          <div className={'hat-review-row hat-review-row--' + entry.outcome}>
                            <span className="hat-review-row__word">
                              <span className={'hat-log-marker hat-log-marker--' + entry.outcome} aria-hidden="true">{icon}</span>
                              <span>{entry.word}</span>
                            </span>
                            <div className="hat-review-row__right">
                              {entry.disputeStatus && (
                                <span className={'hat-dispute-tag hat-dispute-tag--' + entry.disputeStatus}>
                                  {entry.disputeStatus === 'pending'
                                    ? 'На рассмотрении'
                                    : entry.disputeStatus === 'upheld'
                                      ? 'Очко снято'
                                      : 'Отклонено'}
                                </span>
                              )}
                              {canEditRow ? (
                                <div className="hat-review-toggle" role="group" aria-label={'Исход слова ' + entry.word}>
                                  <Tip content="Угадано (+1)">
                                    <button
                                      type="button"
                                      className={'hat-review-toggle__btn' + (entry.outcome === 'guessed' ? ' is-selected is-ok' : '')}
                                      onClick={() => onAction({ type: 'hat_toggle_log_outcome', entryId: entry.id, outcome: 'guessed' })}
                                    >
                                      ✓
                                    </button>
                                  </Tip>
                                  <Tip content={`Пропуск (${view.config.skipPenalty})`}>
                                    <button
                                      type="button"
                                      className={'hat-review-toggle__btn' + (entry.outcome === 'skipped' ? ' is-selected is-skip' : '')}
                                      onClick={() => onAction({ type: 'hat_toggle_log_outcome', entryId: entry.id, outcome: 'skipped' })}
                                    >
                                      ✕
                                    </button>
                                  </Tip>
                                  <Tip content="Без очков (0)">
                                    <button
                                      type="button"
                                      className={'hat-review-toggle__btn' + (entry.outcome === 'timeout' ? ' is-selected' : '')}
                                      onClick={() => onAction({ type: 'hat_toggle_log_outcome', entryId: entry.id, outcome: 'timeout' })}
                                    >
                                      —
                                    </button>
                                  </Tip>
                                </div>
                              ) : (
                                <span className={'hat-log-delta hat-log-delta--' + entry.outcome}>
                                  {formatDelta(entry.delta)}
                                </span>
                              )}
                              {canDisputeRow && (
                                <Tip content="Оспорить слово">
                                  <button
                                    type="button"
                                    className={'hat-dispute-trigger' + (isDisputingThis ? ' is-open' : '')}
                                    aria-label={'Оспорить слово ' + entry.word}
                                    onClick={() => {
                                      setDisputeDraftEntryId(isDisputingThis ? null : entry.id);
                                      setDisputeReason('');
                                    }}
                                  >
                                    <FlagIcon />
                                  </button>
                                </Tip>
                              )}
                            </div>
                          </div>

                          {isDisputingThis && (
                            <form className="hat-dispute-form" onSubmit={handleSubmitDispute}>
                              <input
                                type="text"
                                className="hat-dispute-form__input"
                                value={disputeReason}
                                maxLength={200}
                                placeholder="Причина спора (необязательно)…"
                                aria-label="Причина спора"
                                autoFocus
                                onChange={(e) => setDisputeReason(e.target.value)}
                              />
                              <button type="submit" className="ui-button ui-button--screen-danger ui-button--sm">
                                Оспорить
                              </button>
                              <button
                                type="button"
                                className="ui-button ui-button--ghost ui-button--sm"
                                onClick={() => setDisputeDraftEntryId(null)}
                              >
                                Отмена
                              </button>
                            </form>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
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
              </div>
            )}

            {/* Неблокирующий слой Tinder-вылета карточек (влево / вправо) */}
            {flyingCards.length > 0 && (
              <div className="hat-fly-layer" aria-hidden="true">
                {flyingCards.map((card) => {
                  const style = {
                    '--fly-x': card.flyX,
                    '--fly-y': card.flyY,
                    '--fly-rot': card.flyRot,
                    '--fly-dur': card.flyDur,
                  } as CSSProperties;
                  return (
                    <div
                      key={card.uid}
                      className={
                        'hat-fly-card hat-fly-card--' + card.outcome
                        + (card.isExplainer ? ' is-explainer-fly' : ' is-viewer-fly')
                      }
                      style={style}
                      onAnimationEnd={() => {
                        setFlyingCards((prev) => prev.filter((item) => item.uid !== card.uid));
                      }}
                    >
                      <span className={'hat-fly-card__stamp hat-fly-card__stamp--' + card.outcome}>
                        {card.outcome === 'guessed' ? '✓ +1' : '✕ ПРОПУСК'}
                      </span>
                      <span className={'hat-card__word hat-card__word--' + getHatWordSize(card.word)}>
                        {card.word}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Мобильная строка последнего сыгранного слова для объясняющего */}
          {view.phase === 'explaining' && view.isExplainer && lastLogEntry && (
            <div className="hat-mobile-last-word">
              <span className={'hat-log-marker hat-log-marker--' + lastLogEntry.outcome} aria-hidden="true">
                {lastLogEntry.outcome === 'guessed' ? '✓' : '✕'}
              </span>
              <span>{lastLogEntry.word}</span>
              <span className={'hat-log-delta hat-log-delta--' + lastLogEntry.outcome}>
                {formatDelta(lastLogEntry.delta)}
              </span>
            </div>
          )}
        </section>

        <footer className="hat-controls">
          {view.phase === 'explaining' && view.isExplainer ? (
            <>
              {skipTooltip ? <Tip content={skipTooltip}>{skipButton}</Tip> : skipButton}
              <button
                type="button"
                className="ui-button ui-button--primary hat-action-btn hat-action-btn--ok"
                disabled={view.timer.paused}
                onClick={() => markWord('guessed')}
              >
                <span>Угадали! (+1)</span>
                <kbd className="hat-kbd">D</kbd>
              </button>
            </>
          ) : view.phase === 'ready' ? (
            <div className="hat-ready-controls">
              {view.canToggleReady ? (
                <button
                  type="button"
                  className={
                    'ui-button hat-ready-btn '
                    + (isViewerReady ? 'is-voted is-voted--' + view.activeTeam : 'ui-button--primary')
                  }
                  onClick={() => onAction({ type: 'hat_toggle_ready' })}
                >
                  <span>{isViewerReady ? 'Готов ✓' : 'Готов к ходу'}</span>
                  <span className="hat-ready-btn__votes">
                    {view.readyPlayerIds.length > 0 && (
                      <span className="hat-ready-btn__dots" aria-hidden="true">
                        {view.readyPlayerIds.map((id) => (
                          <span key={id} className="hat-ready-btn__dot" style={{ backgroundColor: activeColor }} />
                        ))}
                      </span>
                    )}
                    <span className="hat-ready-btn__count">
                      {view.readyPlayerIds.length}/{Math.max(1, view.requiredReadyCount)}
                    </span>
                  </span>
                </button>
              ) : (
                <span className="hat-controls__hint">
                  Ждём готовность команды «{TEAM_LABELS[view.activeTeam]}» ({view.readyPlayerIds.length}/{Math.max(1, view.requiredReadyCount)})
                </span>
              )}
              {view.canForceStart && (
                <Tip content="Принудительный старт Хоста">
                  <button
                    type="button"
                    className="ui-button ui-button--secondary hat-force-start-btn"
                    onClick={() => onAction({ type: 'hat_force_start_turn' })}
                  >
                    Начать сейчас
                  </button>
                </Tip>
              )}
            </div>
          ) : view.phase === 'review' && view.activeDispute ? (
            <div className="hat-dispute-bar" role="status" aria-live="polite">
              <div className="hat-dispute-bar__info">
                <span className="hat-dispute-bar__dot" style={{ backgroundColor: activeColor }} aria-hidden="true" />
                <strong className="hat-dispute-bar__word">«{view.activeDispute.word}»</strong>
                <span className="hat-dispute-bar__meta">
                  {viewer.isHost
                    ? `${view.activeDispute.filedByLabel}${view.activeDispute.reason ? ' · ' + view.activeDispute.reason : ''}`
                    : 'Спор — решение у Хоста'}
                </span>
              </div>
              {viewer.isHost && (
                <div className="hat-dispute-bar__actions">
                  <button
                    type="button"
                    className="ui-button ui-button--screen-danger hat-dispute-bar__btn"
                    onClick={() => onAction({ type: 'hat_resolve_dispute', disputeId: view.activeDispute!.id, uphold: true })}
                  >
                    Снять очко
                  </button>
                  <button
                    type="button"
                    className="ui-button ui-button--screen-warn hat-dispute-bar__btn"
                    onClick={() => onAction({ type: 'hat_resolve_dispute', disputeId: view.activeDispute!.id, uphold: false })}
                  >
                    Отклонить
                  </button>
                </div>
              )}
            </div>
          ) : view.phase === 'review' && view.canFinishTurn ? (
            <button
              type="button"
              className="ui-button ui-button--primary hat-controls__cta"
              disabled={reviewGraceMs > 0}
              onClick={() => onAction({ type: 'hat_finish_turn' })}
            >
              {reviewGraceMs > 0
                ? `Передать ход (${Math.ceil(reviewGraceMs / 1000)}с)`
                : 'Передать ход →'}
            </button>
          ) : view.phase === 'review' ? (
            <span className="hat-controls__hint">Проверка ленты хода…</span>
          ) : view.phase === 'finished' && viewer.isHost && onNewGame ? (
            <button
              type="button"
              className="ui-button ui-button--primary hat-controls__cta"
              onClick={onNewGame}
            >
              Новая партия
            </button>
          ) : view.phase === 'finished' ? (
            <span className="hat-controls__hint">Партия завершена.</span>
          ) : null}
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
            <div className="hat-log-empty">Пока без слов</div>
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
                    <span className={'hat-log-marker hat-log-marker--' + entry.outcome} aria-hidden="true">{icon}</span>
                    <span className="hat-log-item__text">{entry.word}</span>
                  </span>
                  <span className="hat-log-item__right">
                    {entry.disputeStatus === 'pending' && (
                      <span className="hat-log-dispute hat-log-dispute--pending">Спор</span>
                    )}
                    {entry.disputeStatus === 'upheld' && (
                      <span className="hat-log-dispute hat-log-dispute--upheld">Снято</span>
                    )}
                    <span className={'hat-log-delta hat-log-delta--' + entry.outcome}>{formatDelta(entry.delta)}</span>
                  </span>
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
    </section>
  );
}

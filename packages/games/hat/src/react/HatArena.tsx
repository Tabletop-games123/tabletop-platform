import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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

export { DEFAULT_HAT_LABELS };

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

const RIGHT_FLY_PATTERNS = [
  'hat-fly--right-flick',
  'hat-fly--right-toss',
  'hat-fly--right-slide',
  'hat-fly--right-pop',
  'hat-fly--right-arc',
  'hat-fly--right-zoom',
] as const;

const LEFT_FLY_PATTERNS = [
  'hat-fly--left-drop',
  'hat-fly--left-snap',
  'hat-fly--left-sweep',
  'hat-fly--left-flip',
  'hat-fly--left-sink',
  'hat-fly--left-whip',
] as const;

type FlyPatternClass =
  | (typeof RIGHT_FLY_PATTERNS)[number]
  | (typeof LEFT_FLY_PATTERNS)[number];

interface FlyingCard {
  uid: string;
  word: string;
  outcome: 'guessed' | 'skipped';
  isExplainer: boolean;
  pattern: FlyPatternClass;
  flyDur: string;
}

interface HostConfirmState {
  title: string;
  action: HatAction;
}

function randomIntBetween(min: number, max: number): number {
  return Math.round(min + Math.random() * (max - min));
}

function pickNonRepeatingIndex(length: number, lastIndex: number): number {
  if (length <= 1) return 0;
  const candidates: number[] = [];
  for (let i = 0; i < length; i += 1) {
    if (i !== lastIndex) candidates.push(i);
  }
  return candidates[Math.floor(Math.random() * candidates.length)]!;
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

const RU_VOWELS = /[аеёиоуыэюяАЕЁИОУЫЭЮЯ]/;
const NO_BREAK_BEFORE = /[ьъйЬЪЙ]/;

function findRussianSyllableBreaks(word: string): number[] {
  const chars = Array.from(word);
  const len = chars.length;
  if (len < 6) return [];
  const isVowel = (idx: number) => RU_VOWELS.test(chars[idx] ?? '');
  const hasVowel = (from: number, to: number) => {
    for (let i = from; i < to; i += 1) {
      if (isVowel(i)) return true;
    }
    return false;
  };
  const breaks: number[] = [];
  for (let i = 3; i <= len - 3; i += 1) {
    const prev = chars[i - 1] ?? '';
    const curr = chars[i] ?? '';
    if (NO_BREAK_BEFORE.test(curr)) continue;
    if (!hasVowel(0, i) || !hasVowel(i, len)) continue;
    if (isVowel(i - 1) && !isVowel(i) && i + 1 < len && isVowel(i + 1)) {
      breaks.push(i);
    } else if (NO_BREAK_BEFORE.test(prev)) {
      breaks.push(i);
    } else if (!isVowel(i - 1) && !isVowel(i)) {
      breaks.push(i);
    } else if (isVowel(i - 1) && isVowel(i)) {
      breaks.push(i);
    }
  }
  return breaks;
}

function formatHatCardWord(raw: string): { text: string; size: 'lg' | 'md' } {
  const clean = raw
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/gu, ' ')
    .trim();

  if (clean.includes(' ')) {
    const spaceIndexes: number[] = [];
    for (let i = 0; i < clean.length; i += 1) {
      if (clean[i] === ' ') spaceIndexes.push(i);
    }
    let bestIdx = spaceIndexes[0]!;
    let bestScore = Infinity;
    for (const idx of spaceIndexes) {
      const top = clean.slice(0, idx).trim();
      const bottom = clean.slice(idx + 1).trim();
      if (!top || !bottom) continue;
      const topLen = Array.from(top).length;
      const bottomLen = Array.from(bottom).length;
      const score = Math.abs(topLen - bottomLen) + (topLen < bottomLen ? 0.5 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    }
    const top = clean.slice(0, bestIdx).trim();
    const bottom = clean.slice(bestIdx + 1).trim();
    return { text: top && bottom ? `${top}\n${bottom}` : clean, size: 'md' };
  }

  const chars = Array.from(clean);
  if (chars.length <= 10) return { text: clean, size: 'lg' };
  if (chars.length <= 13) return { text: clean, size: 'md' };

  const dashIdx = chars.indexOf('-');
  if (dashIdx >= 3 && chars.length - dashIdx - 1 >= 3) {
    return {
      text: `${chars.slice(0, dashIdx + 1).join('')}\n${chars.slice(dashIdx + 1).join('')}`,
      size: 'md',
    };
  }

  const breaks = findRussianSyllableBreaks(clean);
  if (breaks.length === 0) return { text: clean, size: 'md' };

  const mid = chars.length / 2;
  let bestBreak = breaks[0]!;
  let bestDist = Infinity;
  for (const pos of breaks) {
    const dist = Math.abs(pos - mid);
    if (dist < bestDist) {
      bestDist = dist;
      bestBreak = pos;
    }
  }

  return {
    text: `${chars.slice(0, bestBreak).join('')}-\n${chars.slice(bestBreak).join('')}`,
    size: 'md',
  };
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

function PassTurnIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8h10" />
      <path d="M9 4l4 4-4 4" />
    </svg>
  );
}

function ReplayTurnIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8a5 5 0 1 0 1.4-3.5L3 6" />
      <path d="M3 2.5V6h3.5" />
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

function HatProgressDivider({
  endless,
  goalMode,
  score,
  targetScore,
  completedSegments,
  totalSegments,
  isActive,
}: {
  endless: boolean;
  goalMode: 'score' | 'rounds';
  score: number;
  targetScore: number;
  completedSegments: number;
  totalSegments: number;
  isActive: boolean;
}) {
  if (endless) {
    return <div className="hat-progress hat-progress--endless" aria-hidden="true" />;
  }
  if (goalMode === 'rounds' && totalSegments > 0) {
    const style = { '--segments': totalSegments } as CSSProperties;
    return (
      <div className="hat-progress hat-progress--segmented" style={style} aria-hidden="true">
        {Array.from({ length: totalSegments }, (_, idx) => {
          const stateClass = idx < completedSegments
            ? ' is-done'
            : isActive && idx === completedSegments
              ? ' is-current'
              : '';
          return <span key={idx} className={'hat-progress__seg' + stateClass} />;
        })}
      </div>
    );
  }
  const pct = Math.min(100, Math.round((score / Math.max(1, targetScore)) * 100));
  return (
    <div className="hat-progress" aria-hidden="true">
      <div className="hat-progress__fill" style={{ width: pct + '%' }} />
    </div>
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
  const [hostConfirm, setHostConfirm] = useState<HostConfirmState | null>(null);

  // 12 физических паттернов вылета карточек (6 вправо / 6 влево без повтора подряд, без реплея при F5).
  const seenLogIdsRef = useRef<Set<string> | null>(null);
  if (seenLogIdsRef.current === null) {
    seenLogIdsRef.current = new Set(view.turnLog.map((e) => e.id));
  }
  const lastRightPatternRef = useRef(-1);
  const lastLeftPatternRef = useRef(-1);
  const [flyingCards, setFlyingCards] = useState<FlyingCard[]>([]);

  useLayoutEffect(() => {
    const prevSeen = seenLogIdsRef.current!;
    const spawned: FlyingCard[] = [];
    for (const entry of view.turnLog) {
      if (prevSeen.has(entry.id)) continue;
      if (entry.outcome === 'guessed' || entry.outcome === 'skipped') {
        const isGuessed = entry.outcome === 'guessed';
        let pattern: FlyPatternClass;
        if (isGuessed) {
          const idx = pickNonRepeatingIndex(RIGHT_FLY_PATTERNS.length, lastRightPatternRef.current);
          lastRightPatternRef.current = idx;
          pattern = RIGHT_FLY_PATTERNS[idx]!;
        } else {
          const idx = pickNonRepeatingIndex(LEFT_FLY_PATTERNS.length, lastLeftPatternRef.current);
          lastLeftPatternRef.current = idx;
          pattern = LEFT_FLY_PATTERNS[idx]!;
        }
        const dur = view.isExplainer ? randomIntBetween(440, 520) : randomIntBetween(720, 820);
        spawned.push({
          uid: `${entry.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          word: entry.word,
          outcome: entry.outcome,
          isExplainer: view.isExplainer,
          pattern,
          flyDur: `${dur}ms`,
        });
      }
    }
    // Синхронизируем набор просмотренных ID с текущим логом хода, чтобы в новом ходе/партии или при переигровке анимация всегда работала с первого слова.
    seenLogIdsRef.current = new Set(view.turnLog.map((e) => e.id));
    if (spawned.length > 0) {
      setFlyingCards((prev) => [...prev, ...spawned].slice(-5));
    }
  }, [view.turnLog, view.isExplainer]);

  useEffect(() => {
    if (flyingCards.length === 0) return;
    const id = window.setTimeout(() => {
      setFlyingCards((prev) => prev.slice(1));
    }, 1050);
    return () => window.clearTimeout(id);
  }, [flyingCards]);

  useEffect(() => {
    if (view.phase !== 'review' || view.activeDispute !== null) {
      setDisputeDraftEntryId(null);
      setDisputeReason('');
    }
  }, [view.phase, view.activeDispute]);

  useEffect(() => {
    if (!hostConfirm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHostConfirm(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hostConfirm]);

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

  const isSolo = view.format === 'solo';
  const showScoreDenominator = !view.config.endless && view.config.goalMode === 'score';
  const activeExplainerName = view.activeExplainerId
    ? (participantMap.get(view.activeExplainerId)?.name ?? 'Игрок')
    : null;
  const activeGuesserName = view.activeGuesserId
    ? (participantMap.get(view.activeGuesserId)?.name ?? 'Игрок')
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
    if (ts - lastMarkAtRef.current < 420) return;
    lastMarkAtRef.current = ts;
    onAction({ type: 'hat_mark_word', outcome });
  }, [onAction, skipDisabled, view.timer.paused]);

  // Горячие клавиши: A/← пропуск, D/→ угадали, Space готов/пауза(хост)/передать ход.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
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
  const activeColor = isSolo ? 'var(--hat-accent)' : TEAM_COLORS[view.activeTeam];
  const deltaSignClass = view.turnDelta > 0 ? 'is-pos' : view.turnDelta < 0 ? 'is-neg' : '';
  const deckMode = view.phase === 'review' || view.phase === 'finished'
    ? ' hat-deck--panel'
    : (view.phase === 'explaining' && view.isExplainer && Boolean(view.currentWord))
      ? ' hat-deck--open'
      : ' hat-deck--back';

  const isViewerReady = view.readyPlayerIds.includes(viewer.playerId);
  const lastLogEntry = view.turnLog.length > 0 ? view.turnLog[view.turnLog.length - 1] : null;
  const isViewerInSolo = isSolo && view.soloPlayers.some((p) => p.id === viewer.playerId);
  const canJoinSolo = isSolo && !isViewerInSolo && (!rolesLocked || viewer.isHost || view.phase === 'finished');

  const requestPassTurn = (action: HatAction) => {
    if (view.phase === 'review') {
      setHostConfirm({ title: 'Сбросить разбор и передать ход?', action });
      return;
    }
    onAction(action);
  };

  const requestReplayTurn = () => {
    setHostConfirm({
      title: 'Откатить очки и переиграть ход?',
      action: { type: 'hat_replay_turn' },
    });
  };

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
        className={
          'hat-member'
          + (isExplainer ? ' is-explainer' : '')
          + (isMe ? ' is-me' : '')
          + (!isOnline ? ' is-offline' : '')
        }
      >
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

  const sortedSoloPlayers = useMemo(
    () => [...view.soloPlayers].sort((a, b) => b.score - a.score),
    [view.soloPlayers],
  );

  return (
    <section
      className={
        'hat-arena ui-canvas hat-arena--teams-' + view.teams.length
        + (isSolo ? ' hat-arena--solo' : '')
        + (view.phase === 'explaining' && view.isExplainer ? ' hat-arena--explaining' : '')
      }
      aria-label="Шляпа"
    >
      {/* Левая колонка: Очередь команд или Игроки (Соло) */}
      <aside className="hat-sidebar hat-sidebar--teams ui-surface" aria-label={isSolo ? 'Игроки' : 'Очередь команд'}>
        <div className="hat-sidebar__head">
          <span className="hat-sidebar__title">{isSolo ? 'Игроки' : 'Очередь команд'}</span>
          {canJoinSolo && (
            <button
              type="button"
              className="hat-team__join-link"
              onClick={() => onAction({ type: 'hat_join_solo' })}
            >
              Войти
            </button>
          )}
        </div>

        <div className="hat-sidebar__scroll">
          {isSolo ? (
            <>
              {view.soloPlayers.length === 0 ? (
                canJoinSolo ? (
                  <button
                    type="button"
                    className="hat-team__empty hat-team__empty--btn"
                    onClick={() => onAction({ type: 'hat_join_solo' })}
                  >
                    Войти в игру
                  </button>
                ) : (
                  <span className="hat-team__empty">Пока нет игроков</span>
                )
              ) : (
                view.soloPlayers.map((player) => {
                  const member = participantMap.get(player.id);
                  const isExp = view.phase !== 'finished' && view.activeExplainerId === player.id;
                  const isGue = view.phase !== 'finished' && view.activeGuesserId === player.id;
                  const isWinner = view.phase === 'finished' && view.winnerPlayerIds.includes(player.id);
                  const isMe = player.id === viewer.playerId;
                  const isOnline = member ? member.connected !== false : true;
                  const formatted = formatBalancedNickname(member?.name ?? 'Игрок');

                  return (
                    <section
                      key={player.id}
                      className={
                        'hat-team hat-team--solo'
                        + (isExp ? ' is-active is-solo-explainer' : '')
                        + (isGue ? ' is-solo-guesser' : '')
                        + (isWinner ? ' is-winner' : '')
                        + (isMe ? ' is-me' : '')
                      }
                    >
                      <div className={'hat-solo-card__row' + (!isOnline ? ' is-offline' : '')}>
                        <button
                          type="button"
                          className="hat-member__select"
                          onClick={(event) => onPlayerClick?.(player.id, event.currentTarget)}
                          onContextMenu={(event) => {
                            if (!onPlayerClick) return;
                            event.preventDefault();
                            onPlayerClick(player.id, event.currentTarget, { x: event.clientX, y: event.clientY });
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

                        <span className="hat-team__top-right">
                          {view.canHostPassTurn && !isExp && view.soloPlayers.length >= 2 && (
                            <Tip content="Передать ход игроку">
                              <button
                                type="button"
                                className="hat-card-host-btn"
                                aria-label={'Передать ход игроку ' + (member?.name ?? '')}
                                onClick={() => requestPassTurn({ type: 'hat_set_active_turn', explainerId: player.id })}
                              >
                                <PassTurnIcon />
                              </button>
                            </Tip>
                          )}
                          <span className="hat-team__score-inline">
                            <strong className="hat-team__score-val">{player.score}</strong>
                            {showScoreDenominator && (
                              <span className="hat-team__score-max">/{view.config.targetScore}</span>
                            )}
                          </span>
                        </span>
                      </div>

                      {(isExp || isGue || isWinner) && (
                        <div className="hat-solo-card__badges">
                          {isWinner ? (
                            <span className="ui-chip hat-team__pill">ПОБЕДА</span>
                          ) : isExp ? (
                            <span className="ui-chip hat-team__pill">ОБЪЯСНЯЕТ</span>
                          ) : (
                            <span className="ui-chip hat-solo-guesser-pill">ОТГАДЫВАЕТ</span>
                          )}
                        </div>
                      )}

                      <HatProgressDivider
                        endless={view.config.endless}
                        goalMode={view.config.goalMode}
                        score={player.score}
                        targetScore={view.config.targetScore}
                        completedSegments={player.turnsAsExplainer}
                        totalSegments={player.targetTurns ?? 0}
                        isActive={isExp}
                      />
                    </section>
                  );
                })
              )}
            </>
          ) : (
            view.teams.map((team) => {
              const isActive = team.id === view.activeTeam && view.phase !== 'finished';
              const isWinner = view.phase === 'finished' && view.winner === team.id;
              const isInTeam = team.memberIds.includes(viewer.playerId);
              const canJoin = (!rolesLocked || viewer.isHost || view.phase === 'finished') && !isInTeam;

              const orderedMemberIds = team.explainerId && team.memberIds.includes(team.explainerId)
                ? [team.explainerId, ...team.memberIds.filter((id) => id !== team.explainerId)]
                : team.memberIds;

              return (
                <section
                  key={team.id}
                  className={'hat-team hat-team--' + team.id + (isActive ? ' is-active' : '') + (isWinner ? ' is-winner' : '')}
                >
                  <header className="hat-team__top">
                    <span className="hat-team__top-left">
                      <span className="hat-team__name">{TEAM_LABELS[team.id]}</span>
                      {isWinner ? (
                        <span className="ui-chip hat-team__pill">ПОБЕДА</span>
                      ) : isActive ? (
                        <span className="ui-chip hat-team__pill">ХОД</span>
                      ) : null}
                    </span>
                    <span className="hat-team__top-right">
                      {view.canHostPassTurn && !isActive && (
                        <Tip content="Передать ход команде">
                          <button
                            type="button"
                            className="hat-card-host-btn"
                            aria-label={'Передать ход команде ' + TEAM_LABELS[team.id]}
                            onClick={() => requestPassTurn({ type: 'hat_set_active_turn', team: team.id })}
                          >
                            <PassTurnIcon />
                          </button>
                        </Tip>
                      )}
                      <span className="hat-team__score-inline">
                        <strong className="hat-team__score-val">{team.score}</strong>
                        {showScoreDenominator && (
                          <span className="hat-team__score-max">/{view.config.targetScore}</span>
                        )}
                      </span>
                    </span>
                  </header>

                  <HatProgressDivider
                    endless={view.config.endless}
                    goalMode={view.config.goalMode}
                    score={team.score}
                    targetScore={view.config.targetScore}
                    completedSegments={team.turnsCompleted}
                    totalSegments={view.config.targetRounds}
                    isActive={isActive}
                  />

                  <div className="hat-team__members">
                    {orderedMemberIds.length === 0 ? (
                      canJoin ? (
                        <button
                          type="button"
                          className="hat-team__empty hat-team__empty--btn"
                          onClick={() => onAction({ type: 'hat_join_team', team: team.id })}
                        >
                          Занять
                        </button>
                      ) : (
                        <span className="hat-team__empty">Свободно</span>
                      )
                    ) : (
                      <>
                        {orderedMemberIds.map((memberId) =>
                          renderMember(team.id, memberId, team.explainerId === memberId),
                        )}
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
                      </>
                    )}
                  </div>
                </section>
              );
            })
          )}
        </div>
      </aside>

      {/* Центр: статус-полоса, стопка карт / разбор, кнопки действий */}
      <main className="hat-center">
        {/* Мобильная компактная полоса команд/игроков в explaining для объясняющего */}
        {view.phase === 'explaining' && view.isExplainer && (
          <div className="hat-mobile-scores" aria-label="Счёт">
            {isSolo ? (
              sortedSoloPlayers.slice(0, 4).map((p) => (
                <span
                  key={p.id}
                  className={'hat-mobile-score' + (p.id === view.activeExplainerId ? ' is-active' : '')}
                >
                  <span>{(participantMap.get(p.id)?.name ?? 'Игрок').slice(0, 6)}</span>
                  <strong>{p.score}</strong>
                </span>
              ))
            ) : (
              view.teams.map((team) => (
                <span
                  key={team.id}
                  className={'hat-mobile-score hat-mobile-score--' + team.id + (team.id === view.activeTeam ? ' is-active' : '')}
                >
                  <span>{TEAM_SHORT_LABELS[team.id]}</span>
                  <strong>{team.score}</strong>
                </span>
              ))
            )}
          </div>
        )}

        <header className="hat-table-status" aria-label={isSolo ? 'Ход пары' : 'Ход: ' + TEAM_LABELS[view.activeTeam]}>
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
                  {(() => {
                    const fmt = formatHatCardWord(view.currentWord);
                    return (
                      <h1 className={'hat-card__word hat-card__word--' + fmt.size}>
                        {fmt.text}
                      </h1>
                    );
                  })()}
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
                      : isSolo && activeExplainerName && activeGuesserName
                        ? (<><strong>{activeExplainerName}</strong> → <strong>{activeGuesserName}</strong></>)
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
                  {isSolo ? (
                    view.soloPlayers.length < 2 || !activeExplainerName || !activeGuesserName ? (
                      <>
                        <h2 className="hat-card__team-title">Соло</h2>
                        <p className="hat-card__subtitle">Нужно минимум 2 игрока для старта</p>
                      </>
                    ) : (
                      <>
                        <h2 className="hat-card__team-title hat-card__team-title--pair">
                          {activeExplainerName} → {activeGuesserName}
                        </h2>
                        <p className="hat-card__subtitle">
                          {activeExplainerName} объясняет · {activeGuesserName} отгадывает
                        </p>
                        <ul className="hat-ready-roster" aria-label="Готовность пары">
                          {[view.activeExplainerId, view.activeGuesserId].filter((id): id is string => Boolean(id)).map((memberId) => {
                            const isReady = view.readyPlayerIds.includes(memberId);
                            const name = participantMap.get(memberId)?.name ?? 'Игрок';
                            return (
                              <li key={memberId} className={'hat-ready-roster__item' + (isReady ? ' is-ready' : '')}>
                                <span className="hat-ready-roster__mark" aria-hidden="true">
                                  {isReady ? '✓' : '○'}
                                </span>
                                <span className="hat-ready-roster__name">{name}</span>
                              </li>
                            );
                          })}
                        </ul>
                      </>
                    )
                  ) : (
                    <>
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
                    </>
                  )}
                </div>
              </div>
            ) : view.phase === 'review' ? (
              <div className="hat-review-card ui-surface">
                <header className="hat-review-card__head">
                  <div className="hat-review-card__title">
                    <span className="hat-review-card__dot" style={{ backgroundColor: activeColor }} aria-hidden="true" />
                    <strong>
                      {isSolo && activeExplainerName && activeGuesserName
                        ? `Разбор хода · ${activeExplainerName} → ${activeGuesserName}`
                        : `Разбор хода · ${TEAM_LABELS[view.activeTeam]}`}
                    </strong>
                  </div>
                  <span className={'hat-review-card__delta ' + deltaSignClass}>
                    {isSolo && activeExplainerName && activeGuesserName && view.turnDelta !== view.turnGuesserDelta
                      ? `${activeExplainerName} ${formatDelta(view.turnDelta)} · ${activeGuesserName} ${formatDelta(view.turnGuesserDelta)}`
                      : `${formatDelta(view.turnDelta)} за ход`}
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
                {isSolo ? (
                  <>
                    <h2 className="hat-stage-panel__title">
                      {view.winnerPlayerIds.length > 1
                        ? 'НИЧЬЯ'
                        : view.winnerPlayerIds.length === 1
                          ? 'ПОБЕДА: ' + (participantMap.get(view.winnerPlayerIds[0]!)?.name ?? 'Игрок')
                          : 'ПАРТИЯ ЗАВЕРШЕНА'}
                    </h2>
                    <div className="hat-solo-standings">
                      {sortedSoloPlayers.map((player, idx) => {
                        const isWin = view.winnerPlayerIds.includes(player.id);
                        return (
                          <div key={player.id} className={'hat-solo-standings__row' + (isWin ? ' is-winner' : '')}>
                            <span className="hat-solo-standings__rank">#{idx + 1}</span>
                            <span className="hat-solo-standings__name">{participantMap.get(player.id)?.name ?? 'Игрок'}</span>
                            <strong className="hat-solo-standings__score">{player.score}</strong>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <>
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
                  </>
                )}
              </div>
            )}

            {/* Неблокирующий слой 8 физических анимаций вылета карточек */}
            {flyingCards.length > 0 && (
              <div className="hat-fly-layer" aria-hidden="true">
                {flyingCards.map((card) => {
                  const style = { '--fly-dur': card.flyDur } as CSSProperties;
                  return (
                    <div
                      key={card.uid}
                      className={
                        'hat-fly-card hat-fly-card--' + card.outcome
                        + ' ' + card.pattern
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
                      {(() => {
                        const fmt = formatHatCardWord(card.word);
                        return (
                          <span className={'hat-card__word hat-card__word--' + fmt.size}>
                            {fmt.text}
                          </span>
                        );
                      })()}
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
              {isSolo && view.soloPlayers.length < 2 ? (
                <span className="hat-controls__hint">Нужно минимум 2 игрока для старта</span>
              ) : !isSolo && view.requiredReadyCount === 0 ? (
                <span className="hat-controls__hint">В команде «{TEAM_LABELS[view.activeTeam]}» нет игроков</span>
              ) : view.canToggleReady ? (
                <button
                  type="button"
                  className={
                    'ui-button hat-ready-btn '
                    + (isViewerReady
                      ? (isSolo ? 'is-voted is-voted--solo' : 'is-voted is-voted--' + view.activeTeam)
                      : 'ui-button--primary')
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
                      {view.readyPlayerIds.length}/{view.requiredReadyCount}
                    </span>
                  </span>
                </button>
              ) : (
                <span className="hat-controls__hint">
                  {isSolo && activeExplainerName && activeGuesserName
                    ? `Ждём готовность пары ${activeExplainerName} → ${activeGuesserName} (${view.readyPlayerIds.length}/${view.requiredReadyCount})`
                    : `Ждём готовность команды «${TEAM_LABELS[view.activeTeam]}» (${view.readyPlayerIds.length}/${view.requiredReadyCount})`}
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

      {/* Компактное подтверждение хост-действия (переигровка / передача хода в review) */}
      {hostConfirm && (
        <div
          className="hat-host-confirm-backdrop"
          onClick={() => setHostConfirm(null)}
        >
          <div
            className="hat-host-confirm ui-surface"
            role="dialog"
            aria-modal="true"
            aria-label={hostConfirm.title}
            onClick={(e) => e.stopPropagation()}
          >
            <strong className="hat-host-confirm__title">{hostConfirm.title}</strong>
            <div className="hat-host-confirm__actions">
              <button
                type="button"
                className="ui-button ui-button--ghost ui-button--sm"
                onClick={() => setHostConfirm(null)}
              >
                Отмена
              </button>
              <button
                type="button"
                className="ui-button ui-button--primary ui-button--sm"
                autoFocus
                onClick={() => {
                  const action = hostConfirm.action;
                  setHostConfirm(null);
                  onAction(action);
                }}
              >
                Подтвердить
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { getEditGraceRemainingMs } from '../core/engine';
import { DotRows, balanceRows } from './DotRows';
import { CnTooltip } from './TooltipContext';
import type { CardRole, ClueDTO, CodenamesViewer, DisputeStatus, GamePhase, PickedWordDTO } from '../core/types';

interface ClueHistoryProps {
  records: readonly ClueDTO[];
  unattachedBonusPicks?: readonly PickedWordDTO[];
  bonusLabel?: string;
  waitingLabel: string;
  skippedLabel: string;
  disputeLabel?: string;
  phase?: GamePhase;
  activeClueId?: string | null;
  revealedThisTurn?: number;
  pausedByDispute?: boolean;
  totalTurnLogLength?: number;
  viewer?: CodenamesViewer;
  currentTime?: number;
  editingClue?: { clueId: string; by: 'captain' | 'host' } | null;
  onStartEditClue?: (record: ClueDTO, mode: 'captain' | 'host') => void;
  onStartDispute?: (record: ClueDTO) => void;
  onHoverCard: (cardId: string | null) => void;
}

const TOOLTIP_SCREEN_PADDING = 8;

interface TooltipState {
  cardId: string;
  word: string;
  role: CardRole;
  anchorX: number;
  anchorY: number;
}

interface TooltipPosition {
  left: number;
  top: number;
}

export { balanceRows as balancePicks };

function clueTextSize(raw: string): 'md' | 'sm' | 'xs' {
  if (raw.length <= 12) {
    return 'md';
  }
  return raw.length <= 18 ? 'sm' : 'xs';
}

function disputeStatusLabel(status: DisputeStatus): string | null {
  switch (status) {
    case 'pending':
      return 'У Хоста';
    case 'upheld':
      return 'Штраф';
    case 'rejected':
      return 'Отклонён';
    case 'expired':
      return 'Круг прошёл';
    default:
      return null;
  }
}

function FlagIcon() {
  return (
    <svg className="cn-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3.5 14 V2.5" />
      <path d="M3.5 3 H12.5 L10.5 5.8 L12.5 8.6 H3.5" />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg className="cn-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M11.2 2.8 L13.2 4.8 L5.6 12.4 L2.8 13.2 L3.6 10.4 Z" />
    </svg>
  );
}

export function ClueHistory({
  records,
  unattachedBonusPicks = [],
  bonusLabel = 'Бонусное слово',
  waitingLabel,
  skippedLabel,
  disputeLabel = 'Оспорить',
  phase,
  activeClueId = null,
  revealedThisTurn = 0,
  pausedByDispute = false,
  totalTurnLogLength = records.length,
  viewer,
  currentTime = 0,
  editingClue = null,
  onStartEditClue,
  onStartDispute,
  onHoverCard,
}: ClueHistoryProps) {
  const [expandedClueIds, setExpandedClueIds] = useState<Set<string>>(() => new Set());
  const [newClueId, setNewClueId] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const [tooltipPosition, setTooltipPosition] = useState<TooltipPosition | null>(null);
  const tooltipTimerRef = useRef<number | null>(null);
  const newClueTimerRef = useRef<number | null>(null);
  const seenClueIdsRef = useRef<Set<string> | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<HTMLOListElement>(null);
  const tooltipId = useId();
  const latestClueId = records[0]?.id ?? null;
  const clueIdsKey = records.map((record) => record.id).join('|');

  const toggleClueExpanded = (clueId: string) => {
    setExpandedClueIds((prev) => {
      const next = new Set(prev);
      if (next.has(clueId)) {
        next.delete(clueId);
      } else {
        next.add(clueId);
      }
      return next;
    });
  };

  useEffect(() => {
    if (!latestClueId) {
      setExpandedClueIds((prev) => (prev.size === 0 ? prev : new Set()));
      return;
    }
    setExpandedClueIds((prev) => {
      if (prev.has(latestClueId)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(latestClueId);
      return next;
    });
  }, [latestClueId]);

  useEffect(() => {
    const currentIds = new Set(records.map((record) => record.id));
    const seenIds = seenClueIdsRef.current;

    if (seenIds === null) {
      seenClueIdsRef.current = currentIds;
      return;
    }

    const addedClue = records.find((record) => !seenIds.has(record.id));
    for (const id of seenIds) {
      if (!currentIds.has(id)) {
        seenIds.delete(id);
      }
    }
    seenClueIdsRef.current = currentIds;

    if (newClueId && !currentIds.has(newClueId)) {
      if (newClueTimerRef.current !== null) {
        window.clearTimeout(newClueTimerRef.current);
        newClueTimerRef.current = null;
      }
      setNewClueId(null);
    }

    if (!addedClue) {
      return;
    }

    if (newClueTimerRef.current !== null) {
      window.clearTimeout(newClueTimerRef.current);
    }
    setNewClueId(addedClue.id);
    historyRef.current?.closest('.cn-team-panel__log')?.scrollTo({
      top: 0,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    newClueTimerRef.current = window.setTimeout(() => {
      setNewClueId(null);
      newClueTimerRef.current = null;
    }, 1800);
  }, [clueIdsKey]);

  useEffect(() => () => {
    if (tooltipTimerRef.current !== null) {
      window.clearTimeout(tooltipTimerRef.current);
    }
    if (newClueTimerRef.current !== null) {
      window.clearTimeout(newClueTimerRef.current);
    }
  }, []);

  useLayoutEffect(() => {
    if (!tooltip || !tooltipRef.current) {
      return;
    }

    const tooltipWidth = tooltipRef.current.offsetWidth;
    const idealLeft = tooltip.anchorX - tooltipWidth / 2;
    const left = Math.max(
      TOOLTIP_SCREEN_PADDING,
      Math.min(idealLeft, window.innerWidth - tooltipWidth - TOOLTIP_SCREEN_PADDING),
    );
    setTooltipPosition({ left, top: tooltip.anchorY - 8 });
  }, [tooltip]);

  const hideTooltip = () => {
    if (tooltipTimerRef.current !== null) {
      window.clearTimeout(tooltipTimerRef.current);
      tooltipTimerRef.current = null;
    }
    setTooltip(null);
    setTooltipPosition(null);
  };

  const showTooltip = (
    pick: PickedWordDTO,
    target: HTMLElement,
    onlyWhenTruncated = false,
  ) => {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      return;
    }
    onHoverCard(pick.cardId);
    if (onlyWhenTruncated && target.scrollWidth <= target.clientWidth) {
      return;
    }

    hideTooltip();
    const anchor = target.querySelector('.cn-clue-log__dot') ?? target;
    tooltipTimerRef.current = window.setTimeout(() => {
      const rect = anchor.getBoundingClientRect();
      setTooltipPosition(null);
      setTooltip({
        cardId: pick.cardId,
        word: pick.word,
        role: pick.role,
        anchorX: rect.left + rect.width / 2,
        anchorY: rect.top,
      });
      tooltipTimerRef.current = null;
    }, 100);
  };

  const handleLeave = () => {
    onHoverCard(null);
    hideTooltip();
  };

  return (
    <>
      <ol className="cn-clue-log" ref={historyRef}>
        {unattachedBonusPicks.length > 0 && (
          <li className="cn-clue-log__item cn-clue-log__item--bonus">
            <div className="cn-clue-log__clue">
              <strong className="cn-clue-log__word cn-clue-log__word--sm">{bonusLabel}</strong>
            </div>
            <div className="cn-clue-log__hits">
              {unattachedBonusPicks.map((pick) => (
                <span
                  className={`cn-clue-log__hit cn-clue-log__hit--${pick.role} is-bonus`}
                  key={`unattached-${pick.cardId}`}
                  aria-label={pick.word}
                  aria-describedby={tooltip?.cardId === pick.cardId ? tooltipId : undefined}
                  onMouseEnter={(event: ReactMouseEvent<HTMLElement>) => (
                    showTooltip(pick, event.currentTarget, true)
                  )}
                  onMouseLeave={handleLeave}
                >
                  ★ {pick.word}
                </span>
              ))}
            </div>
          </li>
        )}
        {records.map((record) => {
          const isPass = record.isPass === true;
          const expanded = !isPass && expandedClueIds.has(record.id);
          const detailsId = `${tooltipId}-${record.id}-details`;
          const allDots = [
            ...record.bonusPicks.map((pick) => ({ ...pick, isBonus: true })),
            ...record.picks.map((pick) => ({ ...pick, isBonus: false })),
          ];
          const hasPicks = allDots.length > 0;
          const isCurrentClue = activeClueId === record.id && phase === 'guess';
          const graceMs = isCurrentClue ? getEditGraceRemainingMs(record, currentTime) : 0;
          const graceSec = Math.ceil(graceMs / 1000);
          const isLatestOfTeam = records.find((entry) => entry.team === record.team)?.id === record.id;
          const canCaptainEdit = Boolean(
            !isPass
            && viewer
            && onStartEditClue
            && !pausedByDispute
            && isCurrentClue
            && viewer.role === 'captain'
            && viewer.team === record.team
            && revealedThisTurn === 0
            && !record.captainEdited
            && graceMs > 0,
          );
          const canHostEdit = Boolean(
            !isPass
            && viewer
            && onStartEditClue
            && !pausedByDispute
            && viewer.isHost === true
            && phase !== 'finished'
            && isLatestOfTeam,
          );
          const disputable = Boolean(
            !isPass
            && viewer
            && onStartDispute
            && !pausedByDispute
            && phase !== 'finished'
            && viewer.role !== 'spectator'
            && record.disputeStatus === 'none'
            && isLatestOfTeam,
          );
          const statusText = disputeStatusLabel(record.disputeStatus);
          const canEdit = canCaptainEdit || canHostEdit;

          return (
            <li
              className={[
                'cn-clue-log__item',
                record.isCurrent ? 'is-current' : 'is-archived',
                expanded ? 'is-expanded' : '',
                newClueId === record.id ? 'is-new' : '',
              ].filter(Boolean).join(' ')}
              key={record.id}
            >
              <div className="cn-clue-log__head">
                {isPass ? (
                  <div className="cn-clue-log__pass-row">
                    <span className={`cn-clue-log__pass cn-clue-log__pass--${record.team}`}>
                      ПРОПУСК ХОДА
                    </span>
                  </div>
                ) : (
                <>
                <div className="cn-clue-log__head-lead">
                  <button
                    className="cn-clue-log__head-btn"
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={detailsId}
                    onClick={() => toggleClueExpanded(record.id)}
                  >
                    <span className="cn-clue-log__word-wrap">
                      <strong
                        className={`cn-clue-log__word cn-clue-log__word--${clueTextSize(record.clue.raw)}${editingClue?.clueId === record.id ? ' is-being-edited' : ''}`}
                        aria-label={record.clue.raw}
                      >
                        {record.clue.formatted}
                      </strong>
                      {editingClue?.clueId === record.id ? (
                        <span className="cn-clue-log__editing">
                          {editingClue.by === 'host' ? 'Хост правит…' : 'Капитан правит…'}
                        </span>
                      ) : (
                        (record.captainEdited || record.editedByHost) && (
                          <span className="cn-clue-log__edited">
                            {record.editedByHost ? '(ред. хоста)' : '(ред.)'}
                          </span>
                        )
                      )}
                    </span>
                  </button>
                  {canEdit && (
                    <CnTooltip content={canCaptainEdit ? 'Исправить опечатку' : 'Редактировать подсказку'}>
                      <button
                        className="cn-mini-icon-btn"
                        type="button"
                        aria-label={canCaptainEdit ? 'Исправить опечатку' : 'Редактировать подсказку'}
                        onClick={() => onStartEditClue?.(record, canCaptainEdit ? 'captain' : 'host')}
                      >
                        <EditIcon />
                      </button>
                    </CnTooltip>
                  )}
                  {graceSec > 0 && !record.captainEdited && (
                    <span className="cn-clue-log__grace">{graceSec}с</span>
                  )}
                  {disputable && (
                    <CnTooltip content="Оспорить подсказку">
                      <button
                        className="cn-mini-icon-btn cn-mini-icon-btn--dispute"
                        type="button"
                        aria-label={disputeLabel}
                        onClick={() => onStartDispute?.(record)}
                      >
                        <FlagIcon />
                      </button>
                    </CnTooltip>
                  )}
                  <button
                    className="cn-clue-log__spacer-btn"
                    type="button"
                    tabIndex={-1}
                    aria-hidden="true"
                    onClick={() => toggleClueExpanded(record.id)}
                  />
                </div>

                <div className="cn-clue-log__head-actions">
                  {statusText && (
                    <span className={`cn-dispute-tag cn-dispute-tag--${record.disputeStatus}`}>
                      {statusText}
                    </span>
                  )}
                  <b className="cn-clue-log__count">{record.count}</b>
                </div>
                </>
                )}
              </div>

              {(!isPass || hasPicks) && (
              <div className="cn-clue-log__body">
                <button
                  className="cn-clue-log__toggle-body"
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={detailsId}
                  onClick={() => toggleClueExpanded(record.id)}
                >
                  {!hasPicks ? (
                    <span className="cn-clue-log__status">
                      {record.isCurrent ? waitingLabel : skippedLabel}
                    </span>
                  ) : !expanded ? (
                    <span className="cn-clue-log__dots">
                      <DotRows
                        items={allDots}
                        renderRow={(row, rowIndex, offset) => (
                          <span className="cn-clue-log__dot-row" key={`${record.id}-row-${rowIndex}`}>
                            {row.map((pick, column) => {
                              const index = offset + column;
                              return (
                                <span
                                  className="cn-clue-log__dot-hit"
                                  key={`${pick.isBonus ? 'b-' : ''}${pick.cardId}-${index}`}
                                  aria-label={pick.word}
                                  aria-describedby={tooltip?.cardId === pick.cardId ? tooltipId : undefined}
                                  onMouseEnter={(event) => showTooltip(pick, event.currentTarget)}
                                  onMouseLeave={handleLeave}
                                >
                                  <span className={`cn-clue-log__dot cn-clue-log__dot--${pick.role}${pick.isBonus ? ' is-bonus' : ''}`} />
                                </span>
                              );
                            })}
                          </span>
                        )}
                      />
                    </span>
                  ) : null}

                  <span
                    className={`cn-clue-log__details${expanded ? ' is-open' : ''}`}
                    id={detailsId}
                  >
                    <span className="cn-clue-log__details-inner">
                      {expanded && hasPicks && (
                        <span className="cn-clue-log__hits">
                          {record.bonusPicks.map((pick) => (
                            <span
                              className={`cn-clue-log__hit cn-clue-log__hit--${pick.role} is-bonus`}
                              key={`bonus-${pick.cardId}`}
                              aria-label={pick.word}
                              aria-describedby={tooltip?.cardId === pick.cardId ? tooltipId : undefined}
                              onMouseEnter={(event: ReactMouseEvent<HTMLElement>) => (
                                showTooltip(pick, event.currentTarget, true)
                              )}
                              onMouseLeave={handleLeave}
                            >
                              ★ {pick.word}
                            </span>
                          ))}
                          {record.picks.map((pick) => (
                            <span
                              className={`cn-clue-log__hit cn-clue-log__hit--${pick.role}`}
                              key={pick.cardId}
                              aria-label={pick.word}
                              aria-describedby={tooltip?.cardId === pick.cardId ? tooltipId : undefined}
                              onMouseEnter={(event: ReactMouseEvent<HTMLElement>) => (
                                showTooltip(pick, event.currentTarget, true)
                              )}
                              onMouseLeave={handleLeave}
                            >
                              {pick.word}
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
                <button
                  className={`cn-clue-log__chevron${expanded ? ' is-open' : ''}`}
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={detailsId}
                  aria-label={expanded ? 'Свернуть слова' : 'Показать слова'}
                  onClick={() => toggleClueExpanded(record.id)}
                >
                  <svg className="cn-icon" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M4 6 L8 10 L12 6" />
                  </svg>
                </button>
              </div>
              )}
            </li>
          );
        })}
      </ol>
      {tooltip && createPortal(
        <div
          ref={tooltipRef}
          className={`cn-history-tooltip cn-history-tooltip--${tooltip.role}`}
          id={tooltipId}
          role="tooltip"
          style={{
            left: tooltipPosition?.left ?? 0,
            top: tooltipPosition?.top ?? tooltip.anchorY - 8,
            visibility: tooltipPosition ? 'visible' : 'hidden',
          }}
        >
          {tooltip.word}
        </div>,
        historyRef.current?.closest('.cn-arena') ?? document.body,
      )}
    </>
  );
}

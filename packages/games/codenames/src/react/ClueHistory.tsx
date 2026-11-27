import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import type { CardRole, ClueDTO, PickedWordDTO } from '../core/types';

interface ClueHistoryProps {
  records: readonly ClueDTO[];
  waitingLabel: string;
  skippedLabel: string;
  onHoverCard: (cardId: string | null) => void;
}

const MAX_DOTS_PER_ROW = 10;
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

export function balancePicks<T>(picks: readonly T[]): T[][] {
  if (picks.length === 0) {
    return [];
  }

  const rowCount = Math.ceil(picks.length / MAX_DOTS_PER_ROW);
  const base = Math.floor(picks.length / rowCount);
  const remainder = picks.length % rowCount;
  const rows: T[][] = [];
  let offset = 0;

  for (let index = 0; index < rowCount; index += 1) {
    const size = base + (index < remainder ? 1 : 0);
    rows.push(picks.slice(offset, offset + size));
    offset += size;
  }

  return rows;
}

function clueTextSize(raw: string): 'md' | 'sm' | 'xs' {
  if (raw.length <= 12) {
    return 'md';
  }
  return raw.length <= 18 ? 'sm' : 'xs';
}

export function ClueHistory({ records, waitingLabel, skippedLabel, onHoverCard }: ClueHistoryProps) {
  const [expandedClueId, setExpandedClueId] = useState<string | null>(null);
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

  useEffect(() => {
    setExpandedClueId(latestClueId);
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
        {records.map((record) => {
          const expanded = expandedClueId === record.id;
          const detailsId = `${tooltipId}-${record.id}-details`;
          const rows = balancePicks(record.picks);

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
              <button
                className="cn-clue-log__toggle"
                type="button"
                aria-expanded={expanded}
                aria-controls={detailsId}
                onClick={() => setExpandedClueId(expanded ? null : record.id)}
              >
                <span className="cn-clue-log__clue">
                  <span className="cn-clue-log__clue-main">
                    <strong
                      className={`cn-clue-log__word cn-clue-log__word--${clueTextSize(record.clue.raw)}`}
                      aria-label={record.clue.raw}
                    >
                      {record.clue.formatted}
                    </strong>
                    <b className="cn-clue-log__count">{record.count}</b>
                  </span>
                  <span className={`cn-clue-log__chevron${expanded ? ' is-open' : ''}`} aria-hidden="true">
                    <svg className="cn-icon" viewBox="0 0 16 16">
                      <path d="M4 6 L8 10 L12 6" />
                    </svg>
                  </span>
                </span>

                {record.picks.length === 0 ? (
                  <span className="cn-clue-log__status">
                    {record.isCurrent ? waitingLabel : skippedLabel}
                  </span>
                ) : !expanded ? (
                  <span className="cn-clue-log__dots">
                    {rows.map((row, rowIndex) => (
                      <span className="cn-clue-log__dot-row" key={`${record.id}-row-${rowIndex}`}>
                        {row.map((pick) => (
                          <span
                            className="cn-clue-log__dot-hit"
                            key={pick.cardId}
                            aria-label={pick.word}
                            aria-describedby={tooltip?.cardId === pick.cardId ? tooltipId : undefined}
                            onMouseEnter={(event) => showTooltip(pick, event.currentTarget)}
                            onMouseLeave={handleLeave}
                          >
                            <span className={`cn-clue-log__dot cn-clue-log__dot--${pick.role}`} />
                          </span>
                        ))}
                      </span>
                    ))}
                  </span>
                ) : null}

                <span
                  className={`cn-clue-log__details${expanded ? ' is-open' : ''}`}
                  id={detailsId}
                >
                  <span className="cn-clue-log__details-inner">
                    {expanded && record.picks.length > 0 && (
                      <span className="cn-clue-log__hits">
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

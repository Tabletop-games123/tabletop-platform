import { useEffect, useId, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import type { CardRole, ClueDTO, PickedWordDTO } from '../core/types';

interface ClueHistoryProps {
  records: readonly ClueDTO[];
  waitingLabel: string;
  skippedLabel: string;
  onHoverCard: (cardId: string | null) => void;
}

interface TooltipState {
  cardId: string;
  word: string;
  role: CardRole;
  x: number;
  y: number;
}

export function balancePicks<T>(picks: readonly T[]): T[][] {
  if (picks.length === 0) {
    return [];
  }

  const rowCount = Math.ceil(picks.length / 5);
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

function displayPickWord(word: string): string {
  const characters = Array.from(word.toLocaleLowerCase('ru-RU'));
  const first = characters[0];
  return first ? first.toLocaleUpperCase('ru-RU') + characters.slice(1).join('') : word;
}

export function ClueHistory({ records, waitingLabel, skippedLabel, onHoverCard }: ClueHistoryProps) {
  const [expandedClueId, setExpandedClueId] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const tooltipTimerRef = useRef<number | null>(null);
  const tooltipId = useId();
  const latestClueId = records[0]?.id ?? null;

  useEffect(() => {
    setExpandedClueId(latestClueId);
  }, [latestClueId]);

  useEffect(() => () => {
    if (tooltipTimerRef.current !== null) {
      window.clearTimeout(tooltipTimerRef.current);
    }
  }, []);

  const hideTooltip = () => {
    if (tooltipTimerRef.current !== null) {
      window.clearTimeout(tooltipTimerRef.current);
      tooltipTimerRef.current = null;
    }
    setTooltip(null);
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
    const rect = target.getBoundingClientRect();
    tooltipTimerRef.current = window.setTimeout(() => {
      setTooltip({
        cardId: pick.cardId,
        word: pick.word,
        role: pick.role,
        x: Math.min(window.innerWidth - 140, Math.max(140, rect.left + rect.width / 2)),
        y: rect.top - 7,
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
      <ol className="cn-clue-log">
        {records.map((record) => {
          const expanded = expandedClueId === record.id;
          const detailsId = `${tooltipId}-${record.id}-details`;
          const rows = balancePicks(record.picks);

          return (
            <li className="cn-clue-log__item" key={record.id}>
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
                            {displayPickWord(pick.word)}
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
      {tooltip && (
        <div
          className={`cn-history-tooltip cn-history-tooltip--${tooltip.role}`}
          id={tooltipId}
          role="tooltip"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          {tooltip.word}
        </div>
      )}
    </>
  );
}

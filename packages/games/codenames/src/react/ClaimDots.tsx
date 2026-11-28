import { useEffect, useState } from 'react';

import { DotRows } from './DotRows';

export type ClaimDotTone = 'white' | 'red' | 'blue' | 'neutral' | 'assassin' | 'archived';

export interface ClaimDotsItem {
  cardId: string;
  word: string;
}

export interface ClaimDotsMessage {
  id: string;
  matchId: string;
  turn: number;
  items: ClaimDotsItem[];
}

export interface ClaimDotsProps {
  message: ClaimDotsMessage;
  /** Текущий ход матча: если клейм загадан на прошлый ход — он сворачивается. */
  currentTurn: number;
  wave: { messageId: string; cardIds: string[]; activeStep: number } | null;
  getTone: (item: ClaimDotsItem, index: number) => ClaimDotTone;
  onHoverCard?: ((cardId: string | null) => void) | undefined;
}

/**
 * Клейм в чате: чипсы с номерами и словами или компактные точки.
 * Раскладка и hover/highlight общие с историей подсказок.
 */
export function ClaimDots({
  message,
  currentTurn,
  wave,
  getTone,
  onHoverCard,
}: ClaimDotsProps) {
  const isCurrentTurn = currentTurn === message.turn;
  const [expanded, setExpanded] = useState(isCurrentTurn);

  useEffect(() => {
    if (!isCurrentTurn) {
      setExpanded(false);
    }
  }, [isCurrentTurn]);

  const activeStep = wave?.messageId === message.id ? wave.activeStep : -1;
  const active = (index: number) => activeStep >= index;
  const hover = (cardId: string | null) => onHoverCard?.(cardId);

  return (
    <div className="cn-claim">
      <div className="cn-claim__content">
      {expanded ? (
        <div className="cn-claim__chips">
          {message.items.map((item, index) => (
            <span
              className={[
                'cn-claim__chip',
                `cn-claim__chip--${getTone(item, index)}`,
                active(index) ? 'is-waving' : '',
              ].filter(Boolean).join(' ')}
              key={item.cardId}
              title={item.word}
              onMouseEnter={() => hover(item.cardId)}
              onMouseLeave={() => hover(null)}
            >
              <span className="cn-claim__index">{index + 1}</span>
              <span className="cn-claim__word">{item.word}</span>
            </span>
          ))}
        </div>
      ) : (
        <div className="cn-claim__dots" onMouseLeave={() => hover(null)}>
          <DotRows
            items={message.items}
            renderRow={(row, rowIndex, offset) => (
              <span className="cn-claim__dot-row" key={`${message.id}-row-${rowIndex}`}>
                {row.map((item, column) => {
                  const index = offset + column;
                  return (
                    <span
                      className="cn-claim__dot-hit"
                      key={item.cardId}
                      title={item.word}
                      onMouseEnter={() => hover(item.cardId)}
                    >
                      <span
                        className={[
                          'cn-claim__dot',
                          `cn-claim__dot--${getTone(item, index)}`,
                          active(index) ? 'is-waving' : '',
                        ].filter(Boolean).join(' ')}
                      />
                    </span>
                  );
                })}
              </span>
            )}
          />
        </div>
      )}
      </div>
      <button
        type="button"
        className={`cn-claim__toggle${expanded ? ' is-open' : ''}`}
        aria-expanded={expanded}
        aria-label={expanded ? 'Свернуть клейм в точки' : 'Развернуть клейм'}
        onClick={(event) => {
          event.stopPropagation();
          onHoverCard?.(null);
          setExpanded((current) => !current);
        }}
      >
        <svg className="cn-icon" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 6 L8 10 L12 6" />
        </svg>
      </button>
    </div>
  );
}

import { DotRows } from './DotRows';
import { CnTooltip } from './TooltipContext';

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
  /** Свернут ли клейм (управляется шапкой сообщения). */
  expanded: boolean;
  wave: { messageId: string; cardIds: string[]; activeStep: number } | null;
  getTone: (item: ClaimDotsItem, index: number) => ClaimDotTone;
  getRevealed: (item: ClaimDotsItem, index: number) => boolean;
  onHoverCard?: ((cardId: string | null) => void) | undefined;
}

/**
 * Клейм в чате: чипсы с номерами и словами или компактные точки.
 * Раскладка и hover/highlight общие с историей подсказок.
 */
export function ClaimDots({
  message,
  currentTurn,
  expanded,
  wave,
  getTone,
  getRevealed,
  onHoverCard,
}: ClaimDotsProps) {
  const activeStep = wave?.messageId === message.id ? wave.activeStep : -1;
  const active = (index: number) => activeStep >= index;
  const hover = (cardId: string | null) => onHoverCard?.(cardId);
  void currentTurn;

  return (
    <div className="cn-claim">
      {expanded ? (
        <div className="cn-claim__chips">
          {message.items.map((item, index) => {
            const revealed = getRevealed(item, index);
            return (
              <CnTooltip key={item.cardId} content={revealed ? `${item.word} — уже открыто` : item.word}>
                <span
                  className={[
                    'cn-claim__chip',
                    `cn-claim__chip--${getTone(item, index)}`,
                    revealed ? 'is-revealed' : '',
                    active(index) ? 'is-waving' : '',
                  ].filter(Boolean).join(' ')}
                  onMouseEnter={() => hover(item.cardId)}
                  onMouseLeave={() => hover(null)}
                >
                  <span className="cn-claim__index">{index + 1}</span>
                  <span className="cn-claim__word">{item.word}</span>
                  {revealed && (
                    <span className="cn-claim__check" aria-hidden="true">✓</span>
                  )}
                </span>
              </CnTooltip>
            );
          })}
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
                    <CnTooltip key={item.cardId} content={item.word}>
                      <span
                        className="cn-claim__dot-hit"
                        onMouseEnter={() => hover(item.cardId)}
                      >
                        <span
                          className={[
                            'cn-claim__dot',
                            `cn-claim__dot--${getTone(item, index)}`,
                            getRevealed(item, index) ? 'is-revealed' : '',
                            active(index) ? 'is-waving' : '',
                          ].filter(Boolean).join(' ')}
                        />
                      </span>
                    </CnTooltip>
                  );
                })}
              </span>
            )}
          />
        </div>
      )}
    </div>
  );
}

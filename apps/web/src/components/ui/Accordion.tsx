import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { playUiSound } from '../../audio';

export interface AccordionItem {
  id: string;
  title: ReactNode;
  content: ReactNode;
  badge?: ReactNode;
  badgeTone?: 'default' | 'ban' | 'penalty' | 'exception';
  disabled?: boolean;
}

export interface AccordionProps {
  items: readonly AccordionItem[];
  type?: 'single' | 'multiple';
  defaultOpenIds?: readonly string[];
  openIds?: readonly string[];
  onOpenChange?: (ids: string[]) => void;
  chevronPosition?: 'end' | 'center';
  silent?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function Accordion({
  items,
  type = 'multiple',
  defaultOpenIds = [],
  openIds: controlledOpenIds,
  onOpenChange,
  chevronPosition = 'end',
  silent = false,
  className,
  ariaLabel,
}: AccordionProps) {
  const id = useId();
  const [uncontrolled, setUncontrolled] = useState<string[]>([...defaultOpenIds]);
  const openIds = useMemo(() => controlledOpenIds ?? uncontrolled, [controlledOpenIds, uncontrolled]);
  const openSet = useMemo(() => new Set(openIds), [openIds]);

  const update = (next: string[]) => {
    if (controlledOpenIds === undefined) setUncontrolled(next);
    onOpenChange?.(next);
  };

  const toggle = (item: AccordionItem) => {
    if (item.disabled) return;
    if (!silent) {
      playUiSound('tap');
    }
    if (openSet.has(item.id)) {
      update(openIds.filter((value) => value !== item.id));
      return;
    }
    update(type === 'single' ? [item.id] : [...openIds, item.id]);
  };

  return (
    <div className={`ui-accordion${className ? ` ${className}` : ''}`} aria-label={ariaLabel}>
      {items.map((item) => {
        const open = openSet.has(item.id);
        const triggerId = `${id}-trigger-${item.id}`;
        const panelId = `${id}-panel-${item.id}`;
        return (
          <article key={item.id} className={`ui-accordion__item${open ? ' is-open' : ''}`}>
            <button
              id={triggerId}
              type="button"
              className={`ui-accordion__trigger${chevronPosition === 'center' ? ' ui-accordion__trigger--center' : ''}`}
              aria-expanded={open}
              aria-controls={panelId}
              disabled={item.disabled}
              onClick={() => toggle(item)}
            >
              <span className="ui-accordion__title">{item.title}</span>
              {chevronPosition === 'center' ? (
                <>
                  <span className={`ui-accordion__chevron${open ? ' is-open' : ''}`} aria-hidden="true">
                    <svg viewBox="0 0 12 12" focusable="false">
                      <path d="M4.2 2.5 L7.8 6 L4.2 9.5" />
                    </svg>
                  </span>
                  <span className="ui-accordion__meta">
                    {item.badge && (
                      <span className={`ui-accordion__badge ui-accordion__badge--${item.badgeTone ?? 'default'}`}>
                        {item.badge}
                      </span>
                    )}
                  </span>
                </>
              ) : (
                <span className="ui-accordion__meta">
                  {item.badge && (
                    <span className={`ui-accordion__badge ui-accordion__badge--${item.badgeTone ?? 'default'}`}>
                      {item.badge}
                    </span>
                  )}
                  <span className={`ui-accordion__chevron${open ? ' is-open' : ''}`} aria-hidden="true">
                    <svg viewBox="0 0 12 12" focusable="false">
                      <path d="M4.2 2.5 L7.8 6 L4.2 9.5" />
                    </svg>
                  </span>
                </span>
              )}
            </button>
            <div
              id={panelId}
              className="ui-accordion__panel"
              role="region"
              aria-labelledby={triggerId}
              aria-hidden={!open}
            >
              <div className="ui-accordion__panel-inner">
                <div className="ui-accordion__content">{item.content}</div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

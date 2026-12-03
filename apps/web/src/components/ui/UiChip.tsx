import type { HTMLAttributes, ReactNode } from 'react';
import type { GameMode } from '@tabletop/game-codenames/core';

export interface UiChipProps extends Omit<HTMLAttributes<HTMLElement>, 'onClick'> {
  active?: boolean;
  selected?: boolean;
  muted?: boolean;
  disabled?: boolean;
  size?: 'md' | 'sm';
  onClick?: () => void;
  onRemove?: () => void;
  removeLabel?: string;
  children: ReactNode;
}

/** Универсальный компактный бейдж / чип статуса и тегов. */
export function UiChip({
  active = false,
  selected = false,
  muted = false,
  disabled = false,
  size = 'md',
  onClick,
  onRemove,
  removeLabel = 'Удалить',
  className,
  children,
  ...rest
}: UiChipProps) {
  const interactive = Boolean(onClick) && !onRemove;
  const classes = [
    'ui-chip',
    size === 'sm' ? 'ui-chip--sm' : '',
    active ? 'is-active' : '',
    selected ? 'is-selected' : '',
    muted ? 'is-muted' : '',
    interactive ? 'is-interactive' : '',
    disabled ? 'is-disabled' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  if (interactive) {
    return (
      <button
        type="button"
        className={classes}
        disabled={disabled}
        onClick={onClick}
        {...rest}
      >
        {children}
      </button>
    );
  }

  return (
    <span className={classes} {...rest}>
      {onRemove ? <span className="ui-chip__text">{children}</span> : children}
      {onRemove && (
        <button
          type="button"
          className="ui-chip__remove"
          disabled={disabled}
          aria-label={removeLabel}
          onClick={onRemove}
        >
          ×
        </button>
      )}
    </span>
  );
}

export interface UiModeBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  mode: GameMode;
  uppercase?: boolean;
}

/** Единый бейдж режима игры (Casual / Advanced) на токенах тем. */
export function UiModeBadge({
  mode,
  uppercase = false,
  className,
  ...rest
}: UiModeBadgeProps) {
  const classes = [
    'ui-mode-badge',
    `ui-mode-badge--${mode}`,
    uppercase ? 'ui-mode-badge--uppercase' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes} {...rest}>
      {mode === 'advanced'
        ? (uppercase ? 'ADVANCED' : 'Advanced')
        : (uppercase ? 'CASUAL' : 'Casual')}
    </span>
  );
}

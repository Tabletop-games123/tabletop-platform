import type { HTMLAttributes, ReactNode } from 'react';
import type { GameMode } from '@tabletop/game-codenames/core';

export interface UiChipProps extends HTMLAttributes<HTMLSpanElement> {
  active?: boolean;
  muted?: boolean;
  size?: 'md' | 'sm';
  children: ReactNode;
}

/** Универсальный компактный бейдж / чип статуса. */
export function UiChip({
  active = false,
  muted = false,
  size = 'md',
  className,
  children,
  ...rest
}: UiChipProps) {
  const classes = [
    'ui-chip',
    size === 'sm' ? 'ui-chip--sm' : '',
    active ? 'is-active' : '',
    muted ? 'is-muted' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes} {...rest}>
      {children}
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

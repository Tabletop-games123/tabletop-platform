import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { playUiSound } from '../../audio';

export type UiIconButtonVariant = 'default' | 'compact' | 'close' | 'notify';
export type UiIconButtonSize = 'md' | 'sm';

export interface UiIconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: UiIconButtonVariant;
  size?: UiIconButtonSize;
  active?: boolean;
  muted?: boolean;
  silent?: boolean;
  badge?: number | string | null;
  badgeAriaLabel?: string;
  badgeClassName?: string;
  'aria-label': string;
  children: ReactNode;
}

/** Универсальная иконочная и служебная кнопка (шапка, поповеры, чат, закрытие). */
export const UiIconButton = forwardRef<HTMLButtonElement, UiIconButtonProps>(function UiIconButton(
  {
    variant = 'default',
    size = 'md',
    active = false,
    muted = false,
    silent = false,
    badge,
    badgeAriaLabel,
    badgeClassName,
    type = 'button',
    className,
    disabled,
    onClick,
    children,
    ...rest
  },
  ref,
) {
  const classes = [
    'ui-button',
    'ui-button--icon',
    `ui-button--icon-${variant}`,
    size === 'sm' ? 'ui-button--sm' : '',
    active ? 'is-active' : '',
    muted ? 'is-muted' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const showBadge = badge !== undefined && badge !== null && badge !== '' && badge !== 0;

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      className={classes}
      onClick={(event) => {
        if (!silent && !disabled) {
          playUiSound('tap');
        }
        onClick?.(event);
      }}
      {...rest}
    >
      {children}
      {showBadge && (
        <span className={badgeClassName ? `ui-icon-button__badge ${badgeClassName}` : 'ui-icon-button__badge'} aria-label={badgeAriaLabel}>
          {badge}
        </span>
      )}
    </button>
  );
});

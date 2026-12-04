import { forwardRef } from 'react';
import type { ButtonHTMLAttributes } from 'react';
import { playUiSound } from '../../audio';

export type UiButtonVariant =
  | 'default'
  | 'secondary'
  | 'primary'
  | 'ghost'
  | 'warn'
  | 'danger'
  | 'screen-warn'
  | 'screen-danger';

export type UiButtonSize = 'md' | 'sm';

export interface UiButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: UiButtonVariant;
  size?: UiButtonSize;
  active?: boolean;
  selected?: boolean;
  fullWidth?: boolean;
  silent?: boolean;
}

/** Универсальная кнопка платформы на токенах UI-кита. */
export const UiButton = forwardRef<HTMLButtonElement, UiButtonProps>(function UiButton(
  {
    variant = 'default',
    size = 'md',
    active = false,
    selected = false,
    fullWidth = false,
    silent = false,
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
    variant !== 'default' ? `ui-button--${variant}` : '',
    size === 'sm' ? 'ui-button--sm' : '',
    active ? 'is-active' : '',
    selected ? 'is-selected' : '',
    fullWidth ? 'ui-button--full' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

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
    </button>
  );
});

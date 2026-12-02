import { forwardRef } from 'react';
import type { ButtonHTMLAttributes } from 'react';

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
}

/** Универсальная кнопка платформы на токенах UI-кита. */
export const UiButton = forwardRef<HTMLButtonElement, UiButtonProps>(function UiButton(
  {
    variant = 'default',
    size = 'md',
    active = false,
    selected = false,
    fullWidth = false,
    type = 'button',
    className,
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
    <button ref={ref} type={type} className={classes} {...rest}>
      {children}
    </button>
  );
});

import { forwardRef } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';

import { UiCloseIcon } from '../UiIcons';
import { UiIconButton } from './UiIconButton';

export type UiInputSize = 'md' | 'sm';

export interface UiInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: UiInputSize;
  invalid?: boolean;
  clearable?: boolean;
  onClear?: () => void;
  clearLabel?: string;
  wrapperClassName?: string;
  leadingIcon?: ReactNode;
}

/** Универсальное текстовое поле на токенах UI-кита. */
export const UiInput = forwardRef<HTMLInputElement, UiInputProps>(function UiInput(
  {
    size = 'md',
    invalid = false,
    clearable = false,
    onClear,
    clearLabel = 'Очистить',
    wrapperClassName,
    leadingIcon,
    className,
    value,
    disabled,
    ...rest
  },
  ref,
) {
  const showClear = clearable && !disabled && Boolean(value) && Boolean(onClear);
  const inputClasses = [
    'ui-input',
    size === 'sm' ? 'ui-input--sm' : '',
    invalid ? 'is-invalid' : '',
    clearable ? 'ui-input--clearable' : '',
    leadingIcon ? 'ui-input--leading' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const input = (
    <input
      ref={ref}
      value={value}
      disabled={disabled}
      aria-invalid={invalid || rest['aria-invalid']}
      className={inputClasses}
      {...rest}
    />
  );

  if (!clearable && !leadingIcon) {
    return input;
  }

  return (
    <div className={wrapperClassName ? `ui-input-wrap ${wrapperClassName}` : 'ui-input-wrap'}>
      {leadingIcon && <span className="ui-input__leading" aria-hidden="true">{leadingIcon}</span>}
      {input}
      {showClear && (
        <UiIconButton
          variant="close"
          size="sm"
          className="ui-input__clear"
          aria-label={clearLabel}
          onClick={onClear}
        >
          <UiCloseIcon />
        </UiIconButton>
      )}
    </div>
  );
});

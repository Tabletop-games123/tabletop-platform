import type { ReactNode } from 'react';
import { playUiSound } from '../../audio';

export interface UiCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  silent?: boolean;
  ariaLabel?: string;
  className?: string;
}

/** Универсальный чекбокс на токенах тем. */
export function UiCheckbox({
  checked,
  onChange,
  label,
  disabled = false,
  silent = false,
  ariaLabel,
  className,
}: UiCheckboxProps) {
  const classes = [
    'ui-checkbox',
    disabled ? 'is-disabled' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <label className={classes}>
      <input
        type="checkbox"
        className="ui-checkbox__input"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(event) => {
          if (!silent) {
            playUiSound('tap');
          }
          onChange(event.target.checked);
        }}
      />
      <span className="ui-checkbox__box" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false">
          <path d="M4.2 12.6 L9.4 17.8 L19.8 6.4" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      {label !== undefined && <span className="ui-checkbox__label">{label}</span>}
    </label>
  );
}

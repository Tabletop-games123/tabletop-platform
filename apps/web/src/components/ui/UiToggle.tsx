import type { ReactNode } from 'react';
import { playUiSound } from '../../audio';

export interface UiToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  silent?: boolean;
  ariaLabel?: string;
  className?: string;
}

/** Универсальный переключатель (тумблер) на токенах тем. */
export function UiToggle({
  checked,
  onChange,
  label,
  disabled = false,
  silent = false,
  ariaLabel,
  className,
}: UiToggleProps) {
  const classes = [
    'ui-toggle',
    checked ? 'is-checked' : '',
    disabled ? 'is-disabled' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <label className={classes}>
      <input
        type="checkbox"
        role="switch"
        className="ui-toggle__input"
        checked={checked}
        disabled={disabled}
        aria-checked={checked}
        aria-label={ariaLabel}
        onChange={(event) => {
          if (!silent) {
            playUiSound('switch');
          }
          onChange(event.target.checked);
        }}
      />
      <span className="ui-toggle__track" aria-hidden="true">
        <span className="ui-toggle__thumb" />
      </span>
      {label != null && <span className="ui-toggle__label">{label}</span>}
    </label>
  );
}

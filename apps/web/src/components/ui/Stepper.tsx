import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { playUiSound } from '../../audio';

export interface StepperProps {
  value: number;
  onChange: (next: number) => void;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  prefix?: string;
  formatValue?: (value: number) => string;
  presets?: number[];
  editable?: boolean;
  size?: 'sm' | 'md';
  disabled?: boolean;
  silent?: boolean;
  ariaLabel: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function Stepper({
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
  prefix,
  formatValue,
  presets,
  editable = true,
  size = 'md',
  disabled = false,
  silent = false,
  ariaLabel,
}: StepperProps) {
  const holdDelay = useRef<number | null>(null);
  const repeatTimer = useRef<number | null>(null);
  const holding = useRef(false);
  const suppressClick = useRef(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    if (!editing) setDraft(String(value));
  }, [value, editing]);

  const clearHold = () => {
    if (holdDelay.current !== null) window.clearTimeout(holdDelay.current);
    if (repeatTimer.current !== null) window.clearInterval(repeatTimer.current);
    holdDelay.current = null;
    repeatTimer.current = null;
    holding.current = false;
  };

  useEffect(() => () => clearHold(), []);

  const valueFor = (next: number): number => clamp(
    Math.round((next - min) / step) * step + min,
    min,
    max,
  );

  const stepBy = (direction: -1 | 1, delta = step) => {
    if (disabled) return;
    const next = valueFor(valueRef.current + direction * delta);
    if (next !== valueRef.current) {
      if (!silent) playUiSound('tap');
      onChange(next);
    }
  };

  const startHold = (direction: -1 | 1) => {
    clearHold();
    suppressClick.current = false;
    holdDelay.current = window.setTimeout(() => {
      holding.current = true;
      suppressClick.current = true;
      repeatTimer.current = window.setInterval(() => stepBy(direction), 80);
    }, 350);
  };

  const endHold = () => {
    suppressClick.current = holding.current;
    clearHold();
  };

  const handleClick = (direction: -1 | 1) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    stepBy(direction);
  };

  const commit = (raw = draft) => {
    const parsed = Number(raw.replace(',', '.').trim());
    if (Number.isFinite(parsed)) onChange(valueFor(parsed));
    setEditing(false);
    setDraft(String(valueFor(Number.isFinite(parsed) ? parsed : value)));
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
      event.preventDefault();
      stepBy(1);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
      event.preventDefault();
      stepBy(-1);
    } else if (event.key === 'PageUp') {
      event.preventDefault();
      stepBy(1, step * 5);
    } else if (event.key === 'PageDown') {
      event.preventDefault();
      stepBy(-1, step * 5);
    } else if (event.key === 'Home') {
      event.preventDefault();
      onChange(min);
    } else if (event.key === 'End') {
      event.preventDefault();
      onChange(max);
    } else if (editing && event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (editing && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setEditing(false);
      setDraft(String(value));
    }
  };

  const display = formatValue ? formatValue(value) : String(value);
  const prefixText = prefix && value > 0 ? prefix : '';
  const atMin = value <= min;
  const atMax = value >= max;

  return (
    <div className={`ui-stepper ui-stepper--${size}${disabled ? ' is-disabled' : ''}`}>
      <div className="ui-stepper__control" role="group" aria-label={ariaLabel}>
        <button
          type="button"
          className="ui-stepper__button"
          aria-label={`${ariaLabel}: уменьшить`}
          disabled={disabled || atMin}
          onPointerDown={() => startHold(-1)}
          onPointerUp={endHold}
          onPointerLeave={endHold}
          onBlur={endHold}
          onClick={() => handleClick(-1)}
        >
          −
        </button>
        <span className="ui-stepper__value">
          {prefixText && <span className="ui-stepper__prefix" aria-hidden="true">{prefixText}</span>}
          {editing ? (
            <input
              className="ui-stepper__input"
              value={draft}
              inputMode="numeric"
              aria-label={ariaLabel}
              disabled={disabled}
              autoFocus
              onChange={(event) => setDraft(event.target.value)}
              onBlur={() => commit()}
              onKeyDown={handleKeyDown}
            />
          ) : (
            <input
              className="ui-stepper__input"
              value={display}
              aria-label={ariaLabel}
              disabled={disabled}
              readOnly
              onFocus={(event) => {
                if (!editable) return;
                setEditing(true);
                setDraft(String(value));
                event.currentTarget.select();
              }}
              onKeyDown={handleKeyDown}
            />
          )}
          {suffix && <span className="ui-stepper__suffix">{suffix}</span>}
        </span>
        <button
          type="button"
          className="ui-stepper__button"
          aria-label={`${ariaLabel}: увеличить`}
          disabled={disabled || atMax}
          onPointerDown={() => startHold(1)}
          onPointerUp={endHold}
          onPointerLeave={endHold}
          onBlur={endHold}
          onClick={() => handleClick(1)}
        >
          +
        </button>
      </div>
      {presets && presets.length > 0 && (
        <div className="ui-stepper__presets">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`ui-stepper__preset${value === preset ? ' is-selected' : ''}`}
              disabled={disabled}
              onClick={() => {
                const next = valueFor(preset);
                if (!silent && next !== value) playUiSound('tap');
                onChange(next);
              }}
            >
              {formatValue ? formatValue(preset) : `${prefix && preset > 0 ? prefix : ''}${preset}`}{suffix ? ` ${suffix}` : ''}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

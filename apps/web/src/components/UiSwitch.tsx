import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { playUiSound } from '../audio';

export interface UiSwitchOption<T extends string> {
  id: T;
  label: ReactNode;
  badge?: number | string;
  disabled?: boolean;
}

interface UiSwitchProps<T extends string> {
  options: readonly UiSwitchOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  ariaLabel: string;
  role?: 'tablist' | 'radiogroup';
  silent?: boolean;
  className?: string;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function UiSwitch<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  role = 'tablist',
  silent = false,
  className,
}: UiSwitchProps<T>) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const wasInactiveRef = useRef(value === null);
  const [thumb, setThumb] = useState<{ left: number; width: number; instant: boolean } | null>(null);

  const activeIndex = value === null ? -1 : options.findIndex((item) => item.id === value);

  const measure = useCallback((instant: boolean) => {
    if (activeIndex < 0) {
      wasInactiveRef.current = true;
      return;
    }
    const button = optionRefs.current[activeIndex];
    if (!button) return;
    setThumb({
      left: button.offsetLeft,
      width: button.offsetWidth,
      instant: instant || wasInactiveRef.current,
    });
    wasInactiveRef.current = false;
  }, [activeIndex]);

  useIsomorphicLayoutEffect(() => {
    measure(false);
  }, [measure, options]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure(true));
    observer.observe(track);
    return () => observer.disconnect();
  }, [measure]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const enabled = options.filter((item) => !item.disabled);
    if (enabled.length === 0) return;
    event.preventDefault();
    const currentPos = enabled.findIndex((item) => item.id === value);
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const nextPos = currentPos === -1
      ? 0
      : (currentPos + delta + enabled.length) % enabled.length;
    const nextOption = enabled[nextPos];
    if (!nextOption) return;
    if (!silent && nextOption.id !== value) {
      playUiSound('switch');
    }
    onChange(nextOption.id);
    const domIndex = options.findIndex((item) => item.id === nextOption.id);
    optionRefs.current[domIndex]?.focus();
  };

  const trackStyle = {
    '--switch-count': Math.max(1, options.length),
  } as CSSProperties;

  const thumbStyle: CSSProperties = thumb
    ? {
        width: `${thumb.width}px`,
        transform: `translate3d(${thumb.left}px, 0, 0)`,
        opacity: activeIndex >= 0 ? 1 : 0,
        transition: thumb.instant ? 'opacity 140ms ease' : undefined,
      }
    : { opacity: 0 };

  return (
    <div
      ref={trackRef}
      className={`ui-switch${className ? ` ${className}` : ''}`}
      role={role}
      aria-label={ariaLabel}
      style={trackStyle}
      onKeyDown={handleKeyDown}
    >
      <span className="ui-switch__thumb" aria-hidden="true" style={thumbStyle} />
      {options.map((option, index) => {
        const selected = option.id === value;
        const roleProps = role === 'radiogroup'
          ? { role: 'radio' as const, 'aria-checked': selected }
          : { role: 'tab' as const, 'aria-selected': selected };

        return (
          <button
            key={option.id}
            ref={(el) => {
              optionRefs.current[index] = el;
            }}
            type="button"
            disabled={option.disabled}
            tabIndex={selected || (activeIndex < 0 && index === 0) ? 0 : -1}
            className={`ui-switch__option${selected ? ' is-active' : ''}`}
            onClick={() => {
              if (!selected && !option.disabled) {
                if (!silent) {
                  playUiSound('switch');
                }
                onChange(option.id);
              }
            }}
            {...roleProps}
          >
            <span className="ui-switch__label">{option.label}</span>
            {option.badge !== undefined && option.badge !== null && option.badge !== '' && (
              <span className="ui-switch__badge">{option.badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { positionPopover } from '../../ui/popoverPosition';
import { playUiSound } from '../../audio';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

interface SelectProps<T extends string = string> {
  value: T;
  onChange: (value: T) => void;
  options: SelectOption<T>[];
  placeholder?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  fullWidth?: boolean;
  silent?: boolean;
  ariaLabel?: string;
}

function nextEnabled(options: SelectOption[], from: number, direction: -1 | 1): number {
  if (options.length === 0) return -1;
  for (let step = 1; step <= options.length; step += 1) {
    const index = (from + direction * step + options.length) % options.length;
    if (!options[index]?.disabled) return index;
  }
  return -1;
}

function firstEnabled(options: SelectOption[], fromEnd = false): number {
  if (options.length === 0) return -1;
  for (let index = 0; index < options.length; index += 1) {
    const target = fromEnd ? options.length - 1 - index : index;
    if (!options[target]?.disabled) return target;
  }
  return -1;
}

export function Select<T extends string = string>({
  value,
  onChange,
  options,
  placeholder,
  size = 'md',
  disabled = false,
  fullWidth = true,
  silent = false,
  ariaLabel,
}: SelectProps<T>) {
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const typeahead = useRef({ buffer: '', timer: 0 });
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() => options.findIndex((option) => option.value === value));
  const [position, setPosition] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);

  const selected = options.find((option) => option.value === value);
  const selectedIndex = options.findIndex((option) => option.value === value);

  const close = (focus = true) => {
    setOpen(false);
    setPosition(null);
    if (focus) triggerRef.current?.focus();
  };

  const openMenu = (startAtEnd = false) => {
    if (disabled) return;
    const initial = selectedIndex >= 0 ? selectedIndex : firstEnabled(options, startAtEnd);
    setActiveIndex(initial);
    setOpen(true);
  };

  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    if (!silent && option.value !== value) playUiSound('tap');
    onChange(option.value);
    close();
  };

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const trigger = triggerRef.current;
      const menu = menuRef.current;
      if (!trigger || !menu) return;
      const anchor = trigger.getBoundingClientRect();
      const next = positionPopover({
        anchor,
        placement: 'bottom-start',
        offset: 6,
        viewportPadding: 8,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        floating: { width: Math.max(anchor.width, 180), height: Math.min(menu.scrollHeight, 280) },
      });
      setPosition({
        left: next.left,
        top: next.top,
        width: Math.max(anchor.width, 180),
        maxHeight: Math.min(280, next.maxHeight),
      });
    };
    update();
    const frame = window.requestAnimationFrame(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => () => {
    if (typeahead.current.timer) window.clearTimeout(typeahead.current.timer);
  }, []);

  const move = (direction: -1 | 1) => {
    setActiveIndex((current) => {
      const from = current >= 0 ? current : (direction > 0 ? -1 : options.length);
      return nextEnabled(options, from, direction);
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        openMenu(event.key === 'ArrowUp');
      } else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        setOpen(true);
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      move(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      move(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(firstEnabled(options));
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(firstEnabled(options, true));
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(activeIndex);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') {
      close(false);
    } else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const current = typeahead.current;
      current.buffer += event.key.toLocaleLowerCase('ru-RU');
      if (current.timer) window.clearTimeout(current.timer);
      current.timer = window.setTimeout(() => { current.buffer = ''; }, 500);
      const found = options.findIndex((option) => (
        !option.disabled && option.label.toLocaleLowerCase('ru-RU').startsWith(current.buffer)
      ));
      if (found >= 0) {
        event.preventDefault();
        setActiveIndex(found);
      }
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`ui-select ui-select--${size}${fullWidth ? ' ui-select--full' : ''}${open ? ' is-open' : ''}`}
        role="combobox"
        aria-label={ariaLabel ?? placeholder ?? selected?.label}
        aria-expanded={open}
        aria-controls={listId}
        aria-haspopup="listbox"
        aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        disabled={disabled}
        onClick={() => { if (open) close(); else openMenu(); }}
        onKeyDown={handleKeyDown}
      >
        <span className="ui-select__value">
          {selected?.icon && <span className="ui-select__icon" aria-hidden="true">{selected.icon}</span>}
          <span className="ui-select__label">
            {selected?.label ?? placeholder ?? 'Выберите'}
            {selected?.description && <span className="ui-select__description">{selected.description}</span>}
          </span>
        </span>
        <svg className="ui-select__chevron" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 6 L8 10 L12 6" />
        </svg>
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          id={listId}
          className={`ui-select__menu${position ? ' is-positioned' : ''}`}
          role="listbox"
          aria-label={ariaLabel ?? placeholder}
          style={position ? {
            left: position.left,
            top: position.top,
            width: position.width,
            maxHeight: position.maxHeight,
          } : undefined}
        >
          {options.map((option, index) => (
            <button
              key={option.value}
              id={`${listId}-${index}`}
              type="button"
              role="option"
              aria-selected={option.value === value}
              aria-disabled={option.disabled || undefined}
              className={`ui-select__option${index === activeIndex ? ' is-active' : ''}${option.value === value ? ' is-selected' : ''}`}
              disabled={option.disabled}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(index)}
            >
              <span className="ui-select__option-icon" aria-hidden="true">
                {option.icon ?? <span className="ui-select__option-dot" />}
              </span>
              <span className="ui-select__option-text">
                <span>{option.label}</span>
                {option.description && <span>{option.description}</span>}
              </span>
              {option.value === value && <span className="ui-select__check" aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

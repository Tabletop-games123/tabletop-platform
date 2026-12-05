import {
  Children,
  cloneElement,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactElement, ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { positionPopover } from '../../ui/popoverPosition';
import type { PopoverPlacement } from '../../ui/popoverPosition';

export interface TooltipProps {
  content: ReactNode;
  children: ReactElement;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  delay?: number;
  shortcut?: string;
  disabled?: boolean;
}

interface TooltipGroup {
  lastCloseAt: () => number;
  noteClose: () => void;
}

const TooltipContext = createContext<TooltipGroup | null>(null);
const SKIP_DELAY_MS = 200;

export function TooltipProvider({ children }: { children: ReactNode }) {
  const lastClose = useRef(0);
  const value = useMemo<TooltipGroup>(() => ({
    lastCloseAt: () => lastClose.current,
    noteClose: () => { lastClose.current = Date.now(); },
  }), []);
  return <TooltipContext.Provider value={value}>{children}</TooltipContext.Provider>;
}

function placementFor(side: NonNullable<TooltipProps['side']>, align: NonNullable<TooltipProps['align']>): PopoverPlacement {
  if (align === 'center') return side;
  return `${side}-${align}` as PopoverPlacement;
}

function mergeHandler<T extends (...args: never[]) => unknown>(first: T | undefined, second: T): T {
  return ((...args: never[]) => {
    first?.(...args);
    second(...args);
  }) as T;
}

export function Tooltip({
  content,
  children,
  side = 'top',
  align = 'center',
  delay = 1250,
  shortcut,
  disabled = false,
}: TooltipProps) {
  const group = useContext(TooltipContext);
  const id = useId();
  const triggerRef = useRef<HTMLElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const close = useCallback((remember = true) => {
    clearTimer();
    setOpen(false);
    setPosition(null);
    if (remember) group?.noteClose();
  }, [clearTimer, group]);

  const show = useCallback(() => {
    if (disabled) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches) return;
    clearTimer();
    const instant = group ? Date.now() - group.lastCloseAt() <= SKIP_DELAY_MS : false;
    timerRef.current = window.setTimeout(() => {
      setOpen(true);
      timerRef.current = null;
    }, instant ? 0 : delay);
  }, [clearTimer, delay, disabled, group]);

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const trigger = triggerRef.current;
      const tooltip = tooltipRef.current;
      if (!trigger || !tooltip) return;
      const next = positionPopover({
        anchor: trigger.getBoundingClientRect(),
        placement: placementFor(side, align),
        offset: 7,
        viewportPadding: 8,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        floating: { width: tooltip.offsetWidth, height: tooltip.offsetHeight },
      });
      setPosition({ left: next.left, top: next.top });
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
  }, [open, side, align]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
    };
    const onScroll = () => close(false);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, close]);

  useEffect(() => {
    const onWindowBlur = () => close(false);
    const onVisibilityChange = () => {
      if (document.hidden) close(false);
    };
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [close]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  if (disabled || !isValidElement(children)) return children;
  const child = Children.only(children) as ReactElement<Record<string, unknown>>;
  const childRef = (child.props.ref ?? (child as ReactElement & { ref?: React.Ref<HTMLElement> }).ref) as React.Ref<HTMLElement> | undefined;

  const mergedRef = (node: HTMLElement | null) => {
    triggerRef.current = node;
    if (typeof childRef === 'function') childRef(node);
    else if (childRef && typeof childRef === 'object') {
      (childRef as { current: HTMLElement | null }).current = node;
    }
  };

  const triggerProps = {
    ref: mergedRef,
    'aria-describedby': open ? id : undefined,
    onMouseEnter: mergeHandler(child.props.onMouseEnter as (() => void) | undefined, show),
    onMouseLeave: mergeHandler(child.props.onMouseLeave as (() => void) | undefined, () => close()),
    onFocus: mergeHandler(child.props.onFocus as ((event: React.FocusEvent<HTMLElement>) => void) | undefined, (event: React.FocusEvent<HTMLElement>) => {
      try {
        if (!event.currentTarget.matches(':focus-visible')) return;
      } catch {
        // Если браузер не поддерживает :focus-visible, оставляем стандартное поведение.
      }
      show();
    }),
    onBlur: mergeHandler(child.props.onBlur as (() => void) | undefined, () => close()),
    onClick: mergeHandler(child.props.onClick as (() => void) | undefined, () => close()),
    onPointerDown: mergeHandler(child.props.onPointerDown as (() => void) | undefined, (event: React.PointerEvent) => {
      if (event.pointerType !== 'mouse') close();
    }),
    onPointerUp: mergeHandler(child.props.onPointerUp as (() => void) | undefined, (event: React.PointerEvent) => {
      if (event.pointerType !== 'mouse') close();
    }),
  };

  const tooltip = open && typeof document !== 'undefined' ? createPortal(
    <div
      ref={tooltipRef}
      id={id}
      role="tooltip"
      className={`ui-tooltip${position ? ' is-positioned' : ''}`}
      style={position ? { left: position.left, top: position.top } : undefined}
    >
      <span>{content}</span>
      {shortcut && <kbd className="ui-tooltip__shortcut">{shortcut}</kbd>}
    </div>,
    document.body,
  ) : null;

  return (
    <>
      {cloneElement(child, triggerProps)}
      {tooltip}
    </>
  );
}

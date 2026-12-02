import { createPortal } from 'react-dom';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { CSSProperties, ReactNode } from 'react';

import { positionPopover } from '../ui/popoverPosition';
import type { PopoverPlacement, PopoverPositionResult } from '../ui/popoverPosition';
import { registerPopover } from '../ui/popoverManager';

export type UiPopoverAnchor = HTMLElement | { x: number; y: number };

interface UiPopoverProps {
  open: boolean;
  onClose: () => void;
  anchor: UiPopoverAnchor | null;
  placement?: PopoverPlacement;
  offset?: number;
  role?: 'dialog' | 'menu' | 'listbox';
  ariaLabel: string;
  mobileMode?: 'sheet' | 'popover';
  className?: string;
  id?: string | undefined;
  children: ReactNode;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
const SHEET_QUERY = '(max-width: 640px), (pointer: coarse)';
const CLOSE_ANIMATION_MS = 90;

function isElementAnchor(anchor: UiPopoverAnchor): anchor is HTMLElement {
  return 'getBoundingClientRect' in anchor;
}

function anchorRect(anchor: UiPopoverAnchor): DOMRect {
  if (isElementAnchor(anchor)) return anchor.getBoundingClientRect();
  return {
    top: anchor.y,
    left: anchor.x,
    right: anchor.x,
    bottom: anchor.y,
    width: 0,
    height: 0,
    x: anchor.x,
    y: anchor.y,
    toJSON: () => ({}),
  } as DOMRect;
}

export function UiPopover({
  open,
  onClose,
  anchor,
  placement = 'bottom-end',
  offset = 6,
  role = 'dialog',
  ariaLabel,
  mobileMode = 'sheet',
  className,
  id,
  children,
}: UiPopoverProps) {
  const autoId = useId();
  const managerId = id ?? autoId;
  const anchorElement = anchor && isElementAnchor(anchor) ? anchor : null;
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const suppressFocusReturnRef = useRef(false);
  const wasOpenRef = useRef(open);

  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const [isSheet, setIsSheet] = useState(() => (
    mobileMode === 'sheet' &&
    typeof window !== 'undefined' &&
    window.matchMedia(SHEET_QUERY).matches
  ));
  const [position, setPosition] = useState<PopoverPositionResult | null>(null);
  const positionAnchorRef = useRef<UiPopoverAnchor | null>(null);

  onCloseRef.current = onClose;

  useEffect(() => {
    if (mobileMode !== 'sheet') {
      setIsSheet(false);
      return;
    }
    const query = window.matchMedia(SHEET_QUERY);
    const update = () => setIsSheet(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [mobileMode]);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      setPosition(null);
      positionAnchorRef.current = null;
      suppressFocusReturnRef.current = false;
      return;
    }
    if (!rendered) return;
    setClosing(true);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
    }, CLOSE_ANIMATION_MS);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  useEffect(() => {
    if (!open) return;
    return registerPopover(managerId, () => onCloseRef.current());
  }, [managerId, open]);

  const updatePosition = useCallback(() => {
    if (!anchor || isSheet) return;
    const node = popoverRef.current;
    if (!node) return;
    const next = positionPopover({
      anchor: anchorRect(anchor),
      placement,
      offset,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      floating: { width: node.offsetWidth, height: node.offsetHeight },
    });
    positionAnchorRef.current = anchor;
    setPosition(next);
  }, [anchor, isSheet, offset, placement]);

  useIsomorphicLayoutEffect(() => {
    if (!open || !rendered || isSheet || !anchor) return;
    // Первый расчёт делаем синхронно в layout-фазе: до него поповер скрыт
    // классом is-awaiting-position и не успевает мигнуть в (0, 0).
    updatePosition();
    let frame = window.requestAnimationFrame(updatePosition);
    const node = popoverRef.current;
    const observer = node && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          window.cancelAnimationFrame(frame);
          frame = window.requestAnimationFrame(updatePosition);
        })
      : null;
    if (node && observer) observer.observe(node);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchor, isSheet, open, rendered, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const root = popoverRef.current;
    if (!root) return;
    if (
      role !== 'menu' &&
      role !== 'listbox' &&
      !(root.contains(document.activeElement) && document.activeElement !== root)
    ) {
      root.focus({ preventScroll: true });
    }
  }, [open, role]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (anchorElement?.contains(target)) return;
      if ((target as Element).closest?.('.overlay-scrollbar')) return;
      suppressFocusReturnRef.current = true;
      onCloseRef.current();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onCloseRef.current();
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [anchorElement, open]);

  useEffect(() => {
    if (wasOpenRef.current && !open) {
      const focusInside = popoverRef.current?.contains(document.activeElement) ?? false;
      if (!suppressFocusReturnRef.current && focusInside && anchorElement?.isConnected) {
        anchorElement.focus({ preventScroll: true });
      }
    }
    wasOpenRef.current = open;
  }, [anchorElement, open]);

  if (!anchor || (!open && !rendered)) return null;

  const visiblePosition = positionAnchorRef.current === anchor ? position : null;
  const awaitingPosition = !isSheet && !visiblePosition;
  const sheetClass = isSheet ? ' ui-popover--sheet' : '';
  const stateClass = closing ? ' is-closing' : '';
  const style: CSSProperties | undefined = isSheet
    ? undefined
    : {
        left: visiblePosition?.left ?? 0,
        top: visiblePosition?.top ?? 0,
        maxHeight: visiblePosition?.maxHeight,
        transformOrigin: visiblePosition?.transformOrigin,
      };

  return createPortal(
    <>
      {isSheet && (
        <div
          className={`ui-popover-backdrop${closing ? ' is-closing' : ''}`}
          aria-hidden="true"
        />
      )}
      <div
        ref={popoverRef}
        id={managerId}
        role={role}
        aria-label={ariaLabel}
        aria-modal={isSheet && role === 'dialog' ? true : undefined}
        tabIndex={-1}
        className={`ui-popover${sheetClass}${stateClass}${awaitingPosition ? ' is-awaiting-position' : ''}${className ? ` ${className}` : ''}`}
        data-placement={visiblePosition?.resolvedPlacement ?? placement}
        data-state={closing ? 'closing' : 'open'}
        style={style}
      >
        {isSheet && <div className="ui-popover__grabber" aria-hidden="true" />}
        {children}
      </div>
    </>,
    document.body,
  );
}

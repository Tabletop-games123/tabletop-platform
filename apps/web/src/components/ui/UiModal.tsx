import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { syncOverlayScrollbars } from '../../ui/overlayScrollbars';
import { UiCloseIcon } from '../UiIcons';
import { UiIconButton } from './UiIconButton';

const UiModalCloseContext = createContext<(() => void) | null>(null);

/** Возвращает анимированный обработчик закрытия ближайшего UiModal. */
export function useUiModalClose(): (() => void) | null {
  return useContext(UiModalCloseContext);
}

export interface UiModalProps {
  open?: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  headerExtra?: ReactNode;
  hideClose?: boolean;
  closeLabel?: string;
  ariaLabel: string;
  id?: string;
  className?: string;
  backdropClassName?: string;
  headerClassName?: string;
  closeClassName?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  autoFocusClose?: boolean;
  children: ReactNode;
}

const openModalStack: symbol[] = [];

/** Универсальное модальное окно платформы на базе .ui-surface и токенов тем. */
export function UiModal({
  open = true,
  onClose,
  title,
  subtitle,
  headerExtra,
  hideClose = false,
  closeLabel = 'Закрыть',
  ariaLabel,
  id,
  className,
  backdropClassName,
  headerClassName,
  closeClassName,
  closeOnBackdrop = true,
  closeOnEscape = true,
  autoFocusClose = true,
  children,
}: UiModalProps) {
  const wasOpenRef = useRef(false);
  const modalTokenRef = useRef(Symbol('ui-modal'));
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [opening, setOpening] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
  }, []);

  useLayoutEffect(() => {
    if (open) {
      setClosing(false);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      const isTest = import.meta.env.MODE === 'test';
      const reduced = typeof window !== 'undefined'
        && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (!isTest && !reduced && typeof window !== 'undefined') {
        setOpening(true);
        const timer = window.setTimeout(() => {
          setOpening(false);
          syncOverlayScrollbars();
        }, 200);
        return () => window.clearTimeout(timer);
      }
    }
    return undefined;
  }, [open]);

  useEffect(() => {
    syncOverlayScrollbars();
  }, [opening, closing]);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    } else if (!open && wasOpenRef.current) {
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    }
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const token = modalTokenRef.current;
    openModalStack.push(token);
    return () => {
      const idx = openModalStack.lastIndexOf(token);
      if (idx !== -1) openModalStack.splice(idx, 1);
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, [open]);
  const handleClose = useCallback(() => {
    if (closing) return;
    const isTest = import.meta.env.MODE === 'test';
    const reduced = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (isTest || reduced || typeof window === 'undefined') {
      onClose();
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, 145);
  }, [closing, onClose]);

  useEffect(() => {
    if (!open || !closeOnEscape) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && openModalStack[openModalStack.length - 1] === modalTokenRef.current) {
        event.stopPropagation();
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, closeOnEscape, handleClose]);

  if (!open) {
    return null;
  }

  return (
    <UiModalCloseContext.Provider value={handleClose}>
      <div
        className={[
          'ui-modal-backdrop',
          backdropClassName,
          closing ? 'is-closing' : '',
        ].filter(Boolean).join(' ')}
        onClick={closeOnBackdrop ? handleClose : undefined}
      >
        <div
          id={id}
          className={[
            'ui-modal',
            'ui-surface',
            className,
            closing ? 'is-closing' : '',
          ].filter(Boolean).join(' ')}
          data-overlay-scrollbars={opening || closing ? 'hide' : undefined}
          onAnimationEnd={() => {
            if (opening) setOpening(false);
            syncOverlayScrollbars();
          }}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          onClick={(event) => event.stopPropagation()}
        >
        {(title || subtitle || headerExtra || !hideClose) && (
          <header className={headerClassName ? `ui-modal__header ${headerClassName}` : 'ui-modal__header'}>
            <div className="ui-modal__title-wrap">
              {title && <strong>{title}</strong>}
              {subtitle && <span>{subtitle}</span>}
            </div>
            {(headerExtra || !hideClose) && (
              <div className="ui-modal__header-actions">
                {headerExtra}
                {!hideClose && (
                  <UiIconButton
                    variant="close"
                    className={closeClassName}
                    aria-label={closeLabel}
                    autoFocus={autoFocusClose}
                    onClick={handleClose}
                  >
                    <UiCloseIcon />
                  </UiIconButton>
                )}
              </div>
            )}
          </header>
        )}
        {children}
      </div>
    </div>
    </UiModalCloseContext.Provider>
  );
}

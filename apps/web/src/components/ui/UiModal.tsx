import { useCallback, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import { playUiSound } from '../../games/codenames/sound';
import { UiCloseIcon } from '../UiIcons';
import { UiIconButton } from './UiIconButton';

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

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      playUiSound('open');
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
    playUiSound('close');
    onClose();
  }, [onClose]);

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
    <div
      className={backdropClassName ? `ui-modal-backdrop ${backdropClassName}` : 'ui-modal-backdrop'}
      onClick={closeOnBackdrop ? handleClose : undefined}
    >
      <div
        id={id}
        className={className ? `ui-modal ui-surface ${className}` : 'ui-modal ui-surface'}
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
  );
}

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { UiCloseIcon } from '../UiIcons';
import { UiIconButton } from './UiIconButton';

export interface UiToastProps {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  className?: string;
}

/** Компактное уведомление в углу экрана на токенах UI-кита. */
export function UiToast({
  open,
  title,
  description,
  actions,
  onClose,
  className,
}: UiToastProps) {
  if (!open || typeof document === 'undefined') {
    return null;
  }
  return createPortal(
    <div className={className ? `ui-toast ${className}` : 'ui-toast'} role="status" aria-live="polite">
      <div className="ui-toast__content">
        <strong>{title}</strong>
        {description && <span>{description}</span>}
      </div>
      {actions && <div className="ui-toast__actions">{actions}</div>}
      <UiIconButton
        variant="close"
        size="sm"
        className="ui-toast__close"
        aria-label="Скрыть уведомление"
        onClick={onClose}
      >
        <UiCloseIcon />
      </UiIconButton>
    </div>,
    document.body,
  );
}

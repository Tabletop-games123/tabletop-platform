import { useEffect } from 'react';
import { createPortal } from 'react-dom';

import { UiCloseIcon } from '../UiIcons';
import { UiIconButton } from './UiIconButton';

export interface UiLightboxProps {
  open: boolean;
  src: string;
  alt?: string;
  onClose: () => void;
  closeLabel?: string;
}

/** Полноэкранный просмотр изображения поверх модалок и поповеров. */
export function UiLightbox({
  open,
  src,
  alt = '',
  onClose,
  closeLabel = 'Закрыть просмотр',
}: UiLightboxProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Lightbox живёт поверх профиля: Escape не должен закрывать обе модалки.
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      className="ui-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="Просмотр аватарки"
      onClick={(event) => {
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="ui-lightbox__stage" onClick={(event) => event.stopPropagation()}>
        <img src={src} alt={alt} />
        <UiIconButton
          variant="close"
          className="ui-close-control ui-lightbox__close"
          aria-label={closeLabel}
          onClick={onClose}
          autoFocus
        >
          <UiCloseIcon />
        </UiIconButton>
      </div>
    </div>,
    document.body,
  );
}

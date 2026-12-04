import { useEffect } from 'react';

import type { SystemNoticeEvent } from '@tabletop/shared';

export function RoomNoticeBanner({
  notice,
  onClose,
}: {
  notice: SystemNoticeEvent;
  onClose: () => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, 10_000);
    return () => window.clearTimeout(timer);
  }, [notice.id, onClose]);

  return (
    <div
      className={`room-notice-banner room-notice-banner--${notice.tone}`}
      role="status"
      aria-live="polite"
    >
      <span>{notice.text}</span>
      <button type="button" className="room-notice-banner__close" aria-label="Закрыть" onClick={onClose}>
        ×
      </button>
    </div>
  );
}

import { useEffect, useState } from 'react';

import { guestAvatarUrl } from '../network/api';

type AvatarStage = 'custom' | 'generated' | 'fallback';

export interface AvatarImageProps {
  src: string | null;
  seed: string;
  alt?: string;
}

function PersonSilhouette() {
  return (
    <svg
      className="profile-avatar__fallback"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 21 C5.5 16.6 8.2 14.5 12 14.5 C15.8 14.5 18.5 16.6 19.5 21" />
    </svg>
  );
}

/** Кастомная аватарка → процедурная → нейтральный силуэт. */
export function AvatarImage({ src, seed, alt = '' }: AvatarImageProps) {
  const [stage, setStage] = useState<AvatarStage>(src ? 'custom' : 'generated');

  useEffect(() => {
    setStage(src ? 'custom' : 'generated');
  }, [seed, src]);

  if (stage === 'custom' && src) {
    return (
      <img
        src={src}
        alt={alt}
        data-avatar-stage="custom"
        onError={() => setStage('generated')}
      />
    );
  }

  if (stage === 'generated') {
    return (
      <img
        src={guestAvatarUrl(seed)}
        alt={alt}
        data-avatar-stage="generated"
        onError={() => setStage('fallback')}
      />
    );
  }

  return <PersonSilhouette />;
}

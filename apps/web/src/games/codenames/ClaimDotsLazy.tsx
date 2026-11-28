import { Suspense, lazy } from 'react';
import type { ComponentType } from 'react';

import type { ClaimContentProps } from '../../chat/types';

const ClaimDots = lazy(async () => {
  const module = await import('@tabletop/game-codenames');
  return { default: module.ClaimDots as unknown as ComponentType<ClaimContentProps> };
});

/** Ленивая обёртка: чат не тянет React-пакет игры до открытия клейма. */
export function ClaimDotsLazy(props: ClaimContentProps) {
  return (
    <Suspense fallback={null}>
      <ClaimDots {...props} />
    </Suspense>
  );
}

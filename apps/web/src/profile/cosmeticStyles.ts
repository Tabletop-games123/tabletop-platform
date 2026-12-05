import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import type { CosmeticItem } from '@tabletop/shared';

export type CosmeticAnimation = 'none' | 'gold_foil' | 'shimmer' | 'pulse' | 'glow' | 'prism' | 'spin';

export const COSMETIC_ANIMATIONS: ReadonlyArray<{ value: CosmeticAnimation; label: string }> = [
  { value: 'none', label: 'Без анимации' },
  { value: 'gold_foil', label: 'Золотая фольга (Премиум)' },
  { value: 'shimmer', label: 'Мягкий перелив (Shimmer)' },
  { value: 'pulse', label: 'Мягкое дыхание (Pulse)' },
  { value: 'glow', label: 'Свечение (Glow)' },
  { value: 'prism', label: 'Радужный перелив (Prism)' },
  { value: 'spin', label: 'Вращение (Spin)' },
];

export interface ParsedCosmeticStyle {
  color: string;
  gradient: string;
  textColor: string;
  textGradient: string;
  iconColor: string;
  iconGradient: string;
  animation: CosmeticAnimation;
}

const VALID_ANIMATIONS = new Set<string>(COSMETIC_ANIMATIONS.map((a) => a.value));

function safeCssColor(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  if (!s || s.length > 160) return '';
  // Reject obvious CSS injection characters
  if (/[;{}<>\\]|url\s*\(|expression\s*\(/i.test(s)) return '';
  return s;
}

export function parseCosmeticStyle(config?: Record<string, unknown> | null): ParsedCosmeticStyle {
  const c = config ?? {};
  const animRaw = typeof c.animation === 'string' ? c.animation.trim() : 'none';
  return {
    color: safeCssColor(c.color),
    gradient: safeCssColor(c.gradient),
    textColor: safeCssColor(c.textColor),
    textGradient: safeCssColor(c.textGradient),
    iconColor: safeCssColor(c.iconColor),
    iconGradient: safeCssColor(c.iconGradient),
    animation: (VALID_ANIMATIONS.has(animRaw) ? animRaw : 'none') as CosmeticAnimation,
  };
}

export function animationClass(animation: CosmeticAnimation): string {
  return animation && animation !== 'none' ? `cosmetic-anim cosmetic-anim--${animation}` : '';
}

export function computeBadgePresentation(item?: Pick<CosmeticItem, 'styleConfig' | 'assetId'> | null): {
  style: CSSProperties;
  className: string;
  textStyle: CSSProperties | undefined;
  iconStyle: CSSProperties | undefined;
  useMaskIcon: boolean;
} {
  const parsed = parseCosmeticStyle(item?.styleConfig);
  const bg = parsed.gradient || parsed.color;
  const style: CSSProperties = {};
  if (bg) {
    style.background = bg;
    style.borderColor = parsed.color || 'transparent';
    style.color = parsed.textColor || '#ffffff';
  } else if (parsed.textColor) {
    style.color = parsed.textColor;
  }
  if (parsed.color && (parsed.animation === 'glow' || parsed.animation === 'pulse')) {
    (style as Record<string, string>)['--cosmetic-glow'] = parsed.color;
  }
  let textStyle: CSSProperties | undefined;
  if (parsed.textGradient) {
    textStyle = {
      background: parsed.textGradient,
      WebkitBackgroundClip: 'text',
      backgroundClip: 'text',
      color: 'transparent',
      textShadow: 'none',
    };
  }
  const iconFill = parsed.iconGradient || parsed.iconColor;
  const useMaskIcon = Boolean(item?.assetId && iconFill);
  let iconStyle: CSSProperties | undefined;
  if (iconFill) {
    if (useMaskIcon && item?.assetId) {
      const mask = `url(/api/assets/${item.assetId}) center / contain no-repeat`;
      iconStyle = {
        background: iconFill,
        WebkitMask: mask,
        mask,
      };
    } else if (parsed.iconGradient) {
      iconStyle = {
        background: parsed.iconGradient,
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        color: 'transparent',
      };
    } else {
      iconStyle = { color: parsed.iconColor };
    }
  }
  const hasCustomVisual = Boolean(bg || parsed.textColor || parsed.textGradient || parsed.animation !== 'none');
  return {
    style,
    className: [
      hasCustomVisual ? 'profile-badge--custom-style' : '',
      bg ? 'profile-badge--custom-fill' : '',
      animationClass(parsed.animation),
    ].filter(Boolean).join(' '),
    textStyle,
    iconStyle,
    useMaskIcon,
  };
}

export function computeTitlePresentation(item?: Pick<CosmeticItem, 'styleConfig'> | null): {
  style: CSSProperties;
  textStyle: CSSProperties | undefined;
  className: string;
} {
  const parsed = parseCosmeticStyle(item?.styleConfig);
  const bg = parsed.gradient || parsed.color;
  const style: CSSProperties = {};
  let textStyle: CSSProperties | undefined;

  if (bg) {
    style.background = bg;
    style.WebkitBackgroundClip = 'border-box';
    style.backgroundClip = 'border-box';
    style.color = parsed.textColor || '#ffffff';
    style.textShadow = parsed.textGradient ? 'none' : '0 1px 2px rgba(0, 0, 0, 0.35)';
    if (parsed.textGradient) {
      textStyle = {
        background: parsed.textGradient,
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        color: 'transparent',
      };
    }
  } else if (parsed.textGradient) {
    style.background = parsed.textGradient;
    style.WebkitBackgroundClip = 'text';
    style.backgroundClip = 'text';
    style.color = 'transparent';
    style.textShadow = 'none';
  } else if (parsed.textColor) {
    style.background = 'none';
    style.WebkitBackgroundClip = 'border-box';
    style.backgroundClip = 'border-box';
    style.color = parsed.textColor;
  }

  if (parsed.color && (parsed.animation === 'glow' || parsed.animation === 'pulse')) {
    (style as Record<string, string>)['--cosmetic-glow'] = parsed.color;
  }
  return {
    style,
    textStyle,
    className: [
      bg ? 'profile-title--custom-pill' : '',
      !bg && parsed.textGradient ? 'profile-title--text-gradient' : '',
      animationClass(parsed.animation),
    ].filter(Boolean).join(' '),
  };
}

export function computeFramePresentation(item?: Pick<CosmeticItem, 'styleConfig'> | null): {
  style: CSSProperties;
  className: string;
} {
  const parsed = parseCosmeticStyle(item?.styleConfig);
  const bg = parsed.gradient || parsed.color;
  const style: CSSProperties = {};
  if (bg) {
    style.padding = '2.5px';
    style.background = bg;
    if (parsed.color) {
      style.boxShadow = `0 0 10px color-mix(in srgb, ${parsed.color} 42%, transparent)`;
      (style as Record<string, string>)['--cosmetic-glow'] = parsed.color;
    }
  }
  return {
    style,
    className: animationClass(parsed.animation),
  };
}

export function computeBannerPresentation(item?: Pick<CosmeticItem, 'styleConfig' | 'assetId'> | null): {
  style: CSSProperties;
  className: string;
} {
  const parsed = parseCosmeticStyle(item?.styleConfig);
  const style: CSSProperties = {};
  const bg = parsed.gradient || parsed.color;
  if (item?.assetId) {
    style.backgroundImage = bg ? `url(/api/assets/${item.assetId}), ${bg}` : `url(/api/assets/${item.assetId})`;
    style.backgroundSize = 'cover';
    style.backgroundPosition = 'center';
    if (parsed.color) style.backgroundColor = parsed.color;
  } else if (bg) {
    style.background = bg;
  }
  return {
    style,
    className: animationClass(parsed.animation),
  };
}

// Lightweight global client catalog cache with ETag revalidation (zero overhead)
let cachedItems: CosmeticItem[] = [];
let cachedEtag: string | null = null;
let lastFetchedAt = 0;
let inflight: Promise<CosmeticItem[]> | null = null;
const listeners = new Set<(items: CosmeticItem[]) => void>();
const CLIENT_TTL_MS = 30_000;

function notifyCatalog(items: CosmeticItem[]): void {
  for (const listener of listeners) {
    listener(items);
  }
}

export async function refreshCosmeticCatalog(force = false): Promise<CosmeticItem[]> {
  const now = Date.now();
  if (!force && cachedItems.length > 0 && now - lastFetchedAt < CLIENT_TTL_MS) {
    return cachedItems;
  }
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const headers: Record<string, string> = {};
      if (cachedEtag && !force) headers['If-None-Match'] = cachedEtag;
      const res = await fetch('/api/cosmetics/catalog', {
        credentials: 'same-origin',
        cache: force ? 'no-cache' : 'default',
        headers,
      });
      lastFetchedAt = Date.now();
      if (res.status === 304) {
        return cachedItems;
      }
      if (!res.ok) return cachedItems;
      const nextEtag = res.headers.get('etag');
      const data = (await res.json()) as { items?: CosmeticItem[] };
      if (Array.isArray(data.items)) {
        cachedItems = data.items;
        if (nextEtag) cachedEtag = nextEtag;
        notifyCatalog(cachedItems);
      }
      return cachedItems;
    } catch {
      return cachedItems;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function useCosmeticCatalog(profileCatalog?: readonly CosmeticItem[]): readonly CosmeticItem[] {
  const [globalItems, setGlobalItems] = useState<CosmeticItem[]>(cachedItems);

  useEffect(() => {
    listeners.add(setGlobalItems);
    void refreshCosmeticCatalog(false);
    const onFocus = () => {
      void refreshCosmeticCatalog(false);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      listeners.delete(setGlobalItems);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  if (globalItems.length > 0) return globalItems;
  return profileCatalog ?? [];
}

export function findCosmeticItem(
  catalog: readonly CosmeticItem[] | undefined,
  category: CosmeticItem['category'],
  slug: string | null | undefined,
): CosmeticItem | undefined {
  if (!slug || !catalog?.length) return undefined;
  return catalog.find((item) => item.category === category && item.slug === slug);
}

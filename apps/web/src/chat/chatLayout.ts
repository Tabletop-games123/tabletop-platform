export interface ChatLayoutState {
  /** Позиция левого верхнего угла открытого окна в px */
  winX: number;
  winY: number;
  width: number;
  height: number;
  /** Горизонтальная позиция левого края свёрнутого выступа в px */
  tabX: number;
  /** true, если пользователь вручную перетаскивал выступ в обход smart-nudge */
  tabManuallyParked: boolean;
  /** true, если окно пристыковано к дефолтному правому нижнему углу */
  docked: boolean;
}

export type ChatResizeHandle = 'n' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

export const CHAT_LAYOUT_STORAGE_KEY = 'kodik:chat-layout:v2';
export const DEFAULT_CHAT_WIDTH = 304;
export const DEFAULT_CHAT_MIN_WIDTH = 224;
export const CHAT_MAX_WIDTH = 640;
export const CHAT_MIN_HEIGHT = 260;
export const CHAT_DEFAULT_MAX_HEIGHT = 460;
export const DEFAULT_TAB_WIDTH = 168;
export const EDGE_MARGIN = 16;
export const SNAP_EDGE_THRESHOLD = 24;
export const DRAG_THRESHOLD = 5;
export const CENTER_PROTECT_HALF_WIDTH = 260;
export const CENTER_PROTECT_MIN_VW = 1024;

export function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Вычисляет целевую координату X нижнего выступа по положению открытого окна.
 * При близости окна к левому или правому краю (<= 24px) мягко прилипает к углу.
 */
export function computeTabX(
  winX: number,
  winWidth: number,
  tabWidth: number,
  vw: number,
): number {
  const minX = EDGE_MARGIN;
  const maxX = Math.max(EDGE_MARGIN, vw - tabWidth - EDGE_MARGIN);

  if (winX <= EDGE_MARGIN + SNAP_EDGE_THRESHOLD) {
    return minX;
  }
  if (winX + winWidth >= vw - EDGE_MARGIN - SNAP_EDGE_THRESHOLD) {
    return maxX;
  }

  const centered = winX + (winWidth - tabWidth) / 2;
  return Math.round(clamp(centered, minX, maxX));
}

/**
 * Smart Nudge: на широких экранах (>= 1024px) не даёт свёрнутому выступу
 * перекрывать нижний центр стола (поле ввода капитана / кнопки хода),
 * если пользователь сам не перетащил выступ вручную.
 * Исходный winX при этом НЕ перезаписывается.
 */
export function applyCenterAvoidance(
  tabX: number,
  tabWidth: number,
  vw: number,
  tabManuallyParked: boolean,
): number {
  const minX = EDGE_MARGIN;
  const maxX = Math.max(EDGE_MARGIN, vw - tabWidth - EDGE_MARGIN);
  const clamped = clamp(tabX, minX, maxX);

  if (tabManuallyParked || vw < CENTER_PROTECT_MIN_VW) {
    return Math.round(clamped);
  }

  const zoneLeft = vw / 2 - CENTER_PROTECT_HALF_WIDTH;
  const zoneRight = vw / 2 + CENTER_PROTECT_HALF_WIDTH;
  const tabRight = clamped + tabWidth;

  const overlaps = tabRight > zoneLeft && clamped < zoneRight;
  if (!overlaps) {
    return Math.round(clamped);
  }

  const tabCenter = clamped + tabWidth / 2;
  const targetLeft = clamp(zoneLeft - tabWidth - 8, minX, maxX);
  const targetRight = clamp(zoneRight + 8, minX, maxX);

  return Math.round(tabCenter < vw / 2 ? targetLeft : targetRight);
}

/** Проверяет, перекрывает ли открытое окно чата центральную область стола. */
export function isWindowOverlappingCenter(layout: ChatLayoutState, vw: number): boolean {
  if (vw < CENTER_PROTECT_MIN_VW) {
    return true;
  }
  const zoneLeft = vw / 2 - CENTER_PROTECT_HALF_WIDTH;
  const zoneRight = vw / 2 + CENTER_PROTECT_HALF_WIDTH;
  return layout.winX + layout.width > zoneLeft && layout.winX < zoneRight;
}

export function createDefaultChatLayout(
  vw: number,
  vh: number,
  minWidth = DEFAULT_CHAT_MIN_WIDTH,
  tabWidth = DEFAULT_TAB_WIDTH,
): ChatLayoutState {
  const maxWidth = Math.max(minWidth, Math.min(CHAT_MAX_WIDTH, vw - EDGE_MARGIN * 2));
  const maxHeight = Math.max(CHAT_MIN_HEIGHT, vh - 96);
  const width = Math.round(clamp(DEFAULT_CHAT_WIDTH, Math.min(minWidth, maxWidth), maxWidth));
  const height = Math.round(clamp(Math.min(CHAT_DEFAULT_MAX_HEIGHT, vh - 120), Math.min(CHAT_MIN_HEIGHT, maxHeight), maxHeight));
  const winX = Math.round(clamp(vw - width - EDGE_MARGIN, EDGE_MARGIN, Math.max(EDGE_MARGIN, vw - width - EDGE_MARGIN)));
  const winY = Math.round(clamp(vh - height - EDGE_MARGIN, EDGE_MARGIN, Math.max(EDGE_MARGIN, vh - height - EDGE_MARGIN)));
  const tabX = Math.round(clamp(vw - tabWidth - EDGE_MARGIN, EDGE_MARGIN, Math.max(EDGE_MARGIN, vw - tabWidth - EDGE_MARGIN)));

  return {
    winX,
    winY,
    width,
    height,
    tabX,
    tabManuallyParked: false,
    docked: true,
  };
}

export function clampWindowRect(
  layout: ChatLayoutState,
  vw: number,
  vh: number,
  minWidth = DEFAULT_CHAT_MIN_WIDTH,
  tabWidth = DEFAULT_TAB_WIDTH,
): ChatLayoutState {
  const maxWidth = Math.max(Math.min(minWidth, vw - EDGE_MARGIN * 2), Math.min(CHAT_MAX_WIDTH, vw - EDGE_MARGIN * 2));
  const maxHeight = Math.max(Math.min(CHAT_MIN_HEIGHT, vh - EDGE_MARGIN * 2), vh - 96);
  const width = Math.round(clamp(layout.width, Math.min(minWidth, maxWidth), maxWidth));
  const height = Math.round(clamp(layout.height, Math.min(CHAT_MIN_HEIGHT, maxHeight), maxHeight));

  if (layout.docked) {
    const winX = Math.round(clamp(vw - width - EDGE_MARGIN, EDGE_MARGIN, Math.max(EDGE_MARGIN, vw - width - EDGE_MARGIN)));
    const winY = Math.round(clamp(vh - height - EDGE_MARGIN, EDGE_MARGIN, Math.max(EDGE_MARGIN, vh - height - EDGE_MARGIN)));
    const tabX = Math.round(clamp(vw - tabWidth - EDGE_MARGIN, EDGE_MARGIN, Math.max(EDGE_MARGIN, vw - tabWidth - EDGE_MARGIN)));
    return {
      ...layout,
      width,
      height,
      winX,
      winY,
      tabX,
    };
  }

  const winX = Math.round(clamp(layout.winX, EDGE_MARGIN, Math.max(EDGE_MARGIN, vw - width - EDGE_MARGIN)));
  const winY = Math.round(clamp(layout.winY, EDGE_MARGIN, Math.max(EDGE_MARGIN, vh - height - EDGE_MARGIN)));
  const tabX = Math.round(clamp(layout.tabX, EDGE_MARGIN, Math.max(EDGE_MARGIN, vw - tabWidth - EDGE_MARGIN)));

  return {
    ...layout,
    width,
    height,
    winX,
    winY,
    tabX,
  };
}

export function resizeWindowFromHandle(
  layout: ChatLayoutState,
  handle: ChatResizeHandle,
  deltaX: number,
  deltaY: number,
  vw: number,
  vh: number,
  minWidth = DEFAULT_CHAT_MIN_WIDTH,
  tabWidth = DEFAULT_TAB_WIDTH,
): ChatLayoutState {
  const fromWest = handle === 'w' || handle === 'nw' || handle === 'sw';
  const fromEast = handle === 'ne' || handle === 'se';
  const fromNorth = handle === 'n' || handle === 'nw' || handle === 'ne';
  const fromSouth = handle === 'sw' || handle === 'se';

  const right = layout.winX + layout.width;
  const bottom = layout.winY + layout.height;
  const maxWidth = Math.min(CHAT_MAX_WIDTH, vw - EDGE_MARGIN * 2);
  const maxHeight = Math.max(CHAT_MIN_HEIGHT, vh - 96);

  const rawWidth = fromWest
    ? layout.width - deltaX
    : fromEast
      ? layout.width + deltaX
      : layout.width;
  const rawHeight = fromNorth
    ? layout.height - deltaY
    : fromSouth
      ? layout.height + deltaY
      : layout.height;

  const width = Math.round(clamp(rawWidth, Math.min(minWidth, maxWidth), maxWidth));
  const height = Math.round(clamp(rawHeight, Math.min(CHAT_MIN_HEIGHT, maxHeight), maxHeight));
  const winX = fromWest ? right - width : layout.winX;
  const winY = fromNorth ? bottom - height : layout.winY;

  const clamped = clampWindowRect(
    {
      ...layout,
      winX,
      winY,
      width,
      height,
      docked: false,
    },
    vw,
    vh,
    minWidth,
    tabWidth,
  );

  return {
    ...clamped,
    tabX: computeTabX(clamped.winX, clamped.width, tabWidth, vw),
  };
}

export function loadChatLayout(
  storageKey: string,
  vw: number,
  vh: number,
  minWidth = DEFAULT_CHAT_MIN_WIDTH,
  tabWidth = DEFAULT_TAB_WIDTH,
): ChatLayoutState {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return createDefaultChatLayout(vw, vh, minWidth, tabWidth);
    }
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const c = parsed as Partial<ChatLayoutState>;
      const validNumbers = [c.winX, c.winY, c.width, c.height, c.tabX].every(
        (v) => typeof v === 'number' && Number.isFinite(v),
      );
      if (validNumbers && (c.width ?? 0) > 0 && (c.height ?? 0) > 0) {
        return clampWindowRect(
          {
            winX: c.winX!,
            winY: c.winY!,
            width: c.width!,
            height: c.height!,
            tabX: c.tabX!,
            tabManuallyParked: Boolean(c.tabManuallyParked),
            docked: Boolean(c.docked),
          },
          vw,
          vh,
          minWidth,
          tabWidth,
        );
      }
    }
  } catch {
    return createDefaultChatLayout(vw, vh, minWidth, tabWidth);
  }
  return createDefaultChatLayout(vw, vh, minWidth, tabWidth);
}

export function saveChatLayout(storageKey: string, layout: ChatLayoutState): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(layout));
  } catch {
    // Игнорируем ошибку квоты или приватного режима.
  }
}

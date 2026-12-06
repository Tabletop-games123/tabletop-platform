/**
 * Overlay-scrollbar для страницы, модалок, iframe и Shadow DOM.
 *
 * Полоса рисуется поверх контента, не резервирует место, поддерживает
 * вертикальную и горизонтальную прокрутку, скруглённые контейнеры и drag.
 * Native scrollbar остаётся fallback для элементов, к которым overlay
 * не подключён.
 */

type ScrollAxis = 'vertical' | 'horizontal';
type ScrollRoot = Document | ShadowRoot | HTMLElement;
type AxisGeometry = { trackSize: number; thumbSize: number; scrollRange: number };
type RectLike = Pick<DOMRect, 'top' | 'left' | 'right' | 'bottom' | 'width' | 'height'>;

const OVERLAY_CSS = `
.overlay-scroll-host{scrollbar-width:none}
.overlay-scroll-host::-webkit-scrollbar{display:none;width:0;height:0}
.overlay-scrollbar{position:fixed;z-index:1;width:var(--scrollbar-hit-size,6px);height:0;pointer-events:none}
.overlay-scrollbar--horizontal{width:0;height:var(--scrollbar-hit-size,6px)}
.overlay-scrollbar__thumb{position:absolute;right:0;width:var(--scrollbar-hit-size,6px);background:transparent;cursor:default;pointer-events:auto;touch-action:none}
.overlay-scrollbar__thumb::after{content:'';position:absolute;top:0;right:0;bottom:0;width:var(--scrollbar-size,3px);border-radius:999px;background-color:var(--scrollbar-thumb,rgba(128,128,128,.55));transition:width 120ms ease,background-color 120ms ease}
.overlay-scrollbar__thumb:hover::after{width:var(--scrollbar-hover-size,6px);background-color:var(--scrollbar-thumb-hover,rgba(128,128,128,.8))}
.overlay-scrollbar__thumb:active::after{width:var(--scrollbar-hover-size,6px);background-color:var(--scrollbar-thumb-active,rgba(128,128,128,.95))}
.overlay-scrollbar--horizontal .overlay-scrollbar__thumb{top:auto;right:auto;bottom:0;left:0;width:0;height:var(--scrollbar-hit-size,6px)}
.overlay-scrollbar--horizontal .overlay-scrollbar__thumb::after{top:auto;left:0;right:0;bottom:0;width:auto;height:var(--scrollbar-size,3px)}
.overlay-scrollbar--horizontal .overlay-scrollbar__thumb:hover::after,.overlay-scrollbar--horizontal .overlay-scrollbar__thumb:active::after{height:var(--scrollbar-hover-size,6px)}
@media (prefers-reduced-motion:reduce){.overlay-scrollbar__thumb::after{transition:none}}
`;

interface AxisView {
  overlay: HTMLDivElement;
  thumb: HTMLDivElement;
  geometry?: AxisGeometry;
}

interface Entry {
  el: HTMLElement | null;
  vertical?: AxisView;
  horizontal?: AxisView;
  resizeObserver?: ResizeObserver;
}

interface State {
  root: ScrollRoot;
  doc: Document;
  win: Window;
  container: HTMLElement | ShadowRoot;
  entries: Map<HTMLElement, Entry>;
  page: Entry | null;
  frame: number;
  scanTimer: number | undefined;
  observer?: MutationObserver;
  scrollHandler: () => void;
  resizeHandler: () => void;
  cleanup: () => void;
}

const states = new WeakMap<ScrollRoot, State>();

function isDocumentNode(node: Node): node is Document {
  return node.nodeType === Node.DOCUMENT_NODE;
}

function isShadowRootNode(node: Node): node is ShadowRoot {
  return node.nodeType === Node.DOCUMENT_FRAGMENT_NODE && 'host' in node;
}

function scrollbarHitSize(): number {
  const value = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--scrollbar-hit-size'),
  );
  return Number.isFinite(value) && value > 0 ? value : 6;
}

function ensureStyles(state: State): void {
  const rootNode = isDocumentNode(state.root)
    ? state.doc.head
    : isShadowRootNode(state.root)
      ? state.root
      : state.root.getRootNode();

  const target = isDocumentNode(rootNode) ? rootNode.head : (rootNode as ParentNode);
  if (!target) return;
  if (target.querySelector('style[data-overlay-scrollbars]')) return;

  const style = state.doc.createElement('style');
  style.setAttribute('data-overlay-scrollbars', '');
  style.textContent = OVERLAY_CSS;
  target.append(style);
}

function isOverflowScroll(value: string): boolean {
  return value === 'auto' || value === 'scroll' || value === 'overlay';
}

function scrollAxes(state: State, el: HTMLElement): { y: boolean; x: boolean } {
  const style = state.win.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return { y: false, x: false };
  return {
    y:
      isOverflowScroll(style.overflowY) &&
      el.clientHeight > 0 &&
      el.scrollHeight > el.clientHeight + 1,
    x:
      isOverflowScroll(style.overflowX) &&
      el.clientWidth > 0 &&
      el.scrollWidth > el.clientWidth + 1,
  };
}

function radiusInset(state: State, el: HTMLElement | null, rect: RectLike): number {
  if (!el) return 0;
  const style = state.win.getComputedStyle(el);
  const raw = style.borderTopRightRadius || style.borderTopLeftRadius;
  let radius = Number.parseFloat(raw);
  if (!Number.isFinite(radius) || radius <= 0) return 0;
  if (raw.trim().endsWith('%')) radius = (Math.min(rect.width, rect.height) * radius) / 100;
  return Math.min(radius + 4, rect.height / 3);
}

function ensureEntry(state: State, el: HTMLElement): Entry {
  const existing = state.entries.get(el);
  if (existing) return existing;

  el.classList.add('overlay-scroll-host');
  const entry: Entry = { el };
  const ResizeObserverCtor = (state.win as Window & typeof globalThis).ResizeObserver;
  const observer = new ResizeObserverCtor(() => scheduleUpdate(state));
  observer.observe(el);
  entry.resizeObserver = observer;
  state.entries.set(el, entry);
  return entry;
}

function resolveOverlayLayer(
  state: State,
  el: HTMLElement | null,
): { zIndex: number; anchor: HTMLElement | null } {
  if (!el) return { zIndex: 1, anchor: null };

  let outermostZ: number | null = null;
  let anchor: HTMLElement | null = null;
  let cur: HTMLElement | null = el;

  while (cur && cur !== state.container && cur !== state.doc.documentElement) {
    const zRaw = state.win.getComputedStyle(cur).zIndex;
    if (zRaw && zRaw !== 'auto') {
      const parsed = Number.parseInt(zRaw, 10);
      if (Number.isFinite(parsed)) {
        outermostZ = parsed;
      }
    }
    if (cur.parentElement === state.container) {
      anchor = cur;
    }
    cur = cur.parentElement;
  }

  return {
    zIndex: outermostZ !== null ? Math.max(1, outermostZ) : 1,
    anchor,
  };
}

function ensureAxis(state: State, entry: Entry, axis: ScrollAxis): AxisView {
  const existing = entry[axis];
  if (existing) return existing;

  const { zIndex, anchor } = resolveOverlayLayer(state, entry.el);
  const overlay = state.doc.createElement('div');
  overlay.className = `overlay-scrollbar${axis === 'horizontal' ? ' overlay-scrollbar--horizontal' : ''}`;
  overlay.style.zIndex = String(zIndex);
  overlay.setAttribute('aria-hidden', 'true');
  const thumb = state.doc.createElement('div');
  thumb.className = 'overlay-scrollbar__thumb';
  overlay.append(thumb);
  if (anchor && anchor.parentNode === state.container) {
    anchor.after(overlay);
  } else {
    state.container.append(overlay);
  }
  thumb.addEventListener('pointerdown', (event) => beginDrag(state, entry, axis, event));

  const view: AxisView = { overlay, thumb };
  entry[axis] = view;
  return view;
}

function hideAxis(view?: AxisView): void {
  if (view) view.overlay.style.display = 'none';
}

function updateVertical(
  state: State,
  entry: Entry,
  view: AxisView,
  rect: RectLike,
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
): void {
  const hit = scrollbarHitSize();
  const inset = radiusInset(state, entry.el, rect);
  const trackSize = rect.height - inset * 2;
  if (trackSize < 8) {
    hideAxis(view);
    return;
  }

  const thumbSize = Math.min(
    trackSize,
    Math.max(28, (trackSize * clientHeight) / Math.max(1, scrollHeight)),
  );
  const scrollRange = Math.max(1, scrollHeight - clientHeight);
  const thumbRange = Math.max(1, trackSize - thumbSize);
  const progress = Math.min(1, Math.max(0, scrollTop / scrollRange));

  view.overlay.style.display = 'block';
  view.overlay.style.left = `${rect.right - hit - 2}px`;
  view.overlay.style.top = `${rect.top}px`;
  view.overlay.style.width = `${hit}px`;
  view.overlay.style.height = `${rect.height}px`;
  view.thumb.style.top = `${inset + progress * thumbRange}px`;
  view.thumb.style.height = `${thumbSize}px`;
  view.geometry = { trackSize, thumbSize, scrollRange };
}

function updateHorizontal(
  state: State,
  entry: Entry,
  view: AxisView,
  rect: RectLike,
  scrollLeft: number,
  scrollWidth: number,
  clientWidth: number,
): void {
  const hit = scrollbarHitSize();
  const inset = radiusInset(state, entry.el, rect);
  const trackSize = rect.width - inset * 2;
  if (trackSize < 8) {
    hideAxis(view);
    return;
  }

  const thumbSize = Math.min(
    trackSize,
    Math.max(28, (trackSize * clientWidth) / Math.max(1, scrollWidth)),
  );
  const scrollRange = Math.max(1, scrollWidth - clientWidth);
  const thumbRange = Math.max(1, trackSize - thumbSize);
  const progress = Math.min(1, Math.max(0, scrollLeft / scrollRange));

  view.overlay.style.display = 'block';
  view.overlay.style.left = `${rect.left}px`;
  view.overlay.style.top = `${rect.bottom - hit - 2}px`;
  view.overlay.style.width = `${rect.width}px`;
  view.overlay.style.height = `${hit}px`;
  view.thumb.style.left = `${inset + progress * thumbRange}px`;
  view.thumb.style.width = `${thumbSize}px`;
  view.geometry = { trackSize, thumbSize, scrollRange };
}

function updateEntry(state: State, entry: Entry): void {
  const page = entry.el === null;
  const el = entry.el;
  const doc = state.doc.scrollingElement ?? state.doc.documentElement;

  let rect: RectLike;
  let scrollTop: number;
  let scrollLeft: number;
  let scrollHeight: number;
  let scrollWidth: number;
  let clientHeight: number;
  let clientWidth: number;

  if (page) {
    rect = {
      top: 0,
      left: 0,
      right: state.win.innerWidth,
      bottom: state.win.innerHeight,
      width: state.win.innerWidth,
      height: state.win.innerHeight,
    };
    scrollTop = state.win.scrollY;
    scrollLeft = state.win.scrollX;
    scrollHeight = doc.scrollHeight;
    scrollWidth = doc.scrollWidth;
    clientHeight = state.win.innerHeight;
    clientWidth = state.win.innerWidth;
  } else {
    if (!el || !el.isConnected || el.closest('[data-overlay-scrollbars="hide"]')) {
      hideAxis(entry.vertical);
      hideAxis(entry.horizontal);
      return;
    }
    rect = el.getBoundingClientRect();
    scrollTop = el.scrollTop;
    scrollLeft = el.scrollLeft;
    scrollHeight = el.scrollHeight;
    scrollWidth = el.scrollWidth;
    clientHeight = el.clientHeight;
    clientWidth = el.clientWidth;
  }

  if (
    rect.bottom <= 0 ||
    rect.top >= state.win.innerHeight ||
    rect.right <= 0 ||
    rect.left >= state.win.innerWidth
  ) {
    hideAxis(entry.vertical);
    hideAxis(entry.horizontal);
    return;
  }

  const scrollableY = scrollHeight > clientHeight + 1;
  const scrollableX = scrollWidth > clientWidth + 1;
  const layerZ = scrollableY || scrollableX ? resolveOverlayLayer(state, el).zIndex : 1;

  if (scrollableY) {
    const view = ensureAxis(state, entry, 'vertical');
    view.overlay.style.zIndex = String(layerZ);
    updateVertical(state, entry, view, rect, scrollTop, scrollHeight, clientHeight);
  } else {
    hideAxis(entry.vertical);
  }

  if (scrollableX) {
    const view = ensureAxis(state, entry, 'horizontal');
    view.overlay.style.zIndex = String(layerZ);
    updateHorizontal(state, entry, view, rect, scrollLeft, scrollWidth, clientWidth);
  } else {
    hideAxis(entry.horizontal);
  }
}

function updateAll(state: State): void {
  state.frame = 0;
  if (state.page) updateEntry(state, state.page);
  for (const entry of state.entries.values()) updateEntry(state, entry);
}

function scheduleUpdate(state: State): void {
  if (state.frame) return;
  state.frame = state.win.requestAnimationFrame(() => updateAll(state));
}

function removeEntry(state: State, el: HTMLElement): void {
  const entry = state.entries.get(el);
  if (!entry) return;
  entry.resizeObserver?.disconnect();
  entry.vertical?.overlay.remove();
  entry.horizontal?.overlay.remove();
  state.entries.delete(el);
}

function scan(state: State): void {
  state.scanTimer = undefined;

  if (state.page) updateEntry(state, state.page);

  const nodes = state.container.querySelectorAll<HTMLElement>('*');
  for (const el of nodes) {
    if (el.closest('.overlay-scrollbar')) continue;
    const axes = scrollAxes(state, el);
    if (axes.x || axes.y) {
      const entry = ensureEntry(state, el);
      updateEntry(state, entry);
    }
  }

  for (const [el, entry] of state.entries) {
    if (!el.isConnected) removeEntry(state, el);
    else updateEntry(state, entry);
  }

  scheduleUpdate(state);
}

function scheduleScan(state: State): void {
  if (state.scanTimer) return;
  state.scanTimer = state.win.setTimeout(() => scan(state), 80);
}

function beginDrag(state: State, entry: Entry, axis: ScrollAxis, event: PointerEvent): void {
  const view = axis === 'vertical' ? entry.vertical : entry.horizontal;
  if (event.button !== 0 || !event.isPrimary || !view?.geometry) return;

  const el = entry.el;
  const page = !el;
  const startScroll =
    axis === 'vertical'
      ? (el ? el.scrollTop : state.win.scrollY)
      : (el ? el.scrollLeft : state.win.scrollX);
  const startPos = axis === 'vertical' ? event.clientY : event.clientX;
  const { trackSize, thumbSize, scrollRange } = view.geometry;
  const thumbRange = Math.max(1, trackSize - thumbSize);
  const thumb = event.currentTarget as HTMLElement;

  event.preventDefault();
  thumb.setPointerCapture(event.pointerId);

  const move = (moveEvent: PointerEvent) => {
    if (!moveEvent.isPrimary) return;
    const delta = (axis === 'vertical' ? moveEvent.clientY : moveEvent.clientX) - startPos;
    const next = startScroll + (delta / thumbRange) * scrollRange;
    if (el) {
      if (axis === 'vertical') el.scrollTop = next;
      else el.scrollLeft = next;
    } else if (axis === 'vertical') {
      state.win.scrollTo(state.win.scrollX, next);
    } else {
      state.win.scrollTo(next, state.win.scrollY);
    }
  };

  const finish = () => {
    thumb.removeEventListener('pointermove', move);
    thumb.removeEventListener('pointerup', finish);
    thumb.removeEventListener('pointercancel', finish);
    if (thumb.hasPointerCapture(event.pointerId)) {
      thumb.releasePointerCapture(event.pointerId);
    }
  };

  thumb.addEventListener('pointermove', move);
  thumb.addEventListener('pointerup', finish, { once: true });
  thumb.addEventListener('pointercancel', finish, { once: true });
}

const SYNC_EVENT = 'tt:overlay-scrollbars-sync';

/** Синхронизирует позиции всех overlay-скроллбаров (например, после драга/анимации окна). */
export function syncOverlayScrollbars(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SYNC_EVENT));
  }
}

export function initOverlayScrollbars(root: ScrollRoot = document): () => void {
  const existing = states.get(root);
  if (existing) return existing.cleanup;

  const doc = isDocumentNode(root) ? root : root.ownerDocument;
  const win = doc?.defaultView;
  const container = isDocumentNode(root) ? doc?.body : root;
  if (!doc || !win || !container) return () => {};

  const state: State = {
    root,
    doc,
    win,
    container,
    entries: new Map(),
    page: null,
    frame: 0,
    scanTimer: undefined,
    scrollHandler: () => scheduleUpdate(state),
    resizeHandler: () => scheduleScan(state),
    cleanup: () => {},
  };

  ensureStyles(state);

  if (isDocumentNode(root)) {
    doc.documentElement.classList.add('overlay-scroll-host');
    state.page = { el: null };
  }

  scan(state);

  doc.addEventListener('scroll', state.scrollHandler, true);
  win.addEventListener('resize', state.resizeHandler);
  win.addEventListener(SYNC_EVENT, state.scrollHandler);
  state.observer = new MutationObserver((records) => {
    let needScan = false;
    let needUpdate = false;

    for (const record of records) {
      if (record.type === 'attributes') {
        const target = record.target as Element;
        if (target.closest?.('.overlay-scrollbar')) continue;
        if (record.attributeName === 'class') needScan = true;
        else needUpdate = true;
        continue;
      }

      // Собственные overlay-элементы не должны запускать пересканирование.
      const changed = [...record.addedNodes, ...record.removedNodes];
      for (const node of changed) {
        if (node.nodeType === 1) {
          const element = node as Element;
          if (element.matches('.overlay-scrollbar') || element.closest('.overlay-scrollbar')) continue;
        }
        needScan = true;
        break;
      }
    }

    if (needScan) scheduleScan(state);
    else if (needUpdate) scheduleUpdate(state);
  });
  state.observer.observe(container, {
    childList: true,
    subtree: true,
  });

  state.cleanup = () => {
    state.observer?.disconnect();
    doc.removeEventListener('scroll', state.scrollHandler, true);
    win.removeEventListener('resize', state.resizeHandler);
    win.removeEventListener(SYNC_EVENT, state.scrollHandler);
    if (state.frame) win.cancelAnimationFrame(state.frame);
    if (state.scanTimer) win.clearTimeout(state.scanTimer);
    for (const el of [...state.entries.keys()]) {
      el.classList.remove('overlay-scroll-host');
      removeEntry(state, el);
    }
    state.page?.vertical?.overlay.remove();
    state.page?.horizontal?.overlay.remove();
    if (isDocumentNode(root)) root.documentElement.classList.remove('overlay-scroll-host');
    states.delete(root);
  };

  states.set(root, state);
  return state.cleanup;
}

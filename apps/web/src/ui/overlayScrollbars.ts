/**
 * Единый overlay-scrollbar: рисуется поверх контента, не резервирует место
 * и одинаково работает в Chromium/Firefox. Native scrollbar скрывается только
 * у элементов, к которым успешно подключён overlay; остальные остаются с
 * обычной прокруткой как fallback.
 */

interface ScrollGeometry {
  trackHeight: number;
  thumbHeight: number;
  scrollRange: number;
}

interface Entry {
  el: HTMLElement | null;
  overlay: HTMLDivElement;
  thumb: HTMLDivElement;
  resizeObserver?: ResizeObserver;
  geometry?: ScrollGeometry;
}

const entries = new Map<HTMLElement, Entry>();
let pageEntry: Entry | null = null;
let started = false;
let updateFrame = 0;
let scanTimer: number | undefined;
let observer: MutationObserver | null = null;

function scrollbarHitSize(): number {
  const value = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--scrollbar-hit-size'),
  );
  return Number.isFinite(value) && value > 0 ? value : 12;
}

function isScrollableY(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const overflow = style.overflowY;
  if (overflow !== 'auto' && overflow !== 'scroll' && overflow !== 'overlay') return false;
  return el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1;
}

function radiusInset(el: HTMLElement | null, rect: DOMRect): number {
  if (!el) return 0;
  const style = getComputedStyle(el);
  const raw = style.borderTopRightRadius || style.borderTopLeftRadius;
  let radius = Number.parseFloat(raw);
  if (!Number.isFinite(radius) || radius <= 0) return 0;
  if (raw.trim().endsWith('%')) {
    radius = (Math.min(rect.width, rect.height) * radius) / 100;
  }
  return Math.min(radius + 4, rect.height / 3);
}

function createEntry(el: HTMLElement | null): Entry {
  const overlay = document.createElement('div');
  overlay.className = 'overlay-scrollbar';
  overlay.setAttribute('aria-hidden', 'true');
  const thumb = document.createElement('div');
  thumb.className = 'overlay-scrollbar__thumb';
  overlay.append(thumb);
  document.body.append(overlay);

  const entry: Entry = { el, overlay, thumb };
  thumb.addEventListener('pointerdown', (event) => beginDrag(entry, event));

  if (el) {
    el.classList.add('overlay-scroll-host');
    entry.resizeObserver = new ResizeObserver(() => scheduleUpdate());
    entry.resizeObserver.observe(el);
  } else {
    document.documentElement.classList.add('overlay-scroll-host');
  }

  return entry;
}

function updateEntry(entry: Entry): void {
  const page = entry.el === null;
  const el = entry.el;
  const doc = document.scrollingElement ?? document.documentElement;

  let rect: DOMRect;
  let scrollTop: number;
  let scrollHeight: number;
  let clientHeight: number;

  if (page) {
    rect = new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    scrollTop = window.scrollY;
    scrollHeight = doc.scrollHeight;
    clientHeight = window.innerHeight;
  } else {
    if (!el || !el.isConnected) {
      hideEntry(entry);
      return;
    }
    rect = el.getBoundingClientRect();
    scrollTop = el.scrollTop;
    scrollHeight = el.scrollHeight;
    clientHeight = el.clientHeight;
  }

  const scrollable = scrollHeight > clientHeight + 1 && rect.height > 16 && rect.width > 0;
  if (
    !scrollable ||
    rect.bottom <= 0 ||
    rect.top >= window.innerHeight ||
    rect.right <= 0 ||
    rect.left >= window.innerWidth
  ) {
    hideEntry(entry);
    return;
  }

  const size = scrollbarHitSize();
  const insetX = 2;
  const insetY = radiusInset(el, rect);
  const trackHeight = Math.max(1, rect.height - insetY * 2);
  const thumbHeight = Math.min(
    trackHeight,
    Math.max(28, (trackHeight * clientHeight) / Math.max(1, scrollHeight)),
  );
  const scrollRange = Math.max(1, scrollHeight - clientHeight);
  const thumbRange = Math.max(1, trackHeight - thumbHeight);
  const progress = Math.min(1, Math.max(0, scrollTop / scrollRange));

  entry.overlay.style.display = 'block';
  entry.overlay.style.left = `${rect.right - size - insetX}px`;
  entry.overlay.style.top = `${rect.top}px`;
  entry.overlay.style.width = `${size}px`;
  entry.overlay.style.height = `${rect.height}px`;

  entry.thumb.style.top = `${insetY + progress * thumbRange}px`;
  entry.thumb.style.height = `${thumbHeight}px`;
  entry.geometry = { trackHeight, thumbHeight, scrollRange };
}

function hideEntry(entry: Entry): void {
  entry.overlay.style.display = 'none';
}

function updateAll(): void {
  updateFrame = 0;
  if (pageEntry) updateEntry(pageEntry);
  for (const entry of entries.values()) updateEntry(entry);
}

function scheduleUpdate(): void {
  if (updateFrame) return;
  updateFrame = window.requestAnimationFrame(updateAll);
}

function removeEntry(el: HTMLElement): void {
  const entry = entries.get(el);
  if (!entry) return;
  entry.resizeObserver?.disconnect();
  entry.overlay.remove();
  entries.delete(el);
}

function ensureEntry(el: HTMLElement): void {
  if (entries.has(el)) return;
  entries.set(el, createEntry(el));
}

function scan(): void {
  scanTimer = undefined;

  if (!pageEntry) pageEntry = createEntry(null);
  updateEntry(pageEntry);

  const nodes = document.body.querySelectorAll<HTMLElement>('*');
  for (const el of nodes) {
    if (el.closest('.overlay-scrollbar')) continue;
    if (isScrollableY(el)) ensureEntry(el);
  }

  for (const [el, entry] of entries) {
    if (!el.isConnected) removeEntry(el);
    else updateEntry(entry);
  }

  scheduleUpdate();
}

function scheduleScan(): void {
  if (scanTimer) return;
  scanTimer = window.setTimeout(scan, 80);
}

function beginDrag(entry: Entry, event: PointerEvent): void {
  if (event.button !== 0 || !event.isPrimary || !entry.geometry) return;
  const el = entry.el;
  const startScroll = el ? el.scrollTop : window.scrollY;
  const startY = event.clientY;
  const geometry = entry.geometry;
  const thumbRange = Math.max(1, geometry.trackHeight - geometry.thumbHeight);
  const thumb = event.currentTarget as HTMLElement;

  event.preventDefault();
  thumb.setPointerCapture(event.pointerId);

  const move = (moveEvent: PointerEvent) => {
    if (!moveEvent.isPrimary) return;
    const delta = moveEvent.clientY - startY;
    const next = startScroll + (delta / thumbRange) * geometry.scrollRange;
    if (el) el.scrollTop = next;
    else window.scrollTo(0, next);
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

export function initOverlayScrollbars(): void {
  if (started || !document.body) return;
  started = true;

  pageEntry = createEntry(null);
  scan();

  document.addEventListener('scroll', scheduleUpdate, true);
  window.addEventListener('resize', scheduleScan);
  observer = new MutationObserver(scheduleScan);
  observer.observe(document.body, { childList: true, subtree: true });
}

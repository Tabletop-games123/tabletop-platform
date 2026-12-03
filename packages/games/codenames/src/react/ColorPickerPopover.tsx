import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { CnTooltip } from './TooltipContext';

interface ColorPickerPopoverProps {
  anchorEl: HTMLElement;
  color: string;
  playerName: string;
  onPreview: (hex: string) => void;
  onCommit: (hex: string) => void;
  onClose: () => void;
}

const PRESET_COLORS = [
  '#8db99b',
  '#cf8880',
  '#83abc6',
  '#b4a0ff',
  '#f6c177',
  '#e089b4',
  '#7fd1c7',
  '#d2cfc7',
] as const;

const SCREEN_PADDING = 10;

interface HsvColor {
  h: number;
  s: number;
  v: number;
}

export function normalizeHexColor(value: string): string | null {
  const cleaned = value.trim().replace(/^#/u, '').toLowerCase();
  if (/^[0-9a-f]{3}$/u.test(cleaned)) {
    return `#${cleaned[0]}${cleaned[0]}${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}`;
  }
  if (/^[0-9a-f]{6}$/u.test(cleaned)) {
    return `#${cleaned}`;
  }
  return null;
}

export function isLightHexColor(hex: string): boolean {
  const normalized = normalizeHexColor(hex);
  if (!normalized) {
    return false;
  }
  const r = Number.parseInt(normalized.slice(1, 3), 16);
  const g = Number.parseInt(normalized.slice(3, 5), 16);
  const b = Number.parseInt(normalized.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62;
}

function hexToHsv(hex: string): HsvColor {
  const norm = normalizeHexColor(hex) ?? '#8db99b';
  const r = Number.parseInt(norm.slice(1, 3), 16) / 255;
  const g = Number.parseInt(norm.slice(3, 5), 16) / 255;
  const b = Number.parseInt(norm.slice(5, 7), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === r) {
      h = ((g - b) / d) % 6;
    } else if (max === g) {
      h = (b - r) / d + 2;
    } else {
      h = (r - g) / d + 4;
    }
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : d / max;
  const v = max;
  return { h, s, v };
}

function hsvToHex({ h, s, v }: HsvColor): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;

  let r = 0;
  let g = 0;
  let b = 0;

  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }

  const toByte = (val: number) => Math.round((val + m) * 255).toString(16).padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

export function ColorPickerPopover({
  anchorEl,
  color,
  playerName,
  onPreview,
  onCommit,
  onClose,
}: ColorPickerPopoverProps) {
  const committedHex = (normalizeHexColor(color) ?? '#8db99b').toLowerCase();
  const [hsv, setHsv] = useState<HsvColor>(() => hexToHsv(committedHex));
  const [hexInput, setHexInput] = useState(committedHex.toUpperCase());
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const svRef = useRef<HTMLDivElement>(null);
  const hueRef = useRef<HTMLDivElement>(null);
  const draggingSv = useRef(false);
  const draggingHue = useRef(false);

  // Коммит цвета извне (например, после синка с сервером) обновляет черновик.
  useEffect(() => {
    setHsv(hexToHsv(committedHex));
    setHexInput(committedHex.toUpperCase());
  }, [committedHex]);

  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!el) return;

    const anchorRect = anchorEl.getBoundingClientRect();
    const popWidth = el.offsetWidth;
    const popHeight = el.offsetHeight;

    let left = anchorRect.right + 10;
    if (left + popWidth + SCREEN_PADDING > window.innerWidth) {
      left = anchorRect.left - popWidth - 10;
    }
    left = Math.max(SCREEN_PADDING, Math.min(left, window.innerWidth - popWidth - SCREEN_PADDING));

    let top = anchorRect.top - 10;
    if (top + popHeight + SCREEN_PADDING > window.innerHeight) {
      top = window.innerHeight - popHeight - SCREEN_PADDING;
    }
    top = Math.max(SCREEN_PADDING, top);

    setPosition({ left, top });
  }, [anchorEl]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        popoverRef.current
        && !popoverRef.current.contains(target)
        && !anchorEl.contains(target)
      ) {
        onClose();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [anchorEl, onClose]);

  const draftHex = hsvToHex(hsv);
  const isApplied = draftHex.toLowerCase() === committedHex;

  const applyDraft = (nextHsv: HsvColor) => {
    const nextHex = hsvToHex(nextHsv);
    setHsv(nextHsv);
    setHexInput(nextHex.toUpperCase());
    onPreview(nextHex);
  };

  const commit = () => {
    onCommit(draftHex);
    onPreview(draftHex);
  };

  const updateSvFromPointer = (clientX: number, clientY: number) => {
    const box = svRef.current?.getBoundingClientRect();
    if (!box || box.width === 0 || box.height === 0) return;
    const s = clamp01((clientX - box.left) / box.width);
    const v = clamp01(1 - (clientY - box.top) / box.height);
    applyDraft({ h: hsv.h, s, v });
  };

  const updateHueFromPointer = (clientX: number) => {
    const box = hueRef.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    const ratio = clamp01((clientX - box.left) / box.width);
    const h = Math.round(ratio * 359);
    applyDraft({ h, s: hsv.s, v: hsv.v });
  };

  const handleSvPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    draggingSv.current = true;
    updateSvFromPointer(event.clientX, event.clientY);
  };

  const handleSvPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingSv.current) {
      updateSvFromPointer(event.clientX, event.clientY);
    }
  };

  const handleSvPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingSv.current) {
      draggingSv.current = false;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  };

  const handleHuePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    draggingHue.current = true;
    updateHueFromPointer(event.clientX);
  };

  const handleHuePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingHue.current) {
      updateHueFromPointer(event.clientX);
    }
  };

  const handleHuePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingHue.current) {
      draggingHue.current = false;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  };

  const handleHexChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    setHexInput(raw.toUpperCase());
    const normalized = normalizeHexColor(raw);
    if (normalized) {
      setHsv(hexToHsv(normalized));
      onPreview(normalized);
    }
  };

  const handleHexKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
      onClose();
    }
  };

  const activeHex = draftHex;
  const portalTarget = anchorEl.closest('.cn-arena') ?? document.body;

  return createPortal(
    <div
      ref={popoverRef}
      className="cn-color-popover"
      role="dialog"
      aria-label={`Цвет метки игрока ${playerName}`}
      style={{
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        visibility: position ? 'visible' : 'hidden',
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <header className="cn-color-popover__header">
        <span>Цвет игрока · {playerName}</span>
        <button type="button" onClick={onClose} aria-label="Закрыть палитру">×</button>
      </header>

      <div
        ref={svRef}
        className="cn-color-popover__sv"
        style={{ backgroundColor: `hsl(${hsv.h}, 100%, 50%)` }}
        onPointerDown={handleSvPointerDown}
        onPointerMove={handleSvPointerMove}
        onPointerUp={handleSvPointerUp}
        onPointerCancel={handleSvPointerUp}
      >
        <div
          className="cn-color-popover__thumb"
          style={{
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
            backgroundColor: activeHex,
          }}
        />
      </div>

      <div
        ref={hueRef}
        className="cn-color-popover__hue"
        onPointerDown={handleHuePointerDown}
        onPointerMove={handleHuePointerMove}
        onPointerUp={handleHuePointerUp}
        onPointerCancel={handleHuePointerUp}
      >
        <div
          className="cn-color-popover__hue-thumb"
          style={{ left: `${(hsv.h / 359) * 100}%` }}
        />
      </div>

      <div className="cn-color-popover__presets">
        {PRESET_COLORS.map((preset) => (
          <button
            key={preset}
            type="button"
            className={`cn-color-popover__preset${activeHex === preset ? ' is-selected' : ''}`}
            style={{ backgroundColor: preset }}
            aria-label={`Выбрать цвет ${preset}`}
            onClick={() => {
              setHsv(hexToHsv(preset));
              setHexInput(preset.toUpperCase());
              onCommit(preset);
              onPreview(preset);
            }}
          />
        ))}
      </div>

      <div className="cn-color-popover__hex">
        <span className="cn-color-popover__preview" style={{ backgroundColor: activeHex }} />
        <input
          value={hexInput}
          onChange={handleHexChange}
          onKeyDown={handleHexKeyDown}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          aria-label="HEX-код цвета (Enter — применить)"
          placeholder="#8DB99B"
        />
        <CnTooltip content="Применить цвет (Enter)">
          <button
            type="button"
            className="cn-color-popover__apply"
            aria-label="Применить цвет"
            onClick={() => {
              commit();
              onClose();
            }}
          >
            ✓
          </button>
        </CnTooltip>
      </div>
    </div>,
    portalTarget,
  );
}

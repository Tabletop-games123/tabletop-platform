export type PopoverPlacement =
  | 'bottom-start'
  | 'bottom-end'
  | 'bottom'
  | 'top-start'
  | 'top-end'
  | 'top'
  | 'right'
  | 'right-start'
  | 'right-end'
  | 'left'
  | 'left-start'
  | 'left-end';

export interface PopoverPoint {
  x: number;
  y: number;
}

export interface PopoverViewport {
  width: number;
  height: number;
}

export interface PopoverFloatingSize {
  width: number;
  height: number;
}

export interface PopoverPositionOptions {
  anchor: DOMRect | PopoverPoint;
  placement: PopoverPlacement;
  offset?: number;
  viewportPadding?: number;
  viewport: PopoverViewport;
  floating: PopoverFloatingSize;
}

export interface PopoverPositionResult {
  left: number;
  top: number;
  resolvedPlacement: PopoverPlacement;
  transformOrigin: string;
  maxHeight: number;
}

type Side = 'top' | 'bottom' | 'left' | 'right';
type Align = 'start' | 'end' | 'center';

interface PlacementParts {
  side: Side;
  align: Align;
}

interface AnchorRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

const OPPOSITE: Record<Side, Side> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
};

function parsePlacement(placement: PopoverPlacement): PlacementParts {
  const [side, align] = placement.split('-') as [Side, Align | undefined];
  return { side, align: align ?? 'center' };
}

function toRect(anchor: DOMRect | PopoverPoint): AnchorRect {
  if ('width' in anchor) {
    return {
      top: anchor.top,
      left: anchor.left,
      right: anchor.right,
      bottom: anchor.bottom,
      width: anchor.width,
      height: anchor.height,
    };
  }
  return {
    top: anchor.y,
    left: anchor.x,
    right: anchor.x,
    bottom: anchor.y,
    width: 0,
    height: 0,
  };
}

function idealPosition(
  anchor: AnchorRect,
  floating: PopoverFloatingSize,
  placement: PlacementParts,
  offset: number,
): { left: number; top: number } {
  const { side, align } = placement;
  let left = 0;
  let top = 0;

  if (side === 'bottom' || side === 'top') {
    left =
      align === 'start'
        ? anchor.left
        : align === 'end'
          ? anchor.right - floating.width
          : anchor.left + (anchor.width - floating.width) / 2;
    top = side === 'bottom' ? anchor.bottom + offset : anchor.top - offset - floating.height;
  } else {
    top =
      align === 'start'
        ? anchor.top
        : align === 'end'
          ? anchor.bottom - floating.height
          : anchor.top + (anchor.height - floating.height) / 2;
    left = side === 'right' ? anchor.right + offset : anchor.left - offset - floating.width;
  }

  return { left, top };
}

function overflowsMain(
  position: { left: number; top: number },
  floating: PopoverFloatingSize,
  side: Side,
  viewport: PopoverViewport,
  padding: number,
): boolean {
  if (side === 'bottom') return position.top + floating.height > viewport.height - padding;
  if (side === 'top') return position.top < padding;
  if (side === 'right') return position.left + floating.width > viewport.width - padding;
  return position.left < padding;
}

function spaceOnSide(
  anchor: AnchorRect,
  side: Side,
  viewport: PopoverViewport,
  padding: number,
): number {
  if (side === 'bottom') return viewport.height - anchor.bottom - padding;
  if (side === 'top') return anchor.top - padding;
  if (side === 'right') return viewport.width - anchor.right - padding;
  return anchor.left - padding;
}

function transformOriginFor(parts: PlacementParts): string {
  const { side, align } = parts;
  const horizontal = align === 'start' ? 'left' : align === 'end' ? 'right' : 'center';
  const vertical = align === 'start' ? 'top' : align === 'end' ? 'bottom' : 'center';

  if (side === 'bottom') return `top ${horizontal}`;
  if (side === 'top') return `bottom ${horizontal}`;
  if (side === 'right') return `left ${vertical}`;
  return `right ${vertical}`;
}

function placementName(parts: PlacementParts): PopoverPlacement {
  return parts.align === 'center'
    ? (parts.side as PopoverPlacement)
    : (`${parts.side}-${parts.align}` as PopoverPlacement);
}

/**
 * Чистая математика позиционирования. Не читает DOM сама: всё, что нужно,
 * приходит в options, поэтому функция предсказуемо тестируется.
 */
export function positionPopover({
  anchor,
  placement,
  offset = 6,
  viewportPadding = 10,
  viewport,
  floating,
}: PopoverPositionOptions): PopoverPositionResult {
  const anchorRect = toRect(anchor);
  const parsed = parsePlacement(placement);

  let parts = parsed;
  let position = idealPosition(anchorRect, floating, parts, offset);

  const flippedSide = OPPOSITE[parts.side];
  const flippedParts: PlacementParts = { ...parts, side: flippedSide };
  const flippedPosition = idealPosition(anchorRect, floating, flippedParts, offset);
  const currentSpace = spaceOnSide(anchorRect, parts.side, viewport, viewportPadding);
  const oppositeSpace = spaceOnSide(anchorRect, flippedSide, viewport, viewportPadding);

  if (
    overflowsMain(position, floating, parts.side, viewport, viewportPadding) &&
    oppositeSpace > currentSpace
  ) {
    parts = flippedParts;
    position = flippedPosition;
  }

  const maxLeft = Math.max(
    viewportPadding,
    viewport.width - floating.width - viewportPadding,
  );
  const maxTop = Math.max(
    viewportPadding,
    viewport.height - floating.height - viewportPadding,
  );
  const left = Math.min(Math.max(position.left, viewportPadding), maxLeft);
  const top = Math.min(Math.max(position.top, viewportPadding), maxTop);
  const maxHeight = Math.max(0, viewport.height - top - viewportPadding);

  return {
    left,
    top,
    resolvedPlacement: placementName(parts),
    transformOrigin: transformOriginFor(parts),
    maxHeight,
  };
}

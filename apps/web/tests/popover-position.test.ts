import { describe, expect, it } from 'vitest';
import { positionPopover } from '../src/ui/popoverPosition';
import type { PopoverPlacement } from '../src/ui/popoverPosition';

const viewport = { width: 1000, height: 800 };
const floating = { width: 200, height: 100 };

function at(x: number, y: number, width = 80, height = 32) {
  return {
    x,
    y,
    top: y,
    left: x,
    right: x + width,
    bottom: y + height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

function place(placement: PopoverPlacement, anchor: DOMRect | { x: number; y: number }) {
  return positionPopover({ anchor, placement, viewport, floating });
}

describe('positionPopover', () => {
  it('places bottom-start, bottom-end and bottom-center', () => {
    expect(place('bottom-start', at(100, 100))).toMatchObject({
      left: 100,
      top: 138,
      resolvedPlacement: 'bottom-start',
      transformOrigin: 'top left',
    });
    expect(place('bottom-end', at(300, 100))).toMatchObject({
      left: 180,
      top: 138,
      resolvedPlacement: 'bottom-end',
      transformOrigin: 'top right',
    });
    expect(place('bottom', at(100, 100))).toMatchObject({
      left: 40,
      top: 138,
      resolvedPlacement: 'bottom',
      transformOrigin: 'top center',
    });
  });

  it('places top, left and right variants', () => {
    const anchor = at(300, 300);
    expect(place('top-start', anchor)).toMatchObject({
      left: 300,
      top: 194,
      resolvedPlacement: 'top-start',
      transformOrigin: 'bottom left',
    });
    expect(place('right-start', anchor)).toMatchObject({
      left: 386,
      top: 300,
      resolvedPlacement: 'right-start',
      transformOrigin: 'left top',
    });
    expect(place('left-end', anchor)).toMatchObject({
      left: 94,
      top: 232,
      resolvedPlacement: 'left-end',
      transformOrigin: 'right bottom',
    });
  });

  it('covers the remaining side/align variants and transform origins', () => {
    const anchor = at(300, 300);
    expect(place('top-end', anchor)).toMatchObject({ left: 180, top: 194, transformOrigin: 'bottom right' });
    expect(place('top', anchor)).toMatchObject({ left: 240, top: 194, transformOrigin: 'bottom center' });
    expect(place('right-end', anchor)).toMatchObject({ left: 386, top: 232, transformOrigin: 'left bottom' });
    expect(place('left-start', anchor)).toMatchObject({ left: 94, top: 300, transformOrigin: 'right top' });
  });

  it('flips bottom to top near the bottom edge', () => {
    const anchor = at(400, 730, 80, 30);
    const result = place('bottom-start', anchor);
    expect(result.resolvedPlacement).toBe('top-start');
    expect(result.top).toBe(624);
    expect(result.transformOrigin).toBe('bottom left');
  });

  it('flips right to left near the right edge', () => {
    const anchor = at(850, 300);
    const result = place('right-start', anchor);
    expect(result.resolvedPlacement).toBe('left-start');
    expect(result.left).toBe(644);
    expect(result.transformOrigin).toBe('right top');
  });

  it('clamps horizontal shift and oversized floating boxes', () => {
    const shifted = place('bottom-start', at(-50, 100));
    expect(shifted.left).toBe(10);
    expect(shifted.top).toBe(138);

    const oversized = positionPopover({
      anchor: at(0, 0),
      placement: 'bottom-start',
      viewport,
      floating: { width: 1200, height: 900 },
    });
    expect(oversized.left).toBe(10);
    expect(oversized.top).toBe(10);
    expect(oversized.maxHeight).toBe(780);
  });

  it('supports a virtual context-menu point', () => {
    const result = place('bottom-start', { x: 120, y: 160 });
    expect(result.left).toBe(120);
    expect(result.top).toBe(166);
    expect(result.resolvedPlacement).toBe('bottom-start');
  });
});

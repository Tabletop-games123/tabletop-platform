// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  applyCenterAvoidance,
  clampWindowRect,
  computeTabX,
  createDefaultChatLayout,
  EDGE_MARGIN,
  resizeWindowFromHandle,
} from '../src/chat/chatLayout';
import { ChatBottomTab } from '../src/chat/ChatBottomTab';

afterEach(cleanup);

describe('chatLayout geometry', () => {
  it('computes default bottom-right layout for 1280x720, 1920x1080 and 800x600', () => {
    for (const [vw, vh] of [
      [1280, 720],
      [1920, 1080],
      [800, 600],
    ] as const) {
      const layout = createDefaultChatLayout(vw, vh);
      expect(layout.docked).toBe(true);
      expect(layout.tabManuallyParked).toBe(false);
      expect(layout.width).toBe(304);
      expect(layout.winX).toBe(vw - layout.width - EDGE_MARGIN);
      expect(layout.winY).toBe(vh - layout.height - EDGE_MARGIN);
      expect(layout.winX).toBeGreaterThanOrEqual(EDGE_MARGIN);
      expect(layout.winY).toBeGreaterThanOrEqual(EDGE_MARGIN);
    }
  });

  it('clamps undocked window and tab when viewport shrinks', () => {
    const wide = {
      winX: 1500,
      winY: 600,
      width: 480,
      height: 460,
      tabX: 1650,
      tabManuallyParked: false,
      docked: false,
    };
    const clamped = clampWindowRect(wide, 900, 620);
    expect(clamped.winX + clamped.width).toBeLessThanOrEqual(900 - EDGE_MARGIN);
    expect(clamped.winY + clamped.height).toBeLessThanOrEqual(620 - EDGE_MARGIN);
    expect(clamped.tabX).toBeLessThanOrEqual(900 - 168 - EDGE_MARGIN);
  });

  it('computes tabX from window center and snaps near left/right edges', () => {
    // Near left edge (<= 16 + 24)
    expect(computeTabX(20, 304, 168, 1440)).toBe(EDGE_MARGIN);
    // Near right edge
    expect(computeTabX(1440 - 304 - 20, 304, 168, 1440)).toBe(1440 - 168 - EDGE_MARGIN);
    // Centered in middle
    expect(computeTabX(500, 304, 168, 1440)).toBe(Math.round(500 + (304 - 168) / 2));
  });

  it('applies Smart Nudge out of center zone without overwriting winX, and respects tabManuallyParked', () => {
    const vw = 1440;
    const tabWidth = 168;
    const centerTabX = Math.round(vw / 2 - tabWidth / 2);

    const nudged = applyCenterAvoidance(centerTabX, tabWidth, vw, false);
    const zoneLeft = vw / 2 - 260;
    const zoneRight = vw / 2 + 260;
    expect(nudged + tabWidth <= zoneLeft || nudged >= zoneRight).toBe(true);

    // Manual park in center is respected
    const manual = applyCenterAvoidance(centerTabX, tabWidth, vw, true);
    expect(manual).toBe(centerTabX);
  });

  it('resizes from north, west and northwest handles keeping opposite edges anchored', () => {
    const base = createDefaultChatLayout(1280, 720);
    const right = base.winX + base.width;
    const bottom = base.winY + base.height;

    const grownW = resizeWindowFromHandle(base, 'w', -40, 0, 1280, 720);
    expect(grownW.width).toBe(base.width + 40);
    expect(grownW.winX + grownW.width).toBe(right);
    expect(grownW.docked).toBe(false);

    const grownN = resizeWindowFromHandle(base, 'n', 0, -50, 1280, 720);
    expect(grownN.height).toBe(base.height + 50);
    expect(grownN.winY + grownN.height).toBe(bottom);

    const grownNW = resizeWindowFromHandle(base, 'nw', -30, -30, 1280, 720);
    expect(grownNW.winX + grownNW.width).toBe(right);
    expect(grownNW.winY + grownNW.height).toBe(bottom);
  });
});

describe('ChatBottomTab', () => {
  it('distinguishes click (<5px) from drag (>=5px) and isolates mute button', () => {
    const onOpen = vi.fn();
    const onMoveTab = vi.fn();
    const onToggleSound = vi.fn();

    render(
      <ChatBottomTab
        tabX={800}
        unreadCount={5}
        soundMuted={false}
        onOpen={onOpen}
        onMoveTab={onMoveTab}
        onToggleSound={onToggleSound}
      />,
    );

    const trigger = screen.getByRole('button', { name: /Открыть чат/i });
    expect(screen.getByText('5')).toBeTruthy();

    // Small movement (<5px) -> opens chat, does not drag
    fireEvent.pointerDown(trigger, { pointerId: 1, button: 0, clientX: 820, clientY: 700 });
    fireEvent.pointerMove(trigger, { pointerId: 1, clientX: 822, clientY: 701 });
    fireEvent.pointerUp(trigger, { pointerId: 1, clientX: 822, clientY: 701 });
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onMoveTab).not.toHaveBeenCalled();

    // Large movement (>=5px) -> drags tab, does not open chat
    fireEvent.pointerDown(trigger, { pointerId: 2, button: 0, clientX: 820, clientY: 700 });
    fireEvent.pointerMove(trigger, { pointerId: 2, clientX: 700, clientY: 700 });
    fireEvent.pointerUp(trigger, { pointerId: 2, clientX: 700, clientY: 700 });
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onMoveTab).toHaveBeenCalledTimes(1);

    // Mute button does not open chat
    const muteBtn = screen.getByRole('button', { name: /Выключить звук чата/i });
    fireEvent.click(muteBtn);
    expect(onToggleSound).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('hides badge at 0 and renders 99+ when unreadCount > 99', () => {
    const { rerender } = render(
      <ChatBottomTab
        tabX={800}
        unreadCount={0}
        onOpen={() => undefined}
        onMoveTab={() => undefined}
      />,
    );
    expect(screen.queryByText('0')).toBeNull();

    rerender(
      <ChatBottomTab
        tabX={800}
        unreadCount={120}
        onOpen={() => undefined}
        onMoveTab={() => undefined}
      />,
    );
    expect(screen.getByText('99+')).toBeTruthy();
  });
});

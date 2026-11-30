import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { UI_KIT_CONTRACT } from '../src/styles/ui-kit-contract';

const css = readFileSync(new URL('../src/styles/ui-kit-tokens.css', import.meta.url), 'utf8');

function block(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`));
  if (!match) throw new Error(`No CSS block for ${selector}`);
  return match[1];
}

describe('UI kit contract', () => {
  it('defines every required component token in the base layer', () => {
    const root = block(':root');
    for (const token of UI_KIT_CONTRACT) {
      expect(root, token).toContain(`${token}:`);
    }
  });

  it('felt supplies its own morphology without touching component selectors', () => {
    const felt = block(":root[data-theme='felt']");
    expect(felt).toContain('--ui-surface-stitch-style: dashed');
    expect(felt).toContain('--ui-tile-radius: 10px');
    expect(felt).toContain('--ui-input-radius: 14px');
    expect(felt).toContain('--ui-button-radius: 9px');
    expect(felt).toContain('--ui-metric-bg:');
  });
});

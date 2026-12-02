import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { UI_KIT_CONTRACT } from '../src/styles/ui-kit-contract';

const css = readFileSync(new URL('../src/styles/ui-kit-tokens.css', import.meta.url), 'utf8');
const codenamesCssFiles = [
  '../../../packages/games/codenames/src/react/styles.css',
  '../../../packages/games/codenames/src/react/felt.css',
  '../../../packages/games/codenames/src/react/paper.css',
];

const CONTROL_TOKENS = [
  '--ui-input-bg',
  '--ui-input-border',
  '--ui-input-border-hover',
  '--ui-input-focus-border',
  '--ui-input-focus-ring',
  '--ui-input-invalid-border',
  '--ui-input-text',
  '--ui-input-placeholder',
  '--ui-btn-primary-bg',
  '--ui-btn-primary-bg-hover',
  '--ui-btn-primary-text',
  '--ui-btn-primary-border',
  '--ui-btn-primary-shadow',
  '--ui-btn-warn-bg',
  '--ui-btn-warn-bg-hover',
  '--ui-btn-warn-text',
  '--ui-btn-warn-border',
  '--ui-btn-danger-bg',
  '--ui-btn-danger-bg-hover',
  '--ui-btn-danger-text',
  '--ui-btn-danger-border',
  '--ui-btn-ghost-text',
  '--ui-btn-ghost-hover-bg',
  '--ui-btn-ghost-hover-text',
] as const;

const POPOVER_TOKENS = [
  '--ui-popover-bg',
  '--ui-popover-border',
  '--ui-popover-shadow',
  '--ui-popover-highlight',
  '--ui-popover-radius',
  '--ui-popover-padding',
  '--ui-popover-backdrop',
  '--ui-menu-item-radius',
  '--ui-menu-item-hover',
  '--ui-menu-item-active',
  '--ui-menu-separator',
  '--ui-menu-danger-text',
  '--ui-menu-danger-hover',
  '--ui-menu-warn-text',
  '--ui-menu-warn-hover',
] as const;

const BOARD_LAYOUT_CLASSES = new Set([
  '.cn-arena',
  '.cn-center',
  '.cn-table-status',
  '.cn-board-viewport',
  '.cn-board-frame',
  '.cn-board',
  '.cn-card',
  '.cn-control-zone',
]);

const FORBIDDEN_THEME_GEOMETRY_PROPS = new Set([
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'flex',
  'flex-basis',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'gap',
  'row-gap',
  'column-gap',
  'grid-template-columns',
  'grid-template-rows',
]);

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

  it('defines popover/menu tokens in every theme', () => {
    for (const selector of [':root', ":root[data-theme='paper']", ":root[data-theme='felt']", ":root[data-theme='neon']"]) {
      const theme = block(selector);
      for (const token of POPOVER_TOKENS) {
        expect(theme, `${selector}: ${token}`).toContain(`${token}:`);
      }
    }
  });

  it('defines input/button tokens in every theme', () => {
    for (const selector of [':root', ":root[data-theme='paper']", ":root[data-theme='felt']", ":root[data-theme='neon']"]) {
      const theme = block(selector);
      for (const token of CONTROL_TOKENS) {
        expect(theme, `${selector}: ${token}`).toContain(`${token}:`);
      }
    }
  });

  it('felt supplies its own morphology without touching component selectors', () => {
    const felt = block(":root[data-theme='felt']");
    expect(felt).toContain('--ui-surface-stitch-style: dashed');
    expect(felt).toContain('--ui-tile-radius: 10px');
    expect(felt).toContain('--ui-action-input-radius: 14px');
    expect(felt).toContain('--ui-button-radius: 9px');
    expect(felt).toContain('--ui-metric-bg:');
  });

  it('keeps the 5x5 word grid size and placement invariant across all themes', () => {
    const stylesCss = readFileSync(new URL(codenamesCssFiles[0], import.meta.url), 'utf8');
    expect(stylesCss).toContain('grid-template-columns: repeat(5, 196px);');
    expect(stylesCss).toContain('grid-template-rows: repeat(5, 118px);');
    expect(stylesCss).toContain('width: 1040px;');
    expect(stylesCss).toContain('height: 650px;');
    expect(stylesCss).toContain('flex: 0 0 32px;');
    expect(stylesCss).toContain('flex: 0 0 42px;');

    for (const rel of codenamesCssFiles) {
      const content = readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const match of content.matchAll(/([^{}@]+)\{([^{}]+)\}/g)) {
        const selectorList = match[1].trim();
        const body = match[2];
        if (!selectorList.includes('data-theme=')) continue;

        const targetsBoardLayout = selectorList.split(',').some((sel) => {
          const trimmed = sel.trim();
          if (!trimmed.includes('data-theme=')) return false;
          const leaf = trimmed.split(/[\s>+~]+/).pop() ?? '';
          if (leaf.includes('::before') || leaf.includes('::after')) return false;
          const classes = leaf.match(/\.[a-zA-Z0-9_-]+/g) ?? [];
          return classes.some((cls) => BOARD_LAYOUT_CLASSES.has(cls));
        });

        if (!targetsBoardLayout) continue;

        for (const decl of body.split(';')) {
          const prop = decl.split(':')[0]?.trim().toLowerCase();
          if (!prop) continue;
          expect(
            FORBIDDEN_THEME_GEOMETRY_PROPS.has(prop),
            `${rel}: тема меняет геометрию поля (${prop}) в "${selectorList}"`,
          ).toBe(false);
        }
      }
    }
  });
});

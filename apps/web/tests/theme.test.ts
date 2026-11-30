import { describe, expect, it } from 'vitest';

import { DEFAULT_UI_THEME, isUiThemeId, UI_THEME_OPTIONS } from '../src/styles/theme';

describe('настройки тем оформления', () => {
  it('использует «Графит» как тему по умолчанию', () => {
    expect(DEFAULT_UI_THEME).toBe('obsidian');
    expect(UI_THEME_OPTIONS.map((item) => item.id)).toEqual(['obsidian', 'light', 'warm', 'classic']);
  });

  it('валидирует идентификатор темы из localStorage', () => {
    expect(isUiThemeId('warm')).toBe(true);
    expect(isUiThemeId('obsidian')).toBe(true);
    expect(isUiThemeId('light')).toBe(true);
    expect(isUiThemeId('classic')).toBe(true);
    expect(isUiThemeId('neon')).toBe(false);
    expect(isUiThemeId(null)).toBe(false);
  });
});

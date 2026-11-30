import { describe, expect, it } from 'vitest';

import {
  DEFAULT_UI_THEME,
  isUiThemeId,
  normalizeUiTheme,
  UI_THEME_OPTIONS,
} from '../src/styles/theme';

describe('настройки тем оформления', () => {
  it('использует «Графит» как тему по умолчанию', () => {
    expect(DEFAULT_UI_THEME).toBe('graphite');
    expect(UI_THEME_OPTIONS.map((item) => item.id)).toEqual(['graphite', 'paper', 'felt', 'neon']);
  });

  it('валидирует идентификатор темы из localStorage', () => {
    expect(isUiThemeId('graphite')).toBe(true);
    expect(isUiThemeId('paper')).toBe(true);
    expect(isUiThemeId('felt')).toBe(true);
    expect(isUiThemeId('neon')).toBe(true);
    expect(isUiThemeId('classic')).toBe(false);
    expect(isUiThemeId(null)).toBe(false);
  });

  it('мигрирует старые идентификаторы тем', () => {
    expect(normalizeUiTheme('obsidian')).toBe('graphite');
    expect(normalizeUiTheme('light')).toBe('paper');
    expect(normalizeUiTheme('warm')).toBe('felt');
    expect(normalizeUiTheme('classic')).toBe('neon');
    expect(normalizeUiTheme('unknown')).toBe('graphite');
  });
});

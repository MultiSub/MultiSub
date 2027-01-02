import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SUBTITLE_SETTINGS,
  isSubtitleFontFamily,
  renderedPrimaryTextScale,
  sanitizeSubtitleSettings,
  subtitleFontFamilyCss,
} from '../src/settings';

describe('sanitizeSubtitleSettings', () => {
  it('fills missing values with defaults', () => {
    expect(sanitizeSubtitleSettings(undefined)).toEqual(DEFAULT_SUBTITLE_SETTINGS);
  });

  it('clamps numeric values and ignores the removed startup mode', () => {
    const settings = sanitizeSubtitleSettings({
      secondaryTextScale: 99,
      secondaryTextStroke: -2,
      secondaryTextOpacity: 0.1,
      secondaryBottomVh: 99,
      secondaryLanguageMode: 'off',
    });

    expect(settings).toMatchObject({
      secondaryTextScale: 2.5,
      secondaryTextStroke: 0,
      secondaryTextOpacity: 0.35,
      secondaryBottomVh: 50,
      subtitleFontFamily: 'sans-serif',
    });
    expect(settings).not.toHaveProperty('secondaryLanguageMode');
  });

  it('keeps the main and second text sizes independent', () => {
    expect(sanitizeSubtitleSettings({ primaryTextScale: 0.1, secondaryTextScale: 1.8 })).toMatchObject({
      primaryTextScale: 0.5,
      secondaryTextScale: 1.8,
    });
    expect(sanitizeSubtitleSettings({ primaryTextScale: 2 })).toMatchObject({
      primaryTextScale: 2,
      secondaryTextScale: 1,
    });
  });

  it('carries the old shared text size over to the main subtitle', () => {
    expect(sanitizeSubtitleSettings({ secondaryTextScale: 1.4 }).primaryTextScale).toBe(1.4);
  });

  it('renders the main subtitle slightly larger at equal sizes', () => {
    expect(renderedPrimaryTextScale(DEFAULT_SUBTITLE_SETTINGS)).toBeCloseTo(1.16);
  });

  it('accepts supported display modes', () => {
    expect(
      sanitizeSubtitleSettings({
        primarySubtitleMode: 'plugin',
        secondarySubtitlePlacement: 'top',
        subtitleFontFamily: 'serif',
      }),
    ).toMatchObject({
      primarySubtitleMode: 'plugin',
      secondarySubtitlePlacement: 'top',
      subtitleFontFamily: 'serif',
    });
  });

  it('falls back to sans-serif for an unsupported font family', () => {
    expect(sanitizeSubtitleSettings({ subtitleFontFamily: 'fantasy' }).subtitleFontFamily).toBe('sans-serif');
    expect(sanitizeSubtitleSettings({ subtitleFontFamily: 'serif; color: red' }).subtitleFontFamily).toBe('sans-serif');
    expect(isSubtitleFontFamily('sans-serif')).toBe(true);
    expect(isSubtitleFontFamily('serif')).toBe(true);
    expect(isSubtitleFontFamily('fantasy')).toBe(false);
  });

  it('maps font choices to local fallback stacks', () => {
    expect(subtitleFontFamilyCss('sans-serif')).toBe('Arial, Helvetica, sans-serif');
    expect(subtitleFontFamilyCss('serif')).toBe('Georgia, "Times New Roman", serif');
  });

  it('sanitizes text color', () => {
    expect(sanitizeSubtitleSettings({ secondaryTextColor: '#FFE66D' }).secondaryTextColor).toBe('#ffe66d');
    expect(sanitizeSubtitleSettings({ secondaryTextColor: 'red' }).secondaryTextColor).toBe('#ffffff');
  });
});

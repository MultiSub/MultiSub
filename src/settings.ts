export const SETTINGS_STORAGE_KEY = 'hboDualSubSettings';

export type PrimarySubtitleMode = 'native' | 'plugin';
export type SecondarySubtitlePlacement = 'top' | 'bottom';
export type SubtitleFontFamily = 'sans-serif' | 'serif';

export const MIN_TEXT_SCALE = 0.5;
export const MAX_TEXT_SCALE = 2.5;
// At equal settings the main subtitle stays slightly larger than the second one.
const PRIMARY_TEXT_SCALE_MULTIPLIER = 1.16;

export interface SubtitleSettings {
  primarySubtitleMode: PrimarySubtitleMode;
  secondarySubtitlePlacement: SecondarySubtitlePlacement;
  primaryTextScale: number;
  secondaryTextScale: number;
  secondaryTextStroke: number;
  secondaryTextOpacity: number;
  secondaryTextColor: string;
  subtitleFontFamily: SubtitleFontFamily;
  secondaryBottomVh: number;
}

export const DEFAULT_SUBTITLE_SETTINGS: SubtitleSettings = {
  primarySubtitleMode: 'native',
  secondarySubtitlePlacement: 'bottom',
  primaryTextScale: 1,
  secondaryTextScale: 1,
  secondaryTextStroke: 2,
  secondaryTextOpacity: 1,
  secondaryTextColor: '#ffffff',
  subtitleFontFamily: 'sans-serif',
  secondaryBottomVh: 13,
};

export function sanitizeSubtitleSettings(value: unknown): SubtitleSettings {
  const input = isRecord(value) ? value : {};
  const secondaryTextScale = clampNumber(
    input.secondaryTextScale,
    MIN_TEXT_SCALE,
    MAX_TEXT_SCALE,
    DEFAULT_SUBTITLE_SETTINGS.secondaryTextScale,
  );
  return {
    primarySubtitleMode:
      input.primarySubtitleMode === 'plugin' || input.primarySubtitleMode === 'native'
        ? input.primarySubtitleMode
        : DEFAULT_SUBTITLE_SETTINGS.primarySubtitleMode,
    secondarySubtitlePlacement:
      input.secondarySubtitlePlacement === 'top' || input.secondarySubtitlePlacement === 'bottom'
        ? input.secondarySubtitlePlacement
        : DEFAULT_SUBTITLE_SETTINGS.secondarySubtitlePlacement,
    // Settings saved before the sizes were split used one value for both subtitles.
    primaryTextScale: clampNumber(input.primaryTextScale, MIN_TEXT_SCALE, MAX_TEXT_SCALE, secondaryTextScale),
    secondaryTextScale,
    secondaryTextStroke: clampNumber(input.secondaryTextStroke, 0, 4, DEFAULT_SUBTITLE_SETTINGS.secondaryTextStroke),
    secondaryTextOpacity: clampNumber(input.secondaryTextOpacity, 0.35, 1, DEFAULT_SUBTITLE_SETTINGS.secondaryTextOpacity),
    secondaryTextColor: sanitizeColor(input.secondaryTextColor, DEFAULT_SUBTITLE_SETTINGS.secondaryTextColor),
    subtitleFontFamily: isSubtitleFontFamily(input.subtitleFontFamily)
      ? input.subtitleFontFamily
      : DEFAULT_SUBTITLE_SETTINGS.subtitleFontFamily,
    secondaryBottomVh: clampNumber(input.secondaryBottomVh, 0, 50, DEFAULT_SUBTITLE_SETTINGS.secondaryBottomVh),
  };
}

export function renderedPrimaryTextScale(settings: SubtitleSettings): number {
  return settings.primaryTextScale * PRIMARY_TEXT_SCALE_MULTIPLIER;
}

export function isSubtitleFontFamily(value: unknown): value is SubtitleFontFamily {
  return value === 'sans-serif' || value === 'serif';
}

export function subtitleFontFamilyCss(fontFamily: SubtitleFontFamily): string {
  return fontFamily === 'serif'
    ? 'Georgia, "Times New Roman", serif'
    : 'Arial, Helvetica, sans-serif';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const numberValue = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  if (!Number.isFinite(numberValue)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, numberValue));
}

function sanitizeColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
}

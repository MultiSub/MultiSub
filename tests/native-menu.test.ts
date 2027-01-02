import { describe, expect, it } from 'vitest';
import { describeNativeSubtitleOptions } from '../src/native-menu';

function describeOptions(radios: Array<[label: string, checkId?: string]>) {
  return describeNativeSubtitleOptions(
    radios.map(([label, checkId]) => ({
      label,
      checked: false,
      checkTestId: checkId === undefined ? undefined : `player-ux-text-track-check-${checkId}`,
    })),
  );
}

describe('describeNativeSubtitleOptions', () => {
  it('reads language codes from ids seen on a live www.hbomax.com title', () => {
    const described = describeOptions([
      ['Off'],
      ['Chinese (Traditional, Hong Kong)', 'zh-Hant-HK-subtitles'],
      ['Croatian', 'hr-subtitles'],
    ]);

    expect(described.map(({ language, closedCaptions, isOff }) => [language, closedCaptions, isOff])).toEqual([
      [undefined, false, true],
      ['zh-Hant-HK', false, false],
      ['hr', false, false],
    ]);
  });

  it('accepts other region and script codes and any closed caption marker', () => {
    const described = describeOptions([
      ['Off', 'off'],
      ['Spanish (Latin America)', 'es-419-subtitles'],
      ['Serbian (Latin)', 'sr-Latn-subtitles'],
      ['Englisch', 'en-US-closed-captions'],
      ['English CC'],
    ]);

    expect(described.map(({ language, closedCaptions }) => [language, closedCaptions])).toEqual([
      [undefined, false],
      ['es-419', false],
      ['sr-Latn', false],
      ['en-US', true],
      [undefined, true],
    ]);
  });

  it('treats the first choice as Off when the interface is not English', () => {
    expect(describeOptions([['Aus'], ['Englisch', 'en-US-subtitles']]).map((option) => option.isOff)).toEqual([
      true,
      false,
    ]);
    expect(describeOptions([['Englisch', 'en-US-subtitles'], ['Deutsch']]).map((option) => option.isOff)).toEqual([
      false,
      false,
    ]);
  });
});

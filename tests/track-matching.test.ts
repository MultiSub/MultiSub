import { describe, expect, it } from 'vitest';
import type { SubtitleTrack } from '../src/messages';
import { trackForNativeSubtitleLabel, tracksWithNativeLabels } from '../src/track-matching';

function track(id: string, label: string, language = 'en-US'): SubtitleTrack {
  return {
    id,
    label,
    language,
    segments: [{ url: `https://cdn.example/${id}.vtt` }],
  };
}

describe('subtitle track display and native matching', () => {
  it('matches an explicit CC track instead of a plain track in the same language', () => {
    const plain = track('plain', 'English');
    const closedCaptions = track('cc', 'en-US CC');

    expect(trackForNativeSubtitleLabel([plain, closedCaptions], 'English CC')?.id).toBe('cc');
    expect(trackForNativeSubtitleLabel([closedCaptions, plain], 'English')?.id).toBe('plain');
  });

  it('keeps HBO rendering when multiple same-kind tracks are ambiguous', () => {
    const firstClosedCaptions = track('cc-1', 'English CC');
    const secondClosedCaptions = track('cc-2', 'English SDH');

    expect(
      trackForNativeSubtitleLabel([firstClosedCaptions, secondClosedCaptions], 'English CC'),
    ).toBeUndefined();
  });

  it('does not expose or ambiguously select a UUID-named track', () => {
    const placeholder = track('placeholder', 'f31dc6e1-79a8-4caa-b11b-8d7ef5678251');
    const english = track('english', 'American English');
    const displayed = tracksWithNativeLabels([placeholder, english], ['English CC']);

    expect(displayed.map((item) => item.displayLabel)).toEqual(['English', 'English 2']);
    expect(trackForNativeSubtitleLabel([placeholder, english], 'English CC')).toBeUndefined();
  });

  it('matches every label HBO offers when the manifest also lists forced and regional tracks', () => {
    // Labels and language codes from a live www.hbomax.com title.
    const tracks = [
      ['Simplified Chinese', 'zh-Hans'],
      ['Traditional Chinese', 'zh-Hant'],
      ['American English', 'en-us'],
      ['en-US CC', 'en-us'],
      ['Thai', 'th'],
      ['th Forced', 'th'],
      ['French (France)', 'fr-fr'],
      ['fr-FR Forced', 'fr-fr'],
      ['German (Germany)', 'de-de'],
      ['de-DE Forced', 'de-de'],
      ['Japanese (Japanese)', 'ja-jpan'],
      ['Catalan (Spain)', 'ca-es'],
      ['Norwegian Bokmål', 'nb'],
      ['nb Forced', 'nb'],
      ['Mongolian (Cyrillic)', 'khk-cyrl'],
      ['European Portuguese', 'pt-pt'],
      ['pt-PT Forced', 'pt-pt'],
      ['Brazilian Portuguese', 'pt-br'],
      ['pt-BR CC', 'pt-br'],
      ['pt-BR Forced', 'pt-br'],
      ['European Spanish', 'es-es'],
      ['es-ES Forced', 'es-es'],
      ['Latin American Spanish', 'es-419'],
      ['es-419 CC', 'es-419'],
      ['es-419 Forced', 'es-419'],
      ['Ukrainian', 'uk'],
      ['uk Forced', 'uk'],
    ].map(([label, language]) => track(label, label, language));
    const expected = {
      English: 'American English',
      'English CC': 'en-US CC',
      Catalan: 'Catalan (Spain)',
      'Chinese (Simplified)': 'Simplified Chinese',
      'Chinese (Traditional)': 'Traditional Chinese',
      French: 'French (France)',
      German: 'German (Germany)',
      Japanese: 'Japanese (Japanese)',
      'Mongolian (Khalkha, Cyrillic)': 'Mongolian (Cyrillic)',
      'Norwegian (Bokmål)': 'Norwegian Bokmål',
      Portuguese: 'European Portuguese',
      'Portuguese (Brazil)': 'Brazilian Portuguese',
      'Portuguese (Brazil) CC': 'pt-BR CC',
      'Spanish (Latin America)': 'Latin American Spanish',
      'Spanish (Latin America) CC': 'es-419 CC',
      'Spanish (Spain)': 'European Spanish',
      Thai: 'Thai',
      Ukrainian: 'Ukrainian',
    };
    const nativeLabels = Object.keys(expected);

    expect(
      Object.fromEntries(
        nativeLabels.map((label) => [label, trackForNativeSubtitleLabel(tracks, label, nativeLabels)?.id]),
      ),
    ).toEqual(expected);
  });

  it('does not match a different region of the same language', () => {
    const latinAmerican = track('es-419', 'Latin American Spanish', 'es-419');

    expect(trackForNativeSubtitleLabel([latinAmerican], 'Spanish (Spain)')).toBeUndefined();
  });

  it('matches by language code when the browser localizes track labels', () => {
    const french = track('fr', '法语（法国）', 'fr-fr');

    expect(trackForNativeSubtitleLabel([french], 'French')?.id).toBe('fr');
  });

  it('uses the only same-language track when the manifest omits a CC marker', () => {
    const english = track('english', 'American English');

    expect(trackForNativeSubtitleLabel([english], 'English CC')?.id).toBe('english');
  });
});

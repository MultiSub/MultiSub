import { describe, expect, it } from 'vitest';
import type { SubtitleTrack } from '../src/messages';
import { describeNativeSubtitleOptions } from '../src/native-menu';
import { trackForNativeSubtitleOption, tracksWithNativeLabels } from '../src/track-matching';

function track(id: string, label: string, language = 'en-US'): SubtitleTrack {
  return {
    id,
    label,
    language,
    segments: [{ url: `https://cdn.example/${id}.vtt` }],
  };
}

function options(labels: string[]) {
  return describeNativeSubtitleOptions(['Off', ...labels].map((label) => ({ label, checked: false }))).slice(1);
}

function trackForNativeSubtitleLabel(tracks: SubtitleTrack[], label: string, labels: string[] = [label]) {
  const nativeOptions = options(labels);
  return trackForNativeSubtitleOption(tracks, nativeOptions[labels.indexOf(label)], nativeOptions);
}

// Labels and language codes from a live www.hbomax.com title.
const liveTracks = [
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
    const displayed = tracksWithNativeLabels([placeholder, english], options(['English CC']));

    expect(displayed.map((item) => item.displayLabel)).toEqual(['English', 'English 2']);
    expect(trackForNativeSubtitleLabel([placeholder, english], 'English CC')).toBeUndefined();
  });

  it('matches every label HBO offers when the manifest also lists forced and regional tracks', () => {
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
        nativeLabels.map((label) => [label, trackForNativeSubtitleLabel(liveTracks, label, nativeLabels)?.id]),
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

  it('names closed caption and forced tracks by language instead of numbering them', () => {
    const nativeLabels = [
      'English',
      'English CC',
      'Chinese (Simplified)',
      'French',
      'Portuguese',
      'Portuguese (Brazil)',
      'Portuguese (Brazil) CC',
      'Spanish (Latin America)',
      'Spanish (Latin America) CC',
      'Spanish (Spain)',
      'Thai',
    ];
    const displayed = Object.fromEntries(
      tracksWithNativeLabels(liveTracks, options(nativeLabels)).map((item) => [item.id, item.displayLabel]),
    );

    expect(displayed).toMatchObject({
      'American English': 'English',
      'en-US CC': 'English CC',
      Thai: 'Thai',
      'th Forced': 'Thai Forced',
      'fr-FR Forced': 'French Forced',
      'pt-PT Forced': 'Portuguese Forced',
      'pt-BR CC': 'Portuguese (Brazil) CC',
      'pt-BR Forced': 'Portuguese (Brazil) Forced',
      'es-419 Forced': 'Spanish (Latin America) Forced',
      // Languages HBO's menu does not list for this title.
      Ukrainian: 'Ukrainian',
      'uk Forced': 'Ukrainian Forced',
    });
    // Each language stays together, with its forced track last.
    expect(Object.values(displayed).slice(5, 11)).toEqual([
      'Portuguese',
      'Portuguese Forced',
      'Portuguese (Brazil)',
      'Portuguese (Brazil) CC',
      'Portuguese (Brazil) Forced',
      'Spanish (Latin America)',
    ]);
    expect(Object.values(displayed).filter((label) => /\d$/.test(label))).toEqual([]);
  });

  it('keeps a closed caption track apart when the menu only lists the plain language', () => {
    const displayed = tracksWithNativeLabels(
      [track('cc', 'en-US CC'), track('plain', 'American English')],
      options(['English']),
    );

    expect(displayed.map((item) => [item.id, item.displayLabel])).toEqual([
      ['plain', 'English'],
      ['cc', 'English CC'],
    ]);
  });

  it('prefers the exact language code over a related one', () => {
    const portuguese = track('pt', 'Portuguese', 'pt');
    const brazilian = track('pt-br', 'Brazilian Portuguese', 'pt-br');
    const [off, ...choices] = describeNativeSubtitleOptions(
      ['off', 'pt-subtitles', 'pt-BR-subtitles'].map((id) => ({
        label: id,
        checked: false,
        checkTestId: `player-ux-text-track-check-${id}`,
      })),
    );

    expect(off.isOff).toBe(true);
    expect(choices.map((choice) => trackForNativeSubtitleOption([portuguese, brazilian], choice)?.id)).toEqual([
      'pt',
      'pt-br',
    ]);
  });

  it('matches and names tracks when HBO is shown in another language', () => {
    const nativeOptions = describeNativeSubtitleOptions(
      [
        ['Desactivado', null],
        ['Inglés', 'en-US-subtitles'],
        ['Inglés CC', 'en-US-captions'],
        ['Chino (tradicional)', 'zh-Hant-TW-subtitles'],
        ['Chino (tradicional, Hong Kong)', 'zh-Hant-HK-subtitles'],
        ['Japonés', 'ja-subtitles'],
        ['Portugués', 'pt-PT-subtitles'],
        ['Portugués (Brasil)', 'pt-BR-subtitles'],
        ['Tailandés', 'th-subtitles'],
      ].map(([label, id]) => ({
        label: label ?? '',
        checked: false,
        checkTestId: id === null ? null : `player-ux-text-track-check-${id}`,
      })),
    ).filter((option) => !option.isOff);

    expect(
      nativeOptions.map((option) => trackForNativeSubtitleOption(liveTracks, option, nativeOptions)?.id),
    ).toEqual([
      'American English',
      'en-US CC',
      'Traditional Chinese',
      'Traditional Chinese',
      'Japanese (Japanese)',
      'European Portuguese',
      'Brazilian Portuguese',
      'Thai',
    ]);

    const displayed = tracksWithNativeLabels(liveTracks, nativeOptions);
    expect(displayed.slice(0, 2).map((item) => item.displayLabel)).toEqual(['Inglés', 'Inglés CC']);
    expect(displayed.find((item) => item.id === 'th Forced')?.displayLabel).toBe('Tailandés Forced');
  });
});

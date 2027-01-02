import type { SubtitleTrack } from './messages';
import { isClosedCaptionLabel, type NativeSubtitleOption } from './native-menu';

export type DisplaySubtitleTrack = SubtitleTrack & {
  displayLabel: string;
  nativeOrder: number;
};

export function tracksWithNativeLabels(
  sourceTracks: SubtitleTrack[],
  nativeOptions: NativeSubtitleOption[],
): DisplaySubtitleTrack[] {
  const native = nativeOptions.map((option, order) => ({
    option,
    order,
    match: trackForNativeSubtitleOption(sourceTracks, option, nativeOptions),
    sameLanguage: tracksInOptionLanguage(sourceTracks, option, nativeOptions),
  }));

  const mappedTracks = sourceTracks
    .map((track, fallbackOrder) => {
      const kind = trackKind(track.label);
      const exact = native.find(
        ({ match, option }) => match?.id === track.id && option.closedCaptions === isClosedCaptionLabel(track.label),
      );
      const sameLanguage = native.filter((entry) => entry.sameLanguage.includes(track));
      const related = sameLanguage.find(({ option }) => !option.closedCaptions) ?? sameLanguage[0];
      const baseLabel =
        kind !== undefined && related !== undefined ? withoutTrackKind(related.option.label) : simplifiedTrackLabel(track);
      return {
        ...track,
        displayLabel: exact?.option.label || (kind === undefined ? baseLabel : `${baseLabel} ${kind}`),
        nativeOrder: (exact ?? sameLanguage.at(-1))?.order ?? nativeOptions.length + fallbackOrder,
      };
    })
    .sort((left, right) => left.nativeOrder - right.nativeOrder || left.displayLabel.localeCompare(right.displayLabel));

  return dedupeDisplayLabels(mappedTracks);
}

export function trackForNativeSubtitleOption(
  sourceTracks: SubtitleTrack[],
  nativeOption: NativeSubtitleOption,
  nativeOptions: NativeSubtitleOption[] = [nativeOption],
): SubtitleTrack | undefined {
  // The manifest also lists forced-narrative tracks, which HBO's menu never offers.
  const selectableTracks = sourceTracks.filter((track) => !isForcedLabel(track.label));
  const sameLanguageTracks = tracksInOptionLanguage(selectableTracks, nativeOption, nativeOptions);
  const matchingKind = sameLanguageTracks.filter(
    (track) => isClosedCaptionLabel(track.label) === nativeOption.closedCaptions,
  );

  if (matchingKind.length === 1) {
    return matchingKind[0];
  }

  if (matchingKind.length > 1) {
    return undefined;
  }

  // A single language track is a safe fallback when HBO's manifest omits the
  // CC/SDH marker. Multiple ambiguous tracks must leave HBO's native caption
  // renderer active instead of hiding it for the wrong track.
  return sameLanguageTracks.length === 1 ? sameLanguageTracks[0] : undefined;
}

function tracksInOptionLanguage(
  sourceTracks: SubtitleTrack[],
  nativeOption: NativeSubtitleOption,
  nativeOptions: NativeSubtitleOption[],
): SubtitleTrack[] {
  const { language } = nativeOption;
  if (language !== undefined) {
    const sameCode = sourceTracks.filter((track) => track.language.toLowerCase() === language.toLowerCase());
    if (sameCode.length > 0) {
      return sameCode;
    }

    const sameFullCode = sourceTracks.filter(
      (track) => fullLanguageCode(track.language) === fullLanguageCode(language),
    );
    if (sameFullCode.length > 0) {
      return sameFullCode;
    }
  }

  return tracksInNativeLanguage(
    sourceTracks,
    nativeOption.label,
    nativeOptions.map((option) => option.label),
  );
}

/** Spells out a code in full, so that `ja` and `ja-jpan` compare equal but `pt-BR` and `pt-PT` do not. */
const fullLanguageCode = remembered((language: string): string => {
  if (/^zh\b/i.test(language)) {
    // The manifest parser keeps one track per Chinese script, whatever the region.
    return trackLanguageKey(language);
  }

  try {
    return new Intl.Locale(language).maximize().toString();
  } catch {
    return language.toLowerCase();
  }
});

function tracksInNativeLanguage(
  sourceTracks: SubtitleTrack[],
  nativeLabel: string,
  nativeLabels: string[],
): SubtitleTrack[] {
  const languageKey = labelLanguageKey(nativeLabel);
  if (languageKey !== undefined) {
    return sourceTracks.filter((track) => trackLanguageKey(track.language) === languageKey);
  }

  const nativeName = languageNameWords(nativeLabel);
  const exactMatches = sourceTracks.filter((track) => isNamedExactly(track, nativeName));
  if (exactMatches.length > 0) {
    return exactMatches;
  }

  // HBO drops qualifiers that are not needed in its menu ("French" for fr-FR),
  // but "Portuguese" must not claim the track listed as "Portuguese (Brazil)".
  const otherNativeNames = nativeLabels.filter((label) => label !== nativeLabel).map(languageNameWords);
  return sourceTracks.filter((track) => {
    const trackName = languageNameWords(formatLanguage(track.language, 'standard'));
    return (
      (isSubset(nativeName, trackName) || isSubset(trackName, nativeName)) &&
      !otherNativeNames.some((otherName) => isNamedExactly(track, otherName))
    );
  });
}

function isNamedExactly(track: SubtitleTrack, nativeName: Set<string>): boolean {
  return [formatLanguage(track.language, 'standard'), track.label]
    .map(languageNameWords)
    .some((trackName) => trackName.size === nativeName.size && isSubset(trackName, nativeName));
}

function languageNameWords(name: string): Set<string> {
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return new Set(words.filter((word) => word !== '' && word !== 'cc' && word !== 'sdh'));
}

function isSubset(subset: Set<string>, superset: Set<string>): boolean {
  return subset.size > 0 && Array.from(subset).every((word) => superset.has(word));
}

function dedupeDisplayLabels<T extends DisplaySubtitleTrack>(tracksToDedupe: T[]): T[] {
  const labelCounts = new Map<string, number>();
  return tracksToDedupe.map((track) => {
    const count = labelCounts.get(track.displayLabel) ?? 0;
    labelCounts.set(track.displayLabel, count + 1);
    return count === 0 ? track : { ...track, displayLabel: `${track.displayLabel} ${count + 1}` };
  });
}

/** The track's language name without its kind, such as "Thai" for "th Forced". */
function simplifiedTrackLabel(track: SubtitleTrack): string {
  const key = trackLanguageKey(track.language);
  if (key === 'zh-Hans') {
    return 'Chinese (Simplified)';
  }
  if (key === 'zh-Hant') {
    return 'Chinese (Traditional)';
  }

  const ownName = withoutTrackKind(track.label);
  const label =
    isUuid(ownName) || ownName.toLowerCase() === track.language.toLowerCase() ? formatLanguage(track.language) : ownName;
  return label.replace(/^American English$/i, 'English').replace(/\s+\((?:Malaysia|Singapore|Taiwan|United States)\)$/i, '');
}

function trackKind(label: string): string | undefined {
  return isForcedLabel(label) ? 'Forced' : label.match(/\b(?:cc|sdh)\b/i)?.[0].toUpperCase();
}

function withoutTrackKind(label: string): string {
  return label.replace(/\s*[([]?\b(?:cc|sdh|forced)\b[)\]]?/gi, '').trim();
}

function labelLanguageKey(label: string): string | undefined {
  if (/chinese.*simplified/i.test(label)) {
    return 'zh-Hans';
  }
  if (/chinese.*traditional/i.test(label)) {
    return 'zh-Hant';
  }
  if (/english/i.test(label)) {
    return 'en';
  }
  if (/indonesian/i.test(label)) {
    return 'id';
  }
  if (/malay/i.test(label)) {
    return 'ms';
  }
  if (/thai/i.test(label)) {
    return 'th';
  }

  return undefined;
}

function trackLanguageKey(language: string): string {
  const normalized = language.toLowerCase();
  if (normalized.startsWith('zh-hans') || normalized === 'zh-cn' || normalized === 'zh-sg') {
    return 'zh-Hans';
  }
  if (normalized.startsWith('zh-hant') || normalized === 'zh-tw' || normalized === 'zh-hk') {
    return 'zh-Hant';
  }
  return normalized.split('-')[0];
}

function isForcedLabel(label: string): boolean {
  return /\bforced\b/i.test(label);
}

function isUuid(value: string): boolean {
  return /^[{]?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}[}]?$/i.test(value.trim());
}

const dialectName = remembered((language: string) => languageName(language, 'dialect'));
const standardName = remembered((language: string) => languageName(language, 'standard'));

function formatLanguage(language: string, languageDisplay: 'dialect' | 'standard' = 'dialect'): string {
  return languageDisplay === 'dialect' ? dialectName(language) : standardName(language);
}

function languageName(language: string, languageDisplay: 'dialect' | 'standard'): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language', languageDisplay }).of(language) ?? language;
  } catch {
    return language;
  }
}

/** The menu is checked again and again during playback, and these lookups are slow. */
function remembered(lookUp: (language: string) => string): (language: string) => string {
  const results = new Map<string, string>();
  return (language) => {
    let result = results.get(language);
    if (result === undefined) {
      result = lookUp(language);
      results.set(language, result);
    }
    return result;
  };
}

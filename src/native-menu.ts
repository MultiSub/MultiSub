/** One subtitle choice in HBO's own menu. */
export interface NativeSubtitleOption {
  label: string;
  checked: boolean;
  isOff: boolean;
  closedCaptions: boolean;
  /** Language code, when HBO's markup states it. Unlike the label, it does not depend on the interface language. */
  language?: string;
}

const TEXT_TRACK_BUTTON = '[data-testid="player-ux-text-track-button"]';
const TEXT_TRACK_CHECK_PREFIX = 'player-ux-text-track-check-';

/** HBO's subtitle list, found by its markup because its labels follow the interface language. */
export function findMarkedSubtitlesGroups(root: ParentNode): HTMLElement[] {
  const groups = Array.from(root.querySelectorAll<HTMLElement>(TEXT_TRACK_BUTTON))
    .map((button) => button.closest<HTMLElement>('[role="radiogroup"]'))
    .filter((group): group is HTMLElement => group !== null);
  return Array.from(new Set(groups));
}

export function readNativeSubtitleOptions(group: HTMLElement): NativeSubtitleOption[] {
  return describeNativeSubtitleOptions(
    Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]')).map((radio) => ({
      label: (radio.getAttribute('aria-label') ?? radio.textContent ?? '').trim(),
      checked: radio.getAttribute('aria-checked') === 'true',
      checkTestId: radio.querySelector(`[data-testid^="${TEXT_TRACK_CHECK_PREFIX}"]`)?.getAttribute('data-testid'),
    })),
  );
}

export function describeNativeSubtitleOptions(
  radios: Array<{ label: string; checked: boolean; checkTestId?: string | null }>,
): NativeSubtitleOption[] {
  const hasEnglishOff = radios.some((radio) => isOffLabel(radio.label));
  return radios.map(({ label, checked, checkTestId }, index) => {
    const marked = parseTextTrackTestId(checkTestId ?? '');
    return {
      label,
      checked,
      // HBO lists its translated "Off" first.
      isOff: hasEnglishOff ? isOffLabel(label) : index === 0 && marked === undefined,
      closedCaptions: isClosedCaptionLabel(label) || (marked !== undefined && marked.kind !== 'subtitles'),
      language: marked?.language,
    };
  });
}

/** Reads ids such as `player-ux-text-track-check-zh-Hant-TW-subtitles`. */
function parseTextTrackTestId(testId: string): { language: string; kind: string } | undefined {
  const match = testId.match(
    /^player-ux-text-track-check-([a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?)-(.+)$/i,
  );
  return match === null || isOffLabel(match[1]) ? undefined : { language: match[1], kind: match[2].toLowerCase() };
}

export function isClosedCaptionLabel(label: string): boolean {
  return /\b(?:cc|sdh)\b/i.test(label);
}

function isOffLabel(label: string): boolean {
  return /^off$/i.test(label.trim());
}

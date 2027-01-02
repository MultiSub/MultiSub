const MAX_REASONABLE_TIMELINE_OFFSET_SECONDS = 120;
const MIN_REASONABLE_TIMELINE_OFFSET_SECONDS = 0.5;
// Players trim the duration slightly when the last segment arrives. That must not move the subtitles.
const SAME_TITLE_DURATION_CHANGE_SECONDS = 2;

export interface PlayingMedia {
  element: unknown;
  source: string;
  duration: number;
}

export function extractMpdMediaPresentationDuration(manifestText: string): number | undefined {
  const match = manifestText.match(/<MPD\b[^>]*\bmediaPresentationDuration\s*=\s*(["'])(.*?)\1/i);
  if (match === null) {
    return undefined;
  }

  return parseIso8601DurationSeconds(match[2]);
}

export function parseIso8601DurationSeconds(value: string): number | undefined {
  const trimmed = value.trim().replace(/,/g, '.');
  const match = trimmed.match(
    /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i,
  );

  if (match === null) {
    return undefined;
  }

  const [, days, hours, minutes, seconds] = match;
  if ([days, hours, minutes, seconds].every((part) => part === undefined)) {
    return undefined;
  }

  return (
    numericDurationPart(days) * 24 * 60 * 60 +
    numericDurationPart(hours) * 60 * 60 +
    numericDurationPart(minutes) * 60 +
    numericDurationPart(seconds)
  );
}

export function subtitleTimelineOffset(videoDuration: number | undefined, manifestDuration: number | undefined): number {
  if (!finitePositive(videoDuration) || !finitePositive(manifestDuration)) {
    return 0;
  }

  const offset = videoDuration - manifestDuration;
  const absoluteOffset = Math.abs(offset);
  if (
    absoluteOffset < MIN_REASONABLE_TIMELINE_OFFSET_SECONDS ||
    absoluteOffset > MAX_REASONABLE_TIMELINE_OFFSET_SECONDS
  ) {
    return 0;
  }

  return Math.round(offset * 1000) / 1000;
}

/**
 * Returns a function that gives the cue offset for the video that is playing now. The next title's manifest can
 * arrive while the previous video is still reported, so the offset follows the video instead of being fixed once.
 */
export function createTimelineOffsetTracker(): (media: PlayingMedia, manifestDuration: number | undefined) => number {
  let measured: { media: PlayingMedia; manifestDuration: number | undefined; offset: number } | undefined;

  return (media, manifestDuration) => {
    if (!finitePositive(media.duration)) {
      return 0;
    }

    if (
      measured === undefined ||
      measured.manifestDuration !== manifestDuration ||
      measured.media.element !== media.element ||
      measured.media.source !== media.source ||
      Math.abs(measured.media.duration - media.duration) > SAME_TITLE_DURATION_CHANGE_SECONDS
    ) {
      measured = { media, manifestDuration, offset: subtitleTimelineOffset(media.duration, manifestDuration) };
    }
    return measured.offset;
  };
}

function numericDurationPart(value: string | undefined): number {
  return value === undefined ? 0 : Number(value);
}

function finitePositive(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

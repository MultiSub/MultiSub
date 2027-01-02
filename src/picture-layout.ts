export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Positions are relative to the box the subtitles are laid out in. */
export interface PlayerGeometry {
  picture: Box;
  frameHeight: number;
  /** Top edge of the player's bottom controls, while they are on screen. */
  controlsTop?: number;
}

export interface SubtitlePlacement {
  top: number;
  bottom: number;
  center: number;
  width: number;
}

const CONTROLS_GAP_PX = 8;
// From this position up, subtitles are placed by the picture alone. Below it they
// gradually move out into the black bar, so that 0 is the edge of the screen.
const IN_PICTURE_POSITION_PERCENT = 13;
const PICTURE_WIDTH_FRACTION = 0.92;
// Room kept for each subtitle when one is at the top and the other at the bottom.
const SEPARATE_SUBTITLE_LINES = 2;
const SUBTITLE_LINE_HEIGHT = 1.18;
const SEPARATE_SUBTITLE_GAP_PX = 24;

/** The area the picture fills inside a video element, without the black bars `object-fit: contain` adds. */
export function pictureBox(element: Box, videoWidth: number, videoHeight: number, objectFit = 'contain'): Box {
  if (objectFit !== 'contain' || !(videoWidth > 0 && videoHeight > 0)) {
    return element;
  }

  const scale = Math.min(element.width / videoWidth, element.height / videoHeight);
  const width = videoWidth * scale;
  const height = videoHeight * scale;
  return {
    left: element.left + (element.width - width) / 2,
    top: element.top + (element.height - height) / 2,
    width,
    height,
  };
}

/** Places subtitles by the picture and above the player controls. All values are CSS pixels. */
export function subtitlePlacement(geometry: PlayerGeometry, positionPercent: number): SubtitlePlacement {
  const { picture, frameHeight, controlsTop = Number.POSITIVE_INFINITY } = geometry;
  const inset = (picture.height * positionPercent) / 100;
  const barShare = Math.min(1, positionPercent / IN_PICTURE_POSITION_PERCENT);
  const lowerBar = frameHeight - picture.top - picture.height;
  return {
    top: Math.round(picture.top * barShare + inset),
    bottom: Math.round(Math.max(lowerBar * barShare + inset, frameHeight - controlsTop + CONTROLS_GAP_PX)),
    center: Math.round(picture.left + picture.width / 2),
    width: Math.round(picture.width * PICTURE_WIDTH_FRACTION),
  };
}

/** Limits the position so that a subtitle at the top and one at the bottom do not meet in the middle. */
export function separatePosition(
  positionPercent: number,
  picture: Pick<Box, 'width' | 'height'>,
  textScales: [number, number],
): number {
  const fontSizes = textScales.map((textScale) => subtitleFontSizePx(picture.width, textScale));
  const textHeight = (fontSizes[0] + fontSizes[1]) * SUBTITLE_LINE_HEIGHT * SEPARATE_SUBTITLE_LINES;
  const highest = ((picture.height - textHeight - SEPARATE_SUBTITLE_GAP_PX) / 2 / picture.height) * 100;
  return Math.min(positionPercent, Math.max(0, highest));
}

export function subtitleFontSizePx(pictureWidth: number, textScale: number): number {
  return Math.round(Math.min(36, Math.max(20, pictureWidth * 0.021)) * textScale * 10) / 10;
}

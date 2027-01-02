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

export function subtitleFontSizePx(pictureWidth: number, textScale: number): number {
  return Math.round(Math.min(36, Math.max(20, pictureWidth * 0.021)) * textScale * 10) / 10;
}

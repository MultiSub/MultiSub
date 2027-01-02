import { pictureBox, separatePosition, subtitlePlacement } from './picture-layout';
import { renderedPrimaryTextScale, subtitleFontFamilyCss, type SubtitleSettings } from './settings';

// The preview is a small screen. Text is drawn larger than true scale to stay readable,
// yet both lines still fit at the largest size.
const PREVIEW_FONT_SIZE_PX = 10;
const PREVIEW_STROKE_SCALE = 0.5;
// Text sizes have limits in pixels, so the position is worked out for a picture of a usual size.
const USUAL_PICTURE_WIDTH_PX = 1680;

/** Shows the current look and position. `pictureRatio` adds the black bars a wide picture leaves. */
export function renderSubtitlePreview(settings: SubtitleSettings, pictureRatio?: number): void {
  const rendersPrimary = settings.primarySubtitleMode === 'plugin';
  for (const element of Array.from(document.querySelectorAll<HTMLElement>('[data-matched-style-only]'))) {
    element.hidden = !rendersPrimary;
  }

  const screen = previewElement('screen');
  const upperLines = previewElement('upper');
  const lowerLines = previewElement('lower');
  const primary = previewElement('primary');
  const secondary = previewElement('secondary');

  const frame = { left: 0, top: 0, width: screen.clientWidth, height: screen.clientHeight };
  const picture = pictureRatio === undefined ? frame : pictureBox(frame, pictureRatio, 1);
  const pictureElement = previewElement('picture');
  pictureElement.style.top = `${picture.top}px`;
  pictureElement.style.height = `${picture.height}px`;

  const usualPicture = {
    width: USUAL_PICTURE_WIDTH_PX,
    height: (picture.height / picture.width) * USUAL_PICTURE_WIDTH_PX,
  };
  const position =
    rendersPrimary && settings.secondarySubtitlePlacement === 'top'
      ? separatePosition(settings.secondaryBottomVh, usualPicture, [
          renderedPrimaryTextScale(settings),
          settings.secondaryTextScale,
        ])
      : settings.secondaryBottomVh;
  const placement = subtitlePlacement({ picture, frameHeight: frame.height }, position);
  upperLines.style.top = `${placement.top}px`;
  lowerLines.style.bottom = `${placement.bottom}px`;
  (settings.secondarySubtitlePlacement === 'top' ? upperLines : lowerLines).append(secondary);

  applyPreviewText(primary, settings, renderedPrimaryTextScale(settings));
  applyPreviewText(secondary, settings, settings.secondaryTextScale);
}

function applyPreviewText(element: HTMLElement, settings: SubtitleSettings, textScale: number): void {
  element.style.color = settings.secondaryTextColor;
  element.style.opacity = settings.secondaryTextOpacity.toFixed(2);
  element.style.fontSize = `${(PREVIEW_FONT_SIZE_PX * textScale).toFixed(1)}px`;
  element.style.fontFamily = subtitleFontFamilyCss(settings.subtitleFontFamily);
  element.style.webkitTextStrokeWidth = `${(settings.secondaryTextStroke * PREVIEW_STROKE_SCALE).toFixed(2)}px`;
}

function previewElement(name: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(`[data-preview="${name}"]`);
  if (element === null) {
    throw new Error(`Missing popup preview element: ${name}`);
  }
  return element;
}

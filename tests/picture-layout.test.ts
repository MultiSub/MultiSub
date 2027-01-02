import { describe, expect, it } from 'vitest';
import { pictureBox, separatePosition, subtitleFontSizePx, subtitlePlacement } from '../src/picture-layout';

// Measured on a live HBO Max title: a wide picture letterboxed in a 1680x983 window.
const element = { left: 0, top: 0, width: 1680, height: 983 };
const picture = pictureBox(element, 768, 350);
const controlsTop = 815;

describe('pictureBox', () => {
  it('leaves out the bars above and below a wide picture', () => {
    expect(picture.width).toBe(1680);
    expect(picture.top).toBeCloseTo(108.7, 1);
    expect(picture.top + picture.height).toBeCloseTo(874.3, 1);
  });

  it('leaves out the bars beside a narrow picture', () => {
    expect(pictureBox({ left: 100, top: 20, width: 1000, height: 300 }, 400, 300)).toEqual({
      left: 400,
      top: 20,
      width: 400,
      height: 300,
    });
  });

  it('uses the whole element when the picture fills it or its size is unknown', () => {
    expect(pictureBox(element, 768, 350, 'cover')).toEqual(element);
    expect(pictureBox(element, 0, 0)).toEqual(element);
  });
});

describe('subtitlePlacement', () => {
  it('keeps both edges inside the picture at the default position', () => {
    const placement = subtitlePlacement({ picture, frameHeight: 983 }, 13);

    expect(983 - placement.bottom).toBe(775);
    expect(placement.top).toBe(208);
    expect(placement.center).toBe(840);
  });

  it('reaches both edges of the screen at the lowest setting', () => {
    expect(subtitlePlacement({ picture, frameHeight: 983 }, 0)).toMatchObject({ top: 0, bottom: 0 });
  });

  it('moves steadily from the screen edge up into the picture', () => {
    const bottoms = Array.from({ length: 101 }, (_, step) =>
      subtitlePlacement({ picture, frameHeight: 983 }, step / 2).bottom,
    );

    expect(bottoms.every((bottom, index) => index === 0 || bottom > bottoms[index - 1])).toBe(true);
    expect(Math.max(...bottoms.slice(1).map((bottom, index) => bottom - bottoms[index]))).toBeLessThan(10);
  });

  it('moves above the player controls only while they would overlap', () => {
    const withControls = (percent: number) =>
      983 - subtitlePlacement({ picture, frameHeight: 983, controlsTop }, percent).bottom;

    expect(withControls(0)).toBe(controlsTop - 8);
    expect(withControls(20)).toBe(983 - subtitlePlacement({ picture, frameHeight: 983 }, 20).bottom);
  });
});

describe('subtitleFontSizePx', () => {
  it('follows the picture width within readable limits before scaling', () => {
    expect(subtitleFontSizePx(1680, 1)).toBe(35.3);
    expect(subtitleFontSizePx(400, 1)).toBe(20);
    expect(subtitleFontSizePx(3000, 2.5)).toBe(90);
  });
});

describe('separatePosition', () => {
  it('leaves room for two lines of each subtitle between the top and the bottom', () => {
    for (const textScales of [[1.16, 1], [2.9, 2.5]] as Array<[number, number]>) {
      const { top, bottom } = subtitlePlacement(
        { picture, frameHeight: 983 },
        separatePosition(50, picture, textScales),
      );
      const linesHeight = textScales
        .map((scale) => subtitleFontSizePx(picture.width, scale) * 1.18 * 2)
        .reduce((sum, height) => sum + height, 0);

      expect(983 - bottom - top).toBeGreaterThan(linesHeight + 20);
    }
  });

  it('does not change positions that already keep them apart', () => {
    expect(separatePosition(13, picture, [1.16, 1])).toBe(13);
    expect(separatePosition(0, picture, [2.9, 2.5])).toBe(0);
  });
});

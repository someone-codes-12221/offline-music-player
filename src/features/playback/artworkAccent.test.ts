import { describe, expect, it } from 'vitest';
import { DEFAULT_ARTWORK_ACCENT, selectArtworkAccent } from './artworkAccent';

function pixelsFrom(colors: Array<[number, number, number, number]>): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(colors.length * 4);
  colors.forEach((color, index) => {
    pixels.set(color, index * 4);
  });
  return pixels;
}

describe('selectArtworkAccent', () => {
  it('selects a restrained hue from saturated artwork colours', () => {
    const pixels = pixelsFrom([
      ...Array.from({ length: 30 }, () => [30, 160, 150, 255] as [number, number, number, number]),
      ...Array.from({ length: 8 }, () => [180, 180, 180, 255] as [number, number, number, number]),
    ]);

    const accent = selectArtworkAccent(pixels);
    expect(accent.hue).toBeGreaterThanOrEqual(165);
    expect(accent.hue).toBeLessThanOrEqual(185);
    expect(accent.saturation).toBeGreaterThanOrEqual(42);
    expect(accent.saturation).toBeLessThanOrEqual(68);
  });

  it('uses the application accent for grayscale artwork', () => {
    const pixels = pixelsFrom([
      [0, 0, 0, 255],
      [72, 72, 72, 255],
      [128, 128, 128, 255],
      [230, 230, 230, 255],
      [255, 255, 255, 255],
    ]);

    expect(selectArtworkAccent(pixels)).toEqual(DEFAULT_ARTWORK_ACCENT);
  });

  it('ignores transparent colour pixels', () => {
    const pixels = pixelsFrom([
      [20, 150, 140, 0],
      [40, 40, 40, 255],
      [245, 245, 245, 255],
    ]);

    expect(selectArtworkAccent(pixels)).toEqual(DEFAULT_ARTWORK_ACCENT);
  });
});

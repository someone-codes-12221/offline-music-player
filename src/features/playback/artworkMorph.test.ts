import { describe, expect, it } from 'vitest';
import { calculateArtworkGeometry, expandedDestinationPath, expandedNormalizedClipPath, interpolateClipPathData, normalizedRoundedSquarePath, roundedSquarePath, scaleNormalizedClipPath } from './artworkMorph';

describe('calculateArtworkGeometry', () => {
  it('animates the measured position and both dimensions to the full Now Playing artwork bounds', () => {
    const result = calculateArtworkGeometry(
      { left: 12, top: 640, width: 42, height: 42 },
      { left: 88, top: 210, width: 350, height: 350 },
    );

    expect(result.from).toEqual({
      left: '12px',
      top: '640px',
      width: '42px',
      height: '42px',
    });
    expect(result.to).toEqual({
      left: '88px',
      top: '210px',
      width: '350px',
      height: '350px',
    });
  });

  it('supports destinations with a different aspect ratio without screen constants', () => {
    const result = calculateArtworkGeometry(
      { left: 8, top: 500, width: 40, height: 40 },
      { left: 24, top: 120, width: 280, height: 320 },
    );

    expect(result.to).toEqual({
      left: '24px',
      top: '120px',
      width: '280px',
      height: '320px',
    });
  });
});


const NOW_PLAYING_SHAPE =
  'M 0.05556 0.05556 H 0.94444 V 0.69444 C 0.94444 0.82778 0.76111 0.94444 0.5 0.94444 C 0.23889 0.94444 0.05556 0.82778 0.05556 0.69444 Z';

describe('continuous artwork clip-path morph', () => {
  const miniPlayerShape = roundedSquarePath(40, 40, 4, 4);
  const nowPlayingShape = expandedDestinationPath(NOW_PLAYING_SHAPE, 40, 40);

  it('converts the exact Now Playing SVG geometry into the shared path command sequence', () => {
    expect(nowPlayingShape).not.toBeNull();
    expect(nowPlayingShape).toContain('M 2.222 2.222 H 37.778');
    expect(nowPlayingShape).toContain('V 27.778');
    expect(nowPlayingShape).toContain('C 9.556 37.778 2.222 33.111 2.222 27.778');
  });

  it('keeps the source and destination masks defined at both endpoints', () => {
    expect(interpolateClipPathData(miniPlayerShape, nowPlayingShape ?? '', 0)).toBe(miniPlayerShape);
    expect(interpolateClipPathData(miniPlayerShape, nowPlayingShape ?? '', 1)).toBe(nowPlayingShape);
    expect(interpolateClipPathData(nowPlayingShape ?? '', miniPlayerShape, 0)).toBe(nowPlayingShape);
    expect(interpolateClipPathData(nowPlayingShape ?? '', miniPlayerShape, 1)).toBe(miniPlayerShape);
  });

  it('produces a valid intermediate mask for opening and reverse transitions', () => {
    expect(nowPlayingShape).not.toBeNull();
    const openingMidpoint = interpolateClipPathData(miniPlayerShape, nowPlayingShape ?? '', 0.5);
    const closingMidpoint = interpolateClipPathData(nowPlayingShape ?? '', miniPlayerShape, 0.5);

    expect(openingMidpoint).not.toBeNull();
    expect(closingMidpoint).toBe(openingMidpoint);
    expect(openingMidpoint).toContain('C');
    expect(openingMidpoint).toContain('Z');
    expect(openingMidpoint).not.toMatch(/NaN|undefined/);

    for (const progress of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      const frame = interpolateClipPathData(miniPlayerShape, nowPlayingShape ?? '', progress);
      expect(frame).not.toBeNull();
      expect(frame).toContain('C');
      expect(frame).toContain('Z');
      expect(frame).not.toMatch(/NaN|undefined/);
    }
  });

  it('preserves shape proportions for a non-square destination box', () => {
    const tallDestination = expandedDestinationPath(NOW_PLAYING_SHAPE, 40, 60);
    expect(tallDestination).not.toBeNull();

    const midpoint = interpolateClipPathData(miniPlayerShape, tallDestination ?? '', 0.5);
    expect(midpoint).not.toBeNull();
    expect(midpoint).toContain('V 38.833');
    expect(midpoint).not.toMatch(/NaN|undefined/);
  });

  it('refuses incompatible path commands instead of dropping the clipping mask', () => {
    expect(interpolateClipPathData('M 0 0 H 40 V 40 Z', miniPlayerShape, 0.5)).toBeNull();
  });
});


describe('normalized shared-element clip geometry', () => {
  const miniPlayerShape = normalizedRoundedSquarePath(40, 40, 4, 4);
  const nowPlayingShape = expandedNormalizedClipPath(NOW_PLAYING_SHAPE);

  it('normalizes the destination mask while matching the source path command structure', () => {
    expect(nowPlayingShape).not.toBeNull();
    expect(nowPlayingShape).toContain('M 0.05556 0.05556 H 0.94444');
    expect(interpolateClipPathData(miniPlayerShape, nowPlayingShape ?? '', 0.5)).not.toBeNull();
  });

  it('expresses the mini-player rounded-square mask independently of its pixel size', () => {
    expect(miniPlayerShape).toContain('M 0.1 0 H 0.9');
    expect(normalizedRoundedSquarePath(400, 400, 40, 40)).toBe(miniPlayerShape);
  });

  it('interpolates the normalized mini-player silhouette into the exact U-shaped destination path', () => {
    const midpoint = interpolateClipPathData(miniPlayerShape, nowPlayingShape ?? '', 0.5);
    expect(midpoint).not.toBeNull();
    expect(midpoint).not.toBe(miniPlayerShape);
    expect(midpoint).not.toBe(NOW_PLAYING_SHAPE);
    expect(midpoint).toContain('C');
    expect(midpoint).toContain('Z');
    expect(midpoint).not.toMatch(/NaN|undefined/);
    
    expect(interpolateClipPathData(miniPlayerShape, nowPlayingShape ?? '', 0)).toBe(miniPlayerShape);
    expect(interpolateClipPathData(miniPlayerShape, nowPlayingShape ?? '', 1)).toBe(nowPlayingShape);
  });

  it('uses the same normalized geometry in reverse without changing the endpoint silhouettes', () => {
    const openingMidpoint = interpolateClipPathData(miniPlayerShape, nowPlayingShape ?? '', 0.5);
    const closingMidpoint = interpolateClipPathData(nowPlayingShape ?? '', miniPlayerShape, 0.5);

    expect(closingMidpoint).toBe(openingMidpoint);
    expect(interpolateClipPathData(nowPlayingShape ?? '', miniPlayerShape, 0)).toBe(nowPlayingShape);
    expect(interpolateClipPathData(nowPlayingShape ?? '', miniPlayerShape, 1)).toBe(miniPlayerShape);
  });

  it('scales interpolated normalized paths into pixel coordinates for CSS clip-path', () => {
    const scaled = scaleNormalizedClipPath(nowPlayingShape ?? '', 360, 360);
    expect(scaled).not.toBeNull();
    expect(scaled).toContain('M 20.002 20.002 H 339.998');
    expect(scaled).toContain('V 249.998');
    expect(scaled).toContain('180 339.998');
    expect(scaleNormalizedClipPath(miniPlayerShape, 0, 40)).toBeNull();
  });
});

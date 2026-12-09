import { describe, expect, it } from 'vitest';
import {
  ARTWORK_PROGRESS_POINTS,
  createArtworkPathPoints,
  getArtworkPathLength,
  getPartialArtworkPath,
  normalizeArtworkProgress,
} from './artworkProgressPath';

describe('artwork progress path geometry', () => {
  it('starts at the upper-left endpoint and finishes at the upper-right endpoint', () => {
    const points = createArtworkPathPoints();
    expect(points[0]!).toMatchObject({ x: 20, y: 20, distance: 0 });
    expect(points[points.length - 1]!).toMatchObject({ x: 340, y: 20 });
  });

  it('samples both cubic curves densely and follows the continuous U direction', () => {
    const points = ARTWORK_PROGRESS_POINTS;
    expect(points.length).toBe(515);
    expect(points[1]!).toMatchObject({ x: 20, y: 250 });
    expect(points[2]!.x).toBeGreaterThan(20);
    expect(points[2]!.y).toBeGreaterThan(250);

    const secondCurveStart = points[258]!;
    expect(secondCurveStart.x).toBeGreaterThan(180);
    expect(secondCurveStart.y).toBeLessThanOrEqual(340);
    expect(points[points.length - 2]!.x).toBe(340);
    expect(points[points.length - 2]!.y).toBeGreaterThan(20);
  });

  it('has finite coordinates, positive finite total length, and strictly increasing distances', () => {
    const points = ARTWORK_PROGRESS_POINTS;
    const totalLength = getArtworkPathLength(points);

    expect(Number.isFinite(totalLength)).toBe(true);
    expect(totalLength).toBeGreaterThan(0);
    for (let index = 0; index < points.length; index += 1) {
      expect(Number.isFinite(points[index]!.x)).toBe(true);
      expect(Number.isFinite(points[index]!.y)).toBe(true);
      expect(Number.isFinite(points[index]!.distance)).toBe(true);
      if (index > 0) expect(points[index]!.distance).toBeGreaterThan(points[index - 1]!.distance);
    }
  });

  it.each([
    [0, 0],
    [0.25, 0.25],
    [0.5, 0.5],
    [0.6, 0.6],
    [0.7635, 0.7635],
    [0.9, 0.9],
    [1, 1],
  ])('draws exactly %s of total sampled path distance', (progress, expected) => {
    const points = getPartialArtworkPath(progress);
    const totalLength = getArtworkPathLength();
    const finalPoint = points[points.length - 1]!;

    expect(finalPoint.distance / totalLength).toBeCloseTo(expected, 10);
    expect(finalPoint.distance).toBeLessThanOrEqual(totalLength);
  });

  it.each([
    [Number.NaN, 0],
    [Number.POSITIVE_INFINITY, 0],
    [Number.NEGATIVE_INFINITY, 0],
    [-0.4, 0],
    [1.4, 1],
  ])('normalizes invalid or out-of-range progress %s to %s', (progress, expected) => {
    expect(normalizeArtworkProgress(progress)).toBe(expected);
    const points = getPartialArtworkPath(progress);
    expect(points[points.length - 1]!.distance / getArtworkPathLength()).toBe(expected);
  });

  it('returns the first point only at zero and the complete geometry at full progress', () => {
    expect(getPartialArtworkPath(0)).toHaveLength(1);
    expect(getPartialArtworkPath(1)).toEqual(ARTWORK_PROGRESS_POINTS);
  });
});

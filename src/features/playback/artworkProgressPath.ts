export interface ArtworkPathPoint {
  x: number;
  y: number;
  distance: number;
}

interface Point {
  x: number;
  y: number;
}

const CURVE_STEPS = 256;

function appendCubicBezier(
  points: Point[],
  start: Point,
  control1: Point,
  control2: Point,
  end: Point,
): void {
  for (let step = 1; step <= CURVE_STEPS; step += 1) {
    const t = step / CURVE_STEPS;
    const inverse = 1 - t;
    const inverseSquared = inverse * inverse;
    const tSquared = t * t;

    points.push({
      x: inverseSquared * inverse * start.x +
        3 * inverseSquared * t * control1.x +
        3 * inverse * tSquared * control2.x +
        tSquared * t * end.x,
      y: inverseSquared * inverse * start.y +
        3 * inverseSquared * t * control1.y +
        3 * inverse * tSquared * control2.y +
        tSquared * t * end.y,
    });
  }
}

/**
 * Builds the approved 360 × 360 U-shaped path once, in traversal order.
 * Cubic curves use 256 evenly spaced parameter samples each.
 */
export function createArtworkPathPoints(): ArtworkPathPoint[] {
  const coordinates: Point[] = [
    { x: 20, y: 20 },
    { x: 20, y: 250 },
  ];

  appendCubicBezier(
    coordinates,
    { x: 20, y: 250 },
    { x: 20, y: 298 },
    { x: 86, y: 340 },
    { x: 180, y: 340 },
  );
  appendCubicBezier(
    coordinates,
    { x: 180, y: 340 },
    { x: 274, y: 340 },
    { x: 340, y: 298 },
    { x: 340, y: 250 },
  );
  coordinates.push({ x: 340, y: 20 });

  let distance = 0;
  return coordinates.map((point, index) => {
    if (index > 0) {
      const previous = coordinates[index - 1];
      if (previous) distance += Math.hypot(point.x - previous.x, point.y - previous.y);
    }
    return { ...point, distance };
  });
}

export const ARTWORK_PROGRESS_POINTS: readonly ArtworkPathPoint[] = createArtworkPathPoints();

export function normalizeArtworkProgress(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.min(1, Math.max(0, progress));
}

export function getArtworkPathLength(
  points: readonly ArtworkPathPoint[] = ARTWORK_PROGRESS_POINTS,
): number {
  const lastPoint = points[points.length - 1];
  return lastPoint?.distance ?? 0;
}

/**
 * Returns the prefix of the same sampled path whose length is progress × total.
 * The final point is interpolated inside the first segment crossing the target.
 */
export function getPartialArtworkPath(
  progress: number,
  points: readonly ArtworkPathPoint[] = ARTWORK_PROGRESS_POINTS,
): ArtworkPathPoint[] {
  const firstPoint = points[0];
  if (!firstPoint) return [];

  const normalizedProgress = normalizeArtworkProgress(progress);
  if (normalizedProgress === 0) return [{ ...firstPoint }];

  const totalLength = getArtworkPathLength(points);
  if (!Number.isFinite(totalLength) || totalLength <= 0) return [{ ...firstPoint }];
  if (normalizedProgress === 1) return points.map((point) => ({ ...point }));

  const targetDistance = normalizedProgress * totalLength;
  const partial: ArtworkPathPoint[] = [{ ...firstPoint }];

  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (!previous || !current) continue;

    if (current.distance < targetDistance) {
      partial.push({ ...current });
      continue;
    }

    if (current.distance === targetDistance) {
      partial.push({ ...current });
      return partial;
    }

    const segmentLength = current.distance - previous.distance;
    if (segmentLength <= 0) return partial;

    const segmentProgress = (targetDistance - previous.distance) / segmentLength;
    partial.push({
      x: previous.x + (current.x - previous.x) * segmentProgress,
      y: previous.y + (current.y - previous.y) * segmentProgress,
      distance: targetDistance,
    });
    return partial;
  }

  return partial;
}

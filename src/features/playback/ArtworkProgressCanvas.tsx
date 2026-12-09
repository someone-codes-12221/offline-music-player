import { useCallback, useEffect, useRef } from 'react';
import {
  ARTWORK_PROGRESS_POINTS,
  getPartialArtworkPath,
  normalizeArtworkProgress,
  type ArtworkPathPoint,
} from './artworkProgressPath';

interface ArtworkProgressCanvasProps {
  progress: number;
}

const VIEW_SIZE = 360;
const STROKE_WIDTH = 2.5;
const TRACK_FALLBACK = 'rgba(241, 240, 235, 0.36)';

function strokePoints(
  context: CanvasRenderingContext2D,
  points: readonly ArtworkPathPoint[],
): void {
  const firstPoint = points[0];
  if (!firstPoint) return;

  context.beginPath();
  context.moveTo(firstPoint.x, firstPoint.y);
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];
    if (point) context.lineTo(point.x, point.y);
  }
  context.stroke();
}

export function ArtworkProgressCanvas({ progress }: ArtworkProgressCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawRef = useRef<() => void>(() => undefined);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const bounds = canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;

    const pixelRatio = Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
      ? window.devicePixelRatio
      : 1;
    const backingWidth = Math.max(1, Math.round(bounds.width * pixelRatio));
    const backingHeight = Math.max(1, Math.round(bounds.height * pixelRatio));

    if (canvas.width !== backingWidth) canvas.width = backingWidth;
    if (canvas.height !== backingHeight) canvas.height = backingHeight;

    const context = canvas.getContext('2d');
    if (!context) return;

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, backingWidth, backingHeight);

    const scale = Math.min(bounds.width / VIEW_SIZE, bounds.height / VIEW_SIZE);
    if (!Number.isFinite(scale) || scale <= 0) return;

    const offsetX = (bounds.width - VIEW_SIZE * scale) / 2;
    const offsetY = (bounds.height - VIEW_SIZE * scale) / 2;
    context.setTransform(
      pixelRatio * scale,
      0,
      0,
      pixelRatio * scale,
      pixelRatio * offsetX,
      pixelRatio * offsetY,
    );

    const computed = window.getComputedStyle(canvas.parentElement ?? canvas);
    const trackColor = computed.getPropertyValue('--color-border-strong').trim() || TRACK_FALLBACK;
    const accentColor = computed.getPropertyValue('--player-artwork-accent').trim() || computed.color || '#ffffff';

    context.lineWidth = STROKE_WIDTH / scale;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.shadowBlur = 0;
    context.shadowColor = 'transparent';
    context.strokeStyle = trackColor;
    strokePoints(context, ARTWORK_PROGRESS_POINTS);

    const safeProgress = normalizeArtworkProgress(progress);
    const activePoints = getPartialArtworkPath(safeProgress);
    if (safeProgress > 0 && activePoints.length > 1) {
      context.strokeStyle = accentColor;
      context.shadowColor = `color-mix(in srgb, ${accentColor} 55%, transparent)`;
      context.shadowBlur = 4;
      strokePoints(context, activePoints);
      context.shadowBlur = 0;
      context.shadowColor = 'transparent';
    }
  }, [progress]);

  useEffect(() => {
    drawRef.current = draw;
  }, [draw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return undefined;

    const observer = new ResizeObserver(() => drawRef.current());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    draw();
  }, [draw]);

  return (
    <canvas
      ref={canvasRef}
      className="np-playing-progress-canvas"
      data-progress={normalizeArtworkProgress(progress)}
      aria-hidden="true"
    />
  );
}

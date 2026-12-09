/**
 * Returns playback progress as a normalized fraction in the inclusive range [0, 1].
 * Invalid positions or durations produce zero progress.
 */
export function normalizePlaybackProgress(currentPositionMs: number, durationMs: number): number {
  if (!Number.isFinite(currentPositionMs) || !Number.isFinite(durationMs) || durationMs <= 0) {
    return 0;
  }

  return Math.min(1, Math.max(0, currentPositionMs / durationMs));
}

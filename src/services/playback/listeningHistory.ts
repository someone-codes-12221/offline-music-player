const PLAYBACK_CLOCK_TOLERANCE_MS = 1_500;

/**
 * Returns media time that can safely be credited as listened time.
 * Discontinuous jumps (including forward seeks) are rejected. The caller
 * resets its sample baseline on seeking, pause and buffering boundaries.
 */
export function getContinuousListenedDeltaMs(
  previousPositionMs: number,
  currentPositionMs: number,
  elapsedWallMs: number,
  playbackRate = 1,
): number {
  if (
    !Number.isFinite(previousPositionMs) ||
    !Number.isFinite(currentPositionMs) ||
    !Number.isFinite(elapsedWallMs) ||
    !Number.isFinite(playbackRate) ||
    elapsedWallMs <= 0 ||
    playbackRate <= 0
  ) return 0;

  const mediaDeltaMs = currentPositionMs - previousPositionMs;
  if (mediaDeltaMs <= 0) return 0;

  const maximumPlausibleDeltaMs = elapsedWallMs * playbackRate + PLAYBACK_CLOCK_TOLERANCE_MS;
  return mediaDeltaMs <= maximumPlausibleDeltaMs ? mediaDeltaMs : 0;
}

export function hasReachedListeningThreshold(listenedMs: number, totalDurationMs: number): boolean {
  return Number.isFinite(listenedMs) &&
    Number.isFinite(totalDurationMs) &&
    totalDurationMs > 0 &&
    listenedMs >= totalDurationMs * 0.75;
}

export function getVerifiedDurationMs(durationSeconds: number): number | null {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;
  const durationMs = durationSeconds * 1000;
  return Number.isFinite(durationMs) && durationMs > 0 ? durationMs : null;
}

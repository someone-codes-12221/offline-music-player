export function formatTrackDuration(durationMs?: number): string {
  if (!durationMs || !Number.isFinite(durationMs)) return '—:—';
  const seconds = Math.floor(durationMs / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

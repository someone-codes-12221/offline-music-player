import type { ShuffleMode } from '../../types/music';

export interface ShuffleStats {
  playCount: number;
  lastPlayedAt?: string;
}

export function shuffleUpcoming(
  trackIds: string[],
  random: () => number = Math.random,
  previousTrackId?: string,
): string[] {
  const result = [...trackIds];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  if (result.length > 1 && previousTrackId && result[0] === previousTrackId) {
    const replacement = result.findIndex((id) => id !== previousTrackId);
    if (replacement > 0) [result[0], result[replacement]] = [result[replacement], result[0]];
  }
  return result;
}

/** Weighted random ordering: low play counts and older play timestamps receive higher weight. */
export function smartShuffle(
  trackIds: string[],
  stats: Map<string, ShuffleStats>,
  random: () => number = Math.random,
  now = Date.now(),
): string[] {
  return trackIds
    .map((id) => {
      const item = stats.get(id);
      const plays = item?.playCount ?? 0;
      const daysSincePlayed = item?.lastPlayedAt
        ? Math.max(0, (now - new Date(item.lastPlayedAt).getTime()) / 86_400_000)
        : 365;
      const recencyWeight = Math.min(1, 0.18 + daysSincePlayed / 21);
      const playCountWeight = 1 / (1 + plays * 0.85);
      const weight = Math.max(0.025, recencyWeight * playCountWeight);
      const value = Math.max(Number.EPSILON, random());
      return { id, key: -Math.log(value) / weight };
    })
    .sort((left, right) => left.key - right.key)
    .map((item) => item.id);
}

export function createShuffledQueue(
  mode: ShuffleMode,
  trackIds: string[],
  stats: Map<string, ShuffleStats>,
  random: () => number = Math.random,
): string[] {
  if (mode === 'normal') return shuffleUpcoming(trackIds, random);
  if (mode === 'smart') return smartShuffle(trackIds, stats, random);
  return [...trackIds];
}

export function moveQueueItem(items: string[], fromId: string, toId: string): string[] {
  const from = items.indexOf(fromId);
  const to = items.indexOf(toId);
  if (from < 0 || to < 0 || from === to) return [...items];
  const result = [...items];
  const [item] = result.splice(from, 1);
  result.splice(to, 0, item);
  return result;
}
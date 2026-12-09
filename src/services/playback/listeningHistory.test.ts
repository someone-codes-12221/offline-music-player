import { describe, expect, it } from 'vitest';
import {
  getContinuousListenedDeltaMs,
  getVerifiedDurationMs,
  hasReachedListeningThreshold,
} from './listeningHistory';

describe('listening history measurement', () => {
  it('credits continuous playback at normal and changed playback rates', () => {
    expect(getContinuousListenedDeltaMs(10_000, 12_000, 2_000, 1)).toBe(2_000);
    expect(getContinuousListenedDeltaMs(10_000, 13_000, 2_000, 1.5)).toBe(3_000);
  });

  it('rejects forward jumps that are not explained by elapsed playback time', () => {
    expect(getContinuousListenedDeltaMs(10_000, 100_000, 1_000, 1)).toBe(0);
    expect(getContinuousListenedDeltaMs(100_000, 10_000, 1_000, 1)).toBe(0);
  });

  it('requires at least 75 percent of a verified positive duration', () => {
    expect(hasReachedListeningThreshold(89_999, 120_000)).toBe(false);
    expect(hasReachedListeningThreshold(90_000, 120_000)).toBe(true);
    expect(hasReachedListeningThreshold(0, 0)).toBe(false);
    expect(hasReachedListeningThreshold(Number.NaN, 120_000)).toBe(false);
  });

  it('rejects unknown, infinite and non-positive media durations', () => {
    expect(getVerifiedDurationMs(Number.NaN)).toBeNull();
    expect(getVerifiedDurationMs(Number.POSITIVE_INFINITY)).toBeNull();
    expect(getVerifiedDurationMs(0)).toBeNull();
    expect(getVerifiedDurationMs(-1)).toBeNull();
    expect(getVerifiedDurationMs(240)).toBe(240_000);
  });
});

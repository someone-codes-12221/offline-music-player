import { describe, expect, it } from 'vitest';
import type { PlaybackHistoryEntry } from '../../types/music';
import {
  calculateListeningInsights,
  formatListeningDuration,
  formatChartListeningDuration,
} from './insights';

const now = new Date(2026, 6, 15, 12, 30);
const history: PlaybackHistoryEntry[] = [
  {
    id: 'play-1',
    trackId: 'track-1',
    startedAt: new Date(2026, 6, 15, 8).toISOString(),
    qualifiedAt: new Date(2026, 6, 15, 8, 3).toISOString(),
    listenedMs: 90_000,
    totalDurationMs: 120_000,
    completed: false,
    title: 'First song',
    artist: 'North Window',
    artistIds: ['artist-north'],
    album: 'Night Studies',
  },
  {
    id: 'play-2',
    trackId: 'track-2',
    startedAt: new Date(2026, 6, 14, 10).toISOString(),
    qualifiedAt: new Date(2026, 6, 14, 10, 4).toISOString(),
    listenedMs: 180_000,
    totalDurationMs: 240_000,
    completed: false,
    title: 'Second song',
    artist: 'North Window',
    artistIds: ['artist-north'],
    album: 'Night Studies',
  },
  {
    id: 'play-3',
    trackId: 'track-3',
    startedAt: new Date(2026, 5, 30, 10).toISOString(),
    qualifiedAt: new Date(2026, 5, 30, 10, 4).toISOString(),
    listenedMs: 240_000,
    totalDurationMs: 320_000,
    completed: true,
    title: 'Third song',
    artist: 'Amber Field',
    artistIds: ['artist-amber'],
    album: 'Open Sky',
  },
  {
    id: 'play-4',
    trackId: 'track-4',
    startedAt: new Date(2025, 11, 31, 22).toISOString(),
    qualifiedAt: new Date(2025, 11, 31, 22, 4).toISOString(),
    listenedMs: 300_000,
    totalDurationMs: 400_000,
    completed: true,
    title: 'Fourth song',
    artist: 'Unknown Artist',
    album: 'Unknown Album',
  },
];

const custom = { start: '2026-07-01', end: '2026-07-31' };

describe('listening insights aggregation', () => {
  it('calculates all four overview statistics from qualifying history', () => {
    const result = calculateListeningInsights(history, 'all', now, custom);
    expect(result).toMatchObject({
      listeningTimeMs: 810_000,
      tracksPlayed: 4,
      artistsPlayed: 2,
      albumsPlayed: 2,
      hasValidRange: true,
    });
  });

  it('builds chart buckets for both listening-time and track-count metrics', () => {
    const result = calculateListeningInsights(history, 'week', now, custom);
    const today = result.chartBuckets.find((bucket) => new Date(bucket.startMs).getDate() === 15);
    const yesterday = result.chartBuckets.find((bucket) => new Date(bucket.startMs).getDate() === 14);
    expect(today?.listeningMs).toBe(90_000);
    expect(today?.tracksPlayed).toBe(1);
    expect(yesterday?.listeningMs).toBe(180_000);
    expect(yesterday?.tracksPlayed).toBe(1);
    expect(result.chartBuckets).toHaveLength(7);
  });

  it('uses local calendar boundaries for Today, This Week, This Month and This Year', () => {
    expect(calculateListeningInsights(history, 'today', now, custom).tracksPlayed).toBe(1);
    expect(calculateListeningInsights(history, 'week', now, custom).tracksPlayed).toBe(2);
    expect(calculateListeningInsights(history, 'month', now, custom).tracksPlayed).toBe(2);
    expect(calculateListeningInsights(history, 'year', now, custom).tracksPlayed).toBe(3);
  });

  it('includes both endpoints of a custom range by treating the end date as inclusive', () => {
    const result = calculateListeningInsights(history, 'custom', now, {
      start: '2026-06-30',
      end: '2026-07-14',
    });
    expect(result.tracksPlayed).toBe(2);
    expect(result.listeningTimeMs).toBe(420_000);
  });

  it('rejects missing, malformed and reversed custom ranges', () => {
    for (const customRange of [
      { start: '', end: '2026-07-15' },
      { start: '2026-02-30', end: '2026-07-15' },
      { start: '2026-07-16', end: '2026-07-15' },
    ]) {
      const result = calculateListeningInsights(history, 'custom', now, customRange);
      expect(result.hasValidRange).toBe(false);
      expect(result.tracksPlayed).toBe(0);
      expect(result.chartBuckets).toHaveLength(0);
    }
  });

  it('returns a calm empty result for empty history and periods without plays', () => {
    expect(calculateListeningInsights([], 'all', now, custom).chartBuckets).toHaveLength(0);
    expect(calculateListeningInsights(history, 'today', new Date(2027, 1, 1), custom).tracksPlayed).toBe(0);
  });

  it('formats durations for the overview and chart', () => {
    expect(formatListeningDuration(0)).toBe('0m');
    expect(formatListeningDuration(5_400_000)).toBe('1h 30m');
    expect(formatListeningDuration(90_000_000)).toBe('1d 1h');
    expect(formatChartListeningDuration(90 * 60_000)).toBe('1.5h');
  });
});

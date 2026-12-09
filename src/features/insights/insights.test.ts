import { describe, expect, it } from 'vitest';
import type { LibraryTrack } from '../../types/library';
import type { PlaybackHistoryEntry } from '../../types/music';
import {
  buildMusicRankings,
  calculateListeningInsights,
  sortRankingItems,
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


function rankingEvent(
  id: string,
  trackId: string,
  artist: string,
  artistIds: string[],
  album: string,
  listenedMs: number,
  qualifiedAt = '2026-07-15T08:00:00.000Z',
): PlaybackHistoryEntry {
  return {
    id,
    trackId,
    startedAt: qualifiedAt,
    qualifiedAt,
    listenedMs,
    totalDurationMs: listenedMs * 1.2,
    completed: false,
    title: trackId,
    artist,
    artistIds,
    album,
  };
}

function rankingTrack(
  id: string,
  title: string,
  artist: string,
  artistId: string,
  album: string,
  albumId: string,
  artworkId?: string,
): LibraryTrack {
  return {
    id,
    uri: 'local-library://' + id,
    title,
    artistIds: [artistId],
    albumId,
    fingerprint: 'fingerprint-' + id,
    fileName: id + '.mp3',
    artist,
    album,
    albumArtist: 'Various Artists',
    format: 'mp3',
    fileSize: 1024,
    isFavourite: false,
    ...(artworkId ? { artworkId } : {}),
  };
}

describe('music ranking aggregation', () => {
  const libraryTracks = [
    rankingTrack('track-a', 'Daylight', 'North Window', 'artist-north', 'Signal Studies', 'album-signal', 'art-a'),
    rankingTrack('track-b', 'Rain Map', 'Amber Field', 'artist-amber', 'Signal Studies', 'album-signal', 'art-b'),
    rankingTrack('track-c', 'Quiet Room', 'Amber Field', 'artist-amber', 'After Hours', 'album-after', 'art-c'),
    rankingTrack('track-d', 'Long Form', 'Cobalt Lines', 'artist-cobalt', 'Longform', 'album-longform', 'art-d'),
  ];
  const rankingHistory = [
    rankingEvent('a-1', 'track-a', 'North Window', ['artist-north'], 'Signal Studies', 90_000),
    rankingEvent('a-2', 'track-a', 'North Window', ['artist-north'], 'Signal Studies', 100_000),
    rankingEvent('a-3', 'track-a', 'North Window', ['artist-north'], 'Signal Studies', 40_000),
    rankingEvent('b-1', 'track-b', 'Amber Field', ['artist-amber'], 'Signal Studies', 180_000),
    rankingEvent('c-1', 'track-c', 'Amber Field', ['artist-amber'], 'After Hours', 240_000),
    rankingEvent('d-1', 'track-d', 'Cobalt Lines', ['artist-cobalt'], 'Longform', 600_000),
  ];

  it('counts qualifying sessions and listening time across tracks for artists and albums', () => {
    const rankings = buildMusicRankings(rankingHistory, libraryTracks);
    expect(rankings.artists.find((item) => item.key === 'id:artist-north')).toMatchObject({
      title: 'North Window',
      playCount: 3,
      listeningMs: 230_000,
      subtitle: '1 track',
    });
    expect(rankings.artists.find((item) => item.key === 'id:artist-amber')).toMatchObject({
      title: 'Amber Field',
      playCount: 2,
      listeningMs: 420_000,
    });
    expect(rankings.albums.find((item) => item.key === 'id:album-signal')).toMatchObject({
      title: 'Signal Studies',
      playCount: 4,
      listeningMs: 410_000,
      artworkId: 'art-a',
    });
    expect(rankings.tracks.find((item) => item.key === 'track-a')).toMatchObject({
      title: 'Daylight',
      playCount: 3,
      listeningMs: 230_000,
      artworkId: 'art-a',
    });
  });

  it('switches independently between play-count and listening-time order', () => {
    const rankings = buildMusicRankings(rankingHistory, libraryTracks);
    expect(rankings.tracks[0]?.key).toBe('track-a');
    expect(sortRankingItems(rankings.tracks, 'time')[0]?.key).toBe('track-d');
    expect(sortRankingItems(rankings.artists, 'plays')[0]?.key).toBe('id:artist-north');
    expect(sortRankingItems(rankings.artists, 'time')[0]?.key).toBe('id:artist-cobalt');
    expect(sortRankingItems(rankings.albums, 'plays')[0]?.key).toBe('id:album-signal');
    expect(sortRankingItems(rankings.albums, 'time')[0]?.key).toBe('id:album-longform');
  });

  it('uses deterministic name and key tie-breakers for equal statistics', () => {
    const items = [
      { key: 'z-key', title: 'Zulu', subtitle: '', playCount: 2, listeningMs: 100_000 },
      { key: 'b-key', title: 'Beta', subtitle: '', playCount: 2, listeningMs: 100_000 },
      { key: 'a-key', title: 'Alpha', subtitle: '', playCount: 2, listeningMs: 100_000 },
    ];
    expect(sortRankingItems(items, 'plays').map((item) => item.title)).toEqual(['Alpha', 'Beta', 'Zulu']);
  });

  it('retains snapshot metadata and ranks a track after its library record is deleted', () => {
    const archived = rankingEvent(
      'archived-play',
      'deleted-track',
      'Archived Artist',
      ['archived-artist'],
      'Old Record',
      150_000,
    );
    const rankings = buildMusicRankings([archived], []);
    expect(rankings.tracks[0]).toMatchObject({
      title: 'deleted-track',
      subtitle: 'Archived Artist · Old Record',
      playCount: 1,
      listeningMs: 150_000,
    });
    expect(rankings.artists[0]).toMatchObject({
      title: 'Archived Artist',
      playCount: 1,
    });
    expect(rankings.albums[0]).toMatchObject({
      title: 'Old Record',
      playCount: 1,
    });
  });

  it('limits rankings to the same qualifying events selected by the dashboard date filter', () => {
    const yesterday = rankingEvent(
      'yesterday-play',
      'track-b',
      'Amber Field',
      ['artist-amber'],
      'Signal Studies',
      180_000,
      '2026-07-14T08:00:00.000Z',
    );
    const selected = calculateListeningInsights(
      [...rankingHistory, yesterday],
      'today',
      now,
      custom,
    );
    const rankings = buildMusicRankings(selected.filteredHistory, libraryTracks);
    expect(selected.filteredHistory).toHaveLength(6);
    expect(rankings.tracks.some((item) => item.key === 'track-b')).toBe(true);
    expect(rankings.tracks.find((item) => item.key === 'track-b')?.playCount).toBe(1);
  });

  it('skips unavailable artist and album labels without failing track rankings', () => {
    const incomplete: PlaybackHistoryEntry = {
      id: 'incomplete',
      trackId: 'track-without-tags',
      startedAt: '2026-07-15T08:00:00.000Z',
      qualifiedAt: '2026-07-15T08:00:00.000Z',
      listenedMs: 90_000,
      totalDurationMs: 100_000,
      completed: false,
    };
    const rankings = buildMusicRankings([incomplete], []);
    expect(rankings.tracks[0]?.title).toBe('Unknown Track');
    expect(rankings.artists).toHaveLength(0);
    expect(rankings.albums).toHaveLength(0);
  });
});

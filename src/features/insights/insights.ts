import type { LibraryTrack } from '../../types/library';
import type { PlaybackHistoryEntry } from '../../types/music';

export type InsightsDateRange = 'all' | 'today' | 'week' | 'month' | 'year' | 'custom';
export type InsightsMetric = 'time' | 'tracks';
export type RankingCategory = 'artists' | 'tracks' | 'albums';
export type RankingSort = 'plays' | 'time';

export interface CustomDateRange {
  start: string;
  end: string;
}

export interface ListeningChartBucket {
  key: string;
  label: string;
  startMs: number;
  endMs: number;
  listeningMs: number;
  tracksPlayed: number;
}

export interface ListeningInsights {
  listeningTimeMs: number;
  tracksPlayed: number;
  artistsPlayed: number;
  albumsPlayed: number;
  chartBuckets: ListeningChartBucket[];
  /** The exact qualifying records used by the overview and chart for this date range. */
  filteredHistory: PlaybackHistoryEntry[];
  hasValidRange: boolean;
}

export interface MusicRankingItem {
  key: string;
  title: string;
  subtitle: string;
  playCount: number;
  listeningMs: number;
  artworkId?: string;
}

export interface MusicRankings {
  artists: MusicRankingItem[];
  tracks: MusicRankingItem[];
  albums: MusicRankingItem[];
}

interface DateBounds {
  startMs: number;
  endMs: number;
  valid: boolean;
}

function localDayStart(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addLocalDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

function addLocalMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

function parseDateInput(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year!, month! - 1, day!);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month! - 1 ||
    date.getDate() !== day
  ) return null;
  return date;
}

export function toDateInputValue(date: Date): string {
  const year = date.getFullYear().toString().padStart(4, '0');
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const day = date.getDate().toString().padStart(2, '0');
  return year + '-' + month + '-' + day;
}

function resolveDateBounds(
  range: InsightsDateRange,
  now: Date,
  custom: CustomDateRange,
): DateBounds {
  if (range === 'all') {
    return { startMs: Number.NEGATIVE_INFINITY, endMs: Number.POSITIVE_INFINITY, valid: true };
  }

  if (range === 'custom') {
    const start = parseDateInput(custom.start);
    const end = parseDateInput(custom.end);
    if (!start || !end || end.getTime() < start.getTime()) {
      return { startMs: 0, endMs: 0, valid: false };
    }
    return {
      startMs: start.getTime(),
      endMs: addLocalDays(end, 1).getTime(),
      valid: true,
    };
  }

  const today = localDayStart(now);
  let start: Date;
  let end: Date;

  switch (range) {
    case 'today':
      start = today;
      end = addLocalDays(today, 1);
      break;
    case 'week': {
      const daysSinceMonday = (today.getDay() + 6) % 7;
      start = addLocalDays(today, -daysSinceMonday);
      end = addLocalDays(start, 7);
      break;
    }
    case 'month':
      start = new Date(now.getFullYear(), now.getMonth(), 1);
      end = addLocalMonths(start, 1);
      break;
    case 'year':
      start = new Date(now.getFullYear(), 0, 1);
      end = new Date(now.getFullYear() + 1, 0, 1);
      break;
    default:
      return { startMs: 0, endMs: 0, valid: false };
  }

  return { startMs: start.getTime(), endMs: end.getTime(), valid: true };
}

function monthLabel(date: Date): string {
  return date.toLocaleDateString(undefined, { month: 'short' });
}

function dayLabel(date: Date): string {
  return date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
}

function makeBucket(start: Date, end: Date, label: string): ListeningChartBucket {
  return {
    key: start.toISOString(),
    label,
    startMs: start.getTime(),
    endMs: end.getTime(),
    listeningMs: 0,
    tracksPlayed: 0,
  };
}

function makeDailyBuckets(start: Date, endExclusive: Date): ListeningChartBucket[] {
  const buckets: ListeningChartBucket[] = [];
  for (let cursor = localDayStart(start); cursor.getTime() < endExclusive.getTime(); cursor = addLocalDays(cursor, 1)) {
    const next = addLocalDays(cursor, 1);
    buckets.push(makeBucket(cursor, next, dayLabel(cursor)));
  }
  return buckets;
}

function makeWeeklyBuckets(start: Date, endExclusive: Date): ListeningChartBucket[] {
  const buckets: ListeningChartBucket[] = [];
  for (let cursor = localDayStart(start); cursor.getTime() < endExclusive.getTime(); cursor = addLocalDays(cursor, 7)) {
    const next = addLocalDays(cursor, 7);
    buckets.push(makeBucket(cursor, next.getTime() > endExclusive.getTime() ? endExclusive : next, dayLabel(cursor)));
  }
  return buckets;
}

function makeMonthlyBuckets(start: Date, endExclusive: Date): ListeningChartBucket[] {
  const buckets: ListeningChartBucket[] = [];
  let cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  while (cursor.getTime() < endExclusive.getTime()) {
    const next = addLocalMonths(cursor, 1);
    buckets.push(makeBucket(cursor, next, monthLabel(cursor)));
    cursor = next;
  }
  return buckets;
}

function makeYearlyBuckets(start: Date, endExclusive: Date): ListeningChartBucket[] {
  const buckets: ListeningChartBucket[] = [];
  let cursor = new Date(start.getFullYear(), 0, 1);
  while (cursor.getTime() < endExclusive.getTime()) {
    const next = new Date(cursor.getFullYear() + 1, 0, 1);
    buckets.push(makeBucket(cursor, next, cursor.getFullYear().toString()));
    cursor = next;
  }
  return buckets;
}

function makeHourlyBuckets(start: Date, endExclusive: Date): ListeningChartBucket[] {
  const buckets: ListeningChartBucket[] = [];
  const endMs = endExclusive.getTime();
  for (let cursorMs = start.getTime(); cursorMs < endMs; cursorMs += 3_600_000) {
    const bucketStart = new Date(cursorMs);
    const bucketEnd = new Date(Math.min(cursorMs + 3_600_000, endMs));
    const hour = bucketStart.getHours().toString().padStart(2, '0');
    buckets.push(makeBucket(bucketStart, bucketEnd, hour + ':00'));
  }
  return buckets;
}

function calendarDaySpan(start: Date, end: Date): number {
  const startUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const endUtc = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.floor((endUtc - startUtc) / 86_400_000) + 1;
}

function createChartBuckets(
  entries: PlaybackHistoryEntry[],
  range: InsightsDateRange,
  now: Date,
  custom: CustomDateRange,
  bounds: DateBounds,
): ListeningChartBucket[] {
  if (!bounds.valid) return [];

  if (range === 'today') return makeHourlyBuckets(new Date(bounds.startMs), new Date(bounds.endMs));
  if (range === 'week' || range === 'month') return makeDailyBuckets(
    new Date(bounds.startMs),
    new Date(bounds.endMs),
  );
  if (range === 'year') return makeMonthlyBuckets(
    new Date(bounds.startMs),
    new Date(bounds.endMs),
  );

  if (range === 'custom') {
    const start = parseDateInput(custom.start);
    const end = parseDateInput(custom.end);
    if (!start || !end) return [];
    const days = calendarDaySpan(start, end);
    if (days <= 45) return makeDailyBuckets(start, addLocalDays(end, 1));
    if (days <= 370) return makeWeeklyBuckets(start, addLocalDays(end, 1));
    return makeMonthlyBuckets(start, addLocalDays(end, 1));
  }

  if (entries.length === 0) return [];
  let earliestTime = Number.POSITIVE_INFINITY;
  let latestTime = now.getTime();
  for (const entry of entries) {
    const timestamp = Date.parse(entry.qualifiedAt ?? entry.startedAt);
    if (!Number.isFinite(timestamp)) continue;
    earliestTime = Math.min(earliestTime, timestamp);
    latestTime = Math.max(latestTime, timestamp);
  }
  if (!Number.isFinite(earliestTime)) return [];
  const earliest = new Date(earliestTime);
  const latest = new Date(latestTime);
  const monthSpan = (latest.getFullYear() - earliest.getFullYear()) * 12
    + latest.getMonth() - earliest.getMonth();
  const end = addLocalMonths(new Date(latest.getFullYear(), latest.getMonth(), 1), 1);
  return monthSpan > 36
    ? makeYearlyBuckets(earliest, end)
    : makeMonthlyBuckets(earliest, end);
}

function findChartBucket(
  buckets: ListeningChartBucket[],
  timestamp: number,
): ListeningChartBucket | undefined {
  let low = 0;
  let high = buckets.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const bucket = buckets[middle];
    if (!bucket) return undefined;
    if (timestamp < bucket.startMs) high = middle - 1;
    else if (timestamp >= bucket.endMs) low = middle + 1;
    else return bucket;
  }
  return undefined;
}

function normalise(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function hasKnownMetadata(value?: string): value is string {
  if (!value?.trim()) return false;
  const cleaned = normalise(value);
  return cleaned !== 'unknown' && cleaned !== 'unknown artist' && cleaned !== 'unknown album';
}

/** Pure aggregation over qualifying Phase 5.1 history records. */
export function calculateListeningInsights(
  history: readonly PlaybackHistoryEntry[],
  range: InsightsDateRange,
  now: Date,
  custom: CustomDateRange,
): ListeningInsights {
  const bounds = resolveDateBounds(range, now, custom);
  if (!bounds.valid) {
    return {
      listeningTimeMs: 0,
      tracksPlayed: 0,
      artistsPlayed: 0,
      albumsPlayed: 0,
      chartBuckets: [],
      filteredHistory: [],
      hasValidRange: false,
    };
  }

  const filtered = history.filter((entry) => {
    const timestamp = Date.parse(entry.qualifiedAt ?? entry.startedAt);
    return Number.isFinite(timestamp) && timestamp >= bounds.startMs && timestamp < bounds.endMs;
  });

  const artists = new Set<string>();
  const albums = new Set<string>();
  let listeningTimeMs = 0;

  for (const entry of filtered) {
    if (Number.isFinite(entry.listenedMs) && entry.listenedMs > 0) {
      listeningTimeMs += entry.listenedMs;
    }

    const artistIds = [...new Set((entry.artistIds ?? []).filter((id) => Boolean(id.trim())))];
    if (artistIds.length > 0) {
      artistIds.forEach((id) => artists.add('id:' + id));
    } else if (hasKnownMetadata(entry.artist)) {
      artists.add('name:' + normalise(entry.artist));
    }

    if (hasKnownMetadata(entry.album)) {
      const artistKey = artistIds.length > 0
        ? artistIds.sort().join('|')
        : hasKnownMetadata(entry.artist) ? normalise(entry.artist) : '';
      albums.add(artistKey + '::' + normalise(entry.album));
    }
  }

  const chartBuckets = createChartBuckets(filtered, range, now, custom, bounds);
  for (const entry of filtered) {
    const timestamp = Date.parse(entry.qualifiedAt ?? entry.startedAt);
    const bucket = findChartBucket(chartBuckets, timestamp);
    if (bucket) {
      bucket.tracksPlayed += 1;
      if (Number.isFinite(entry.listenedMs) && entry.listenedMs > 0) {
        bucket.listeningMs += entry.listenedMs;
      }
    }
  }

  return {
    listeningTimeMs,
    tracksPlayed: filtered.length,
    artistsPlayed: artists.size,
    albumsPlayed: albums.size,
    chartBuckets,
    filteredHistory: filtered,
    hasValidRange: true,
  };
}

function addRankingPlay(
  groups: Map<string, MusicRankingItem>,
  key: string,
  title: string,
  subtitle: string,
  entry: PlaybackHistoryEntry,
  artworkId?: string,
): void {
  let group = groups.get(key);
  if (!group) {
    group = { key, title, subtitle, playCount: 0, listeningMs: 0, ...(artworkId ? { artworkId } : {}) };
    groups.set(key, group);
  }
  group.playCount += 1;
  if (Number.isFinite(entry.listenedMs) && entry.listenedMs > 0) {
    group.listeningMs += entry.listenedMs;
  }
  if (!group.artworkId && artworkId) group.artworkId = artworkId;
  if (!group.subtitle && subtitle) group.subtitle = subtitle;
}

/**
 * Aggregates artist, track and album rankings from the already date-filtered
 * qualifying events. Current library rows enrich deleted-safe metadata snapshots;
 * the library is never treated as the source of play counts.
 */
export function buildMusicRankings(
  history: readonly PlaybackHistoryEntry[],
  libraryTracks: readonly LibraryTrack[],
): MusicRankings {
  const tracksById = new Map(libraryTracks.map((track) => [track.id, track]));
  const artistNamesById = new Map<string, string>();
  const albumDetailsById = new Map<string, { title: string; subtitle: string; artworkId?: string }>();
  const albumIdsByTitle = new Map<string, Set<string>>();
  const albumIdsByMetadata = new Map<string, string | null>();

  for (const track of libraryTracks) {
    const artistIds = [...new Set((track.artistIds ?? []).filter(Boolean))];
    if (hasKnownMetadata(track.artist)) {
      for (const artistId of artistIds) {
        if (!artistNamesById.has(artistId)) artistNamesById.set(artistId, track.artist);
      }
    }

    if (!track.albumId || !hasKnownMetadata(track.album)) continue;
    const albumTitle = track.album;
    const current = albumDetailsById.get(track.albumId);
    albumDetailsById.set(track.albumId, {
      title: hasKnownMetadata(current?.title) ? current.title : albumTitle,
      subtitle: hasKnownMetadata(current?.subtitle)
        ? current.subtitle
        : (hasKnownMetadata(track.albumArtist) ? track.albumArtist : hasKnownMetadata(track.artist) ? track.artist : ''),
      ...(current?.artworkId || track.artworkId ? { artworkId: current?.artworkId ?? track.artworkId } : {}),
    });

    const titleKey = normalise(albumTitle);
    const idsForTitle = albumIdsByTitle.get(titleKey) ?? new Set<string>();
    idsForTitle.add(track.albumId);
    albumIdsByTitle.set(titleKey, idsForTitle);

    const metadataKey = titleKey + '::' + artistIds.slice().sort().join('|');
    const mappedId = albumIdsByMetadata.get(metadataKey);
    if (mappedId === undefined) albumIdsByMetadata.set(metadataKey, track.albumId);
    else if (mappedId !== track.albumId) albumIdsByMetadata.set(metadataKey, null);
  }

  const artistGroups = new Map<string, MusicRankingItem>();
  const trackGroups = new Map<string, MusicRankingItem>();
  const albumGroups = new Map<string, MusicRankingItem>();
  const artistTrackIds = new Map<string, Set<string>>();

  for (const entry of history) {
    const currentTrack = tracksById.get(entry.trackId);
    const trackTitle = hasKnownMetadata(currentTrack?.title)
      ? currentTrack.title
      : hasKnownMetadata(entry.title) ? entry.title : 'Unknown Track';
    const trackArtist = hasKnownMetadata(currentTrack?.artist)
      ? currentTrack.artist
      : hasKnownMetadata(entry.artist) ? entry.artist : '';
    const trackAlbum = hasKnownMetadata(currentTrack?.album)
      ? currentTrack.album
      : hasKnownMetadata(entry.album) ? entry.album : '';
    const trackSubtitle = [trackArtist, trackAlbum].filter(Boolean).join(' · ') || 'Track details unavailable';
    const trackArtwork = currentTrack?.artworkId ?? entry.artworkId;
    addRankingPlay(trackGroups, entry.trackId, trackTitle, trackSubtitle, entry, trackArtwork);

    const artistIds = [...new Set(
      ((entry.artistIds?.length ? entry.artistIds : currentTrack?.artistIds) ?? []).filter((id) => Boolean(id.trim())),
    )];
    let attributedArtists = 0;
    for (const artistId of artistIds) {
      const artistName = artistNamesById.get(artistId)
        ?? (artistIds.length === 1
          ? (hasKnownMetadata(entry.artist) ? entry.artist : currentTrack?.artist)
          : undefined);
      if (!hasKnownMetadata(artistName)) continue;
      const artistKey = 'id:' + artistId;
      addRankingPlay(artistGroups, artistKey, artistName, 'Artist', entry, trackArtwork);
      const artistTracks = artistTrackIds.get(artistKey) ?? new Set<string>();
      artistTracks.add(entry.trackId);
      artistTrackIds.set(artistKey, artistTracks);
      attributedArtists += 1;
    }

    if (attributedArtists === 0) {
      const fallbackArtist = hasKnownMetadata(entry.artist) ? entry.artist : currentTrack?.artist;
      if (hasKnownMetadata(fallbackArtist)) {
        const artistKey = 'name:' + normalise(fallbackArtist);
        addRankingPlay(artistGroups, artistKey, fallbackArtist, 'Artist', entry, trackArtwork);
        const artistTracks = artistTrackIds.get(artistKey) ?? new Set<string>();
        artistTracks.add(entry.trackId);
        artistTrackIds.set(artistKey, artistTracks);
      }
    }

    if (!hasKnownMetadata(trackAlbum)) continue;
    const artistSignature = artistIds.length > 0
      ? artistIds.slice().sort().join('|')
      : normalise(trackArtist);
    const albumMetadataKey = normalise(trackAlbum) + '::' + artistSignature;
    const inferredAlbumId = albumIdsByMetadata.get(albumMetadataKey)
      ?? (albumIdsByTitle.get(normalise(trackAlbum))?.size === 1
        ? [...(albumIdsByTitle.get(normalise(trackAlbum)) ?? [])][0]
        : undefined);
    const albumId = currentTrack?.albumId ?? inferredAlbumId;
    const albumKey = albumId
      ? 'id:' + albumId
      : 'fallback:' + normalise(trackAlbum) + '::' + artistSignature;
    const albumDetails = albumId ? albumDetailsById.get(albumId) : undefined;
    const albumArtist = hasKnownMetadata(currentTrack?.albumArtist)
      ? currentTrack.albumArtist
      : hasKnownMetadata(albumDetails?.subtitle) ? albumDetails.subtitle : trackArtist;
    addRankingPlay(
      albumGroups,
      albumKey,
      trackAlbum,
      hasKnownMetadata(albumArtist) ? albumArtist : 'Album',
      entry,
      currentTrack?.artworkId ?? albumDetails?.artworkId ?? entry.artworkId,
    );
  }

  for (const [artistKey, item] of artistGroups) {
    const uniqueTracks = artistTrackIds.get(artistKey)?.size ?? 0;
    item.subtitle = uniqueTracks + (uniqueTracks === 1 ? ' track' : ' tracks');
  }

  return {
    artists: sortRankingItems([...artistGroups.values()], 'plays'),
    tracks: sortRankingItems([...trackGroups.values()], 'plays'),
    albums: sortRankingItems([...albumGroups.values()], 'plays'),
  };
}

/** Stable deterministic ordering; secondary stats and then names break exact ties. */
export function sortRankingItems(
  items: readonly MusicRankingItem[],
  sort: RankingSort,
): MusicRankingItem[] {
  return [...items].sort((first, second) => {
    const primary = sort === 'plays'
      ? second.playCount - first.playCount
      : second.listeningMs - first.listeningMs;
    if (primary !== 0) return primary;
    const secondary = sort === 'plays'
      ? second.listeningMs - first.listeningMs
      : second.playCount - first.playCount;
    if (secondary !== 0) return secondary;
    const titleOrder = normalise(first.title).localeCompare(normalise(second.title));
    return titleOrder || first.key.localeCompare(second.key);
  });
}

export function formatListeningDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return '0m';
  const totalMinutes = Math.floor(durationMs / 60_000);
  const days = Math.floor(totalMinutes / 1_440);
  const hours = Math.floor((totalMinutes % 1_440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return days + 'd ' + hours + 'h';
  if (hours > 0) return hours + 'h ' + minutes + 'm';
  return minutes + 'm';
}

export function formatChartListeningDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return '0m';
  const minutes = Math.round(durationMs / 60_000);
  if (minutes < 60) return minutes + 'm';
  const hours = minutes / 60;
  return Number.isInteger(hours) ? hours + 'h' : hours.toFixed(1) + 'h';
}

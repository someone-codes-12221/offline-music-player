import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  LibraryAlbum,
  LibraryArtist,
  LibraryFolder,
  LibraryPreferences,
  LibrarySnapshot,
  LibraryTrack,
  StoredArtwork,
  StoredAudioSource,
} from '../../types/library';
import type {
  PersistedPlaybackState,
  PlaybackHistoryEntry,
  PlaybackOptions,
  Playlist,
  TrackResumePosition,
} from '../../types/music';

interface LibraryDatabase extends DBSchema {
  tracks: {
    key: string;
    value: LibraryTrack;
    indexes: {
      'by-fingerprint': string;
      'by-source': string;
      'by-folder': string;
    };
  };
  albums: { key: string; value: LibraryAlbum };
  artists: { key: string; value: LibraryArtist };
  folders: { key: string; value: LibraryFolder };
  files: { key: string; value: StoredAudioSource };
  artwork: { key: string; value: StoredArtwork };
  preferences: { key: string; value: LibraryPreferences };
  playback: { key: string; value: PersistedPlaybackState };
  history: {
    key: string;
    value: PlaybackHistoryEntry;
    indexes: { 'by-track': string; 'by-started-at': string };
  };
  resume: { key: string; value: TrackResumePosition };
  playbackOptions: { key: string; value: PlaybackOptions };
}

const DATABASE_NAME = 'local-audio-library';
// Keep v4 to avoid downgrading databases opened by the reverted Phase 4 build.
// Its legacy experience stores, if present, are intentionally left untouched and unused.
const DATABASE_VERSION = 4;

const DEFAULT_PREFERENCES: LibraryPreferences = {
  id: 'library',
  excludedTrackIds: [],
  excludedFileKeys: [],
  favouriteAlbumIds: [],
  favouriteArtistIds: [],
  recentSearches: [],
  playlists: [],
};

export const DEFAULT_PLAYBACK_OPTIONS: PlaybackOptions = {
  id: 'playback-options',
  resumePositionEnabled: true,
  crossfadeEnabled: false,
  crossfadeDurationSeconds: 4,
  gaplessEnabled: false,
  equalizerEnabled: false,
  equalizerPreset: 'flat',
  equalizerBands: [0, 0, 0, 0, 0],
};

let databasePromise: Promise<IDBPDatabase<LibraryDatabase>> | undefined;
let historyQualificationMigrationPromise: Promise<void> | undefined;

export function openLibraryDatabase(): Promise<IDBPDatabase<LibraryDatabase>> {
  if (!databasePromise) {
    databasePromise = openDB<LibraryDatabase>(DATABASE_NAME, DATABASE_VERSION, {
      upgrade(database, _oldVersion, _newVersion, transaction) {
        const tracks = database.objectStoreNames.contains('tracks')
          ? transaction.objectStore('tracks')
          : database.createObjectStore('tracks', { keyPath: 'id' });
        if (!tracks.indexNames.contains('by-fingerprint')) tracks.createIndex('by-fingerprint', 'fingerprint');
        if (!tracks.indexNames.contains('by-source')) tracks.createIndex('by-source', 'sourceKey');
        if (!tracks.indexNames.contains('by-folder')) tracks.createIndex('by-folder', 'folderId');
        if (!database.objectStoreNames.contains('albums')) database.createObjectStore('albums', { keyPath: 'id' });
        if (!database.objectStoreNames.contains('artists')) database.createObjectStore('artists', { keyPath: 'id' });
        if (!database.objectStoreNames.contains('folders')) database.createObjectStore('folders', { keyPath: 'id' });
        if (!database.objectStoreNames.contains('files')) database.createObjectStore('files', { keyPath: 'id' });
        if (!database.objectStoreNames.contains('artwork')) database.createObjectStore('artwork', { keyPath: 'id' });
        if (!database.objectStoreNames.contains('preferences')) database.createObjectStore('preferences', { keyPath: 'id' });
        if (!database.objectStoreNames.contains('playback')) database.createObjectStore('playback', { keyPath: 'id' });
        if (!database.objectStoreNames.contains('history')) {
          const history = database.createObjectStore('history', { keyPath: 'id' });
          history.createIndex('by-track', 'trackId');
          history.createIndex('by-started-at', 'startedAt');
        }
        if (!database.objectStoreNames.contains('resume')) database.createObjectStore('resume', { keyPath: 'trackId' });
        if (!database.objectStoreNames.contains('playbackOptions')) database.createObjectStore('playbackOptions', { keyPath: 'id' });
      },
    }).catch((error: unknown) => {
      databasePromise = undefined;
      throw error;
    });
  }
  return databasePromise;
}

export async function resetDatabaseConnectionForTests(): Promise<void> {
  const current = databasePromise;
  databasePromise = undefined;
  historyQualificationMigrationPromise = undefined;
  if (current) { try { (await current).close(); } catch { /* The database may not have opened. */ } }
}

export async function getPreferences(): Promise<LibraryPreferences> {
  const database = await openLibraryDatabase();
  const stored = await database.get('preferences', 'library');
  if (!stored) return { ...DEFAULT_PREFERENCES, playlists: [] };
  return {
    ...DEFAULT_PREFERENCES,
    ...stored,
    playlists: Array.isArray(stored.playlists) ? stored.playlists : [],
  };
}

export async function savePreferences(preferences: LibraryPreferences): Promise<void> {
  const database = await openLibraryDatabase();
  const normalized: LibraryPreferences = {
    ...preferences,
    excludedTrackIds: [...new Set(preferences.excludedTrackIds)],
    excludedFileKeys: [...new Set(preferences.excludedFileKeys)],
    favouriteAlbumIds: [...new Set(preferences.favouriteAlbumIds)],
    favouriteArtistIds: [...new Set(preferences.favouriteArtistIds)],
    recentSearches: [...new Set(preferences.recentSearches)],
    playlists: (preferences.playlists ?? []).map((playlist) => ({
      ...playlist,
      trackIds: [...new Set(playlist.trackIds)],
    })),
  };
  await database.put('preferences', normalized);
}

export async function getFolders(): Promise<LibraryFolder[]> {
  const database = await openLibraryDatabase();
  return database.getAll('folders');
}

export async function saveFolder(folder: LibraryFolder): Promise<void> {
  const database = await openLibraryDatabase();
  await database.put('folders', folder);
}

export async function removeFolder(id: string): Promise<void> {
  const database = await openLibraryDatabase();
  await database.delete('folders', id);
}

export async function saveTrackAndSource(track: LibraryTrack, source: StoredAudioSource): Promise<void> {
  const database = await openLibraryDatabase();
  const transaction = database.transaction(['tracks', 'files'], 'readwrite');
  await Promise.all([
    transaction.objectStore('tracks').put(track),
    transaction.objectStore('files').put(source),
    transaction.done,
  ]);
}

export async function saveTrack(track: LibraryTrack): Promise<void> {
  const database = await openLibraryDatabase();
  await database.put('tracks', track);
}

export async function getTrackRecord(id: string): Promise<LibraryTrack | undefined> {
  const database = await openLibraryDatabase();
  return database.get('tracks', id);
}

export async function getStoredAudioSources(): Promise<StoredAudioSource[]> {
  const database = await openLibraryDatabase();
  return database.getAll('files');
}

export async function getTrackBySource(sourceKey: string): Promise<LibraryTrack | undefined> {
  const database = await openLibraryDatabase();
  return database.getFromIndex('tracks', 'by-source', sourceKey);
}

export async function getTrackByFingerprint(fingerprint: string): Promise<LibraryTrack | undefined> {
  const database = await openLibraryDatabase();
  return database.getFromIndex('tracks', 'by-fingerprint', fingerprint);
}

export async function getStoredAudioSource(id: string): Promise<StoredAudioSource | undefined> {
  const database = await openLibraryDatabase();
  return database.get('files', id);
}

export async function saveArtwork(artwork: StoredArtwork): Promise<void> {
  const database = await openLibraryDatabase();
  if (!(await database.get('artwork', artwork.id))) await database.put('artwork', artwork);
}

export async function getArtwork(id: string): Promise<StoredArtwork | undefined> {
  const database = await openLibraryDatabase();
  return database.get('artwork', id);
}

function stableId(prefix: string, value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return prefix + '-' + (hash >>> 0).toString(16);
}

export async function rebuildCollections(): Promise<void> {
  const database = await openLibraryDatabase();
  const [tracks, preferences] = await Promise.all([
    database.getAll('tracks'),
    getPreferences(),
  ]);
  const albums = new Map<string, LibraryAlbum>();
  const artists = new Map<string, LibraryArtist>();
  const updatedTracks: LibraryTrack[] = [];

  for (const sourceTrack of tracks) {
    const artistName = sourceTrack.artist || 'Unknown Artist';
    const artistId = stableId('artist', artistName.trim().toLowerCase());
    const albumArtist = sourceTrack.albumArtist || artistName;
    const albumId = stableId('album', albumArtist.trim().toLowerCase() + '|' + (sourceTrack.album || 'Unknown Album').trim().toLowerCase());
    const track: LibraryTrack = { ...sourceTrack, artistIds: [artistId], albumId };

    updatedTracks.push(track);
    const artist = artists.get(artistId) ?? {
      id: artistId,
      name: artistName,
      albumIds: [],
      trackIds: [],
      isFavourite: preferences.favouriteArtistIds.includes(artistId),
    };
    if (!artist.trackIds.includes(track.id)) artist.trackIds.push(track.id);
    if (!artist.albumIds.includes(albumId)) artist.albumIds.push(albumId);
    artists.set(artistId, artist);

    const album = albums.get(albumId) ?? {
      id: albumId,
      title: track.album || 'Unknown Album',
      artistIds: [artistId],
      artistName: albumArtist,
      trackIds: [],
      trackCount: 0,
      year: track.year,
      artworkUri: undefined,
      artworkId: track.artworkId,
      isFavourite: preferences.favouriteAlbumIds.includes(albumId),
    };
    if (!album.trackIds.includes(track.id)) album.trackIds.push(track.id);
    album.trackCount = album.trackIds.length;
    if (!album.artworkId && track.artworkId) album.artworkId = track.artworkId;
    if (!album.year && track.year) album.year = track.year;
    albums.set(albumId, album);
  }

  const transaction = database.transaction(['tracks', 'albums', 'artists'], 'readwrite');
  const trackStore = transaction.objectStore('tracks');
  const albumStore = transaction.objectStore('albums');
  const artistStore = transaction.objectStore('artists');
  await Promise.all([
    ...updatedTracks.map((track) => trackStore.put(track)),
    albumStore.clear(),
    artistStore.clear(),
    transaction.done,
  ]);
  const saveTransaction = database.transaction(['albums', 'artists'], 'readwrite');
  await Promise.all([
    ...Array.from(albums.values(), (album) => saveTransaction.objectStore('albums').put(album)),
    ...Array.from(artists.values(), (artist) => saveTransaction.objectStore('artists').put(artist)),
    saveTransaction.done,
  ]);
}

export async function loadLibrarySnapshot(): Promise<LibrarySnapshot> {
  const database = await openLibraryDatabase();
  await ensureQualifyingPlaybackStats(database);
  const [allTracks, albums, artists, folders, preferences] = await Promise.all([
    database.getAll('tracks'),
    database.getAll('albums'),
    database.getAll('artists'),
    database.getAll('folders'),
    getPreferences(),
  ]);
  const excludedFolders = new Set(folders.filter((folder) => folder.excluded).map((folder) => folder.id));
  const excludedTracks = new Set(preferences.excludedTrackIds);
  const tracks = allTracks.filter((track) => !excludedTracks.has(track.id) && (!track.folderId || !excludedFolders.has(track.folderId)));
  const visibleIds = new Set(tracks.map((track) => track.id));
  const visibleAlbums = albums
    .map((album) => ({ ...album, trackIds: album.trackIds.filter((id) => visibleIds.has(id)), trackCount: album.trackIds.filter((id) => visibleIds.has(id)).length }))
    .filter((album) => album.trackCount > 0);
  const visibleArtistIds = new Set(tracks.flatMap((track) => track.artistIds));
  const visibleArtists = artists
    .map((artist) => ({ ...artist, trackIds: artist.trackIds.filter((id) => visibleIds.has(id)), albumIds: artist.albumIds.filter((id) => visibleAlbums.some((album) => album.id === id)) }))
    .filter((artist) => visibleArtistIds.has(artist.id));

  const playlists = (preferences.playlists ?? []).map((playlist) => ({
    ...playlist,
    trackIds: playlist.trackIds.filter((id) => visibleIds.has(id)),
  }));

  return { tracks, albums: visibleAlbums, artists: visibleArtists, playlists, folders, preferences };
}

function createPlaylistId(): string {
  return globalThis.crypto?.randomUUID?.() ??
    'playlist-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
}

export async function getPlaylists(): Promise<Playlist[]> {
  const preferences = await getPreferences();
  return preferences.playlists ?? [];
}

export async function createPlaylist(name: string, trackIds: string[] = []): Promise<Playlist> {
  const trimmed = name.trim() || 'Untitled Playlist';
  const now = new Date().toISOString();
  const playlist: Playlist = {
    id: createPlaylistId(),
    name: trimmed,
    trackIds: [...new Set(trackIds)],
    createdAt: now,
    updatedAt: now,
  };
  const preferences = await getPreferences();
  preferences.playlists = [playlist, ...(preferences.playlists ?? [])];
  await savePreferences(preferences);
  return playlist;
}

export async function renamePlaylist(playlistId: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  const preferences = await getPreferences();
  preferences.playlists = (preferences.playlists ?? []).map((item) =>
    item.id === playlistId ? { ...item, name: trimmed, updatedAt: new Date().toISOString() } : item,
  );
  await savePreferences(preferences);
}

export async function deletePlaylist(playlistId: string): Promise<void> {
  const preferences = await getPreferences();
  preferences.playlists = (preferences.playlists ?? []).filter((item) => item.id !== playlistId);
  await savePreferences(preferences);
}

export async function addTrackToPlaylist(playlistId: string, trackId: string): Promise<void> {
  const preferences = await getPreferences();
  preferences.playlists = (preferences.playlists ?? []).map((item) => {
    if (item.id !== playlistId) return item;
    if (item.trackIds.includes(trackId)) return item;
    return {
      ...item,
      trackIds: [...item.trackIds, trackId],
      updatedAt: new Date().toISOString(),
    };
  });
  await savePreferences(preferences);
}

export async function removeTrackFromPlaylist(playlistId: string, trackId: string): Promise<void> {
  const preferences = await getPreferences();
  preferences.playlists = (preferences.playlists ?? []).map((item) => {
    if (item.id !== playlistId) return item;
    return {
      ...item,
      trackIds: item.trackIds.filter((id) => id !== trackId),
      updatedAt: new Date().toISOString(),
    };
  });
  await savePreferences(preferences);
}

export async function moveTrackInPlaylist(playlistId: string, trackId: string, direction: 'up' | 'down'): Promise<void> {
  const preferences = await getPreferences();
  preferences.playlists = (preferences.playlists ?? []).map((item) => {
    if (item.id !== playlistId) return item;
    const index = item.trackIds.indexOf(trackId);
    const target = direction === 'up' ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= item.trackIds.length) return item;
    const next = [...item.trackIds];
    const [moved] = next.splice(index, 1);
    if (moved) next.splice(target, 0, moved);
    return { ...item, trackIds: next, updatedAt: new Date().toISOString() };
  });
  await savePreferences(preferences);
}

export async function setTrackFavourite(trackId: string, isFavourite: boolean): Promise<void> {
  const database = await openLibraryDatabase();
  const track = await database.get('tracks', trackId);
  if (!track) return;
  track.isFavourite = isFavourite;
  await database.put('tracks', track);
}

export async function setAlbumFavourite(albumId: string, isFavourite: boolean): Promise<void> {
  const preferences = await getPreferences();
  preferences.favouriteAlbumIds = isFavourite
    ? [...new Set([...preferences.favouriteAlbumIds, albumId])]
    : preferences.favouriteAlbumIds.filter((id) => id !== albumId);
  await savePreferences(preferences);
  await rebuildCollections();
}

export async function setArtistFavourite(artistId: string, isFavourite: boolean): Promise<void> {
  const preferences = await getPreferences();
  preferences.favouriteArtistIds = isFavourite
    ? [...new Set([...preferences.favouriteArtistIds, artistId])]
    : preferences.favouriteArtistIds.filter((id) => id !== artistId);
  await savePreferences(preferences);
  await rebuildCollections();
}

export async function excludeTrack(trackId: string, excluded: boolean): Promise<void> {
  const database = await openLibraryDatabase();
  const track = await database.get('tracks', trackId);
  const preferences = await getPreferences();
  preferences.excludedTrackIds = excluded
    ? [...new Set([...preferences.excludedTrackIds, trackId])]
    : preferences.excludedTrackIds.filter((id) => id !== trackId);
  if (track?.sourceKey) {
    preferences.excludedFileKeys = excluded
      ? [...new Set([...preferences.excludedFileKeys, track.sourceKey])]
      : preferences.excludedFileKeys.filter((key) => key !== track.sourceKey);
  }
  await savePreferences(preferences);
}

export async function excludeFileKey(fileKey: string, excluded: boolean): Promise<void> {
  const preferences = await getPreferences();
  preferences.excludedFileKeys = excluded
    ? [...new Set([...preferences.excludedFileKeys, fileKey])]
    : preferences.excludedFileKeys.filter((key) => key !== fileKey);
  await savePreferences(preferences);
}

export async function toggleFolderExcluded(id: string, excluded: boolean): Promise<void> {
  const database = await openLibraryDatabase();
  const folder = await database.get('folders', id);
  if (!folder) return;
  folder.excluded = excluded;
  await database.put('folders', folder);
}

export async function updateFolderScan(id: string, scannedAt: string, error?: string): Promise<void> {
  const database = await openLibraryDatabase();
  const folder = await database.get('folders', id);
  if (!folder) return;
  folder.lastScannedAt = scannedAt;
  folder.lastError = error;
  await database.put('folders', folder);
}

export async function saveRecentSearch(query: string): Promise<void> {
  const value = query.trim();
  if (!value) return;
  const preferences = await getPreferences();
  preferences.recentSearches = [value, ...preferences.recentSearches.filter((item) => item.toLowerCase() !== value.toLowerCase())].slice(0, 6);
  await savePreferences(preferences);
}

export async function loadAllForSearch(): Promise<{ tracks: LibraryTrack[]; albums: LibraryAlbum[]; artists: LibraryArtist[] }> {
  const snapshot = await loadLibrarySnapshot();
  return { tracks: snapshot.tracks, albums: snapshot.albums, artists: snapshot.artists };
}

export async function savePlaybackState(state: Omit<PersistedPlaybackState, 'id' | 'updatedAt'>): Promise<void> {
  const database = await openLibraryDatabase();
  await database.put('playback', { ...state, id: 'current', updatedAt: new Date().toISOString() });
}

export async function getPlaybackState(): Promise<PersistedPlaybackState | undefined> {
  const database = await openLibraryDatabase();
  return database.get('playback', 'current');
}

export async function getPlaybackOptions(): Promise<PlaybackOptions> {
  const database = await openLibraryDatabase();
  const stored = await database.get('playbackOptions', 'playback-options');
  if (!stored) return { ...DEFAULT_PLAYBACK_OPTIONS };
  return {
    ...DEFAULT_PLAYBACK_OPTIONS,
    ...stored,
    equalizerBands: Array.isArray(stored.equalizerBands) && stored.equalizerBands.length === 5
      ? stored.equalizerBands
      : [...(DEFAULT_PLAYBACK_OPTIONS.equalizerBands ?? [0, 0, 0, 0, 0])],
  };
}

export async function savePlaybackOptions(options: PlaybackOptions): Promise<void> {
  const database = await openLibraryDatabase();
  const bands = Array.isArray(options.equalizerBands) && options.equalizerBands.length === 5
    ? options.equalizerBands.map((gain) => Math.max(-12, Math.min(12, Number.isFinite(gain) ? gain : 0))) as [number, number, number, number, number]
    : [0, 0, 0, 0, 0] as [number, number, number, number, number];
  await database.put('playbackOptions', {
    ...DEFAULT_PLAYBACK_OPTIONS,
    ...options,
    id: 'playback-options',
    crossfadeEnabled: Boolean(options.crossfadeEnabled),
    crossfadeDurationSeconds: Math.max(1, Math.min(12, Number(options.crossfadeDurationSeconds) || 4)),
    equalizerEnabled: Boolean(options.equalizerEnabled),
    equalizerPreset: options.equalizerPreset ?? 'flat',
    equalizerBands: bands,
  });
}

export async function saveTrackResumePosition(trackId: string, positionMs: number): Promise<void> {
  const database = await openLibraryDatabase();
  if (!Number.isFinite(positionMs) || positionMs < 0) return;
  await database.put('resume', { trackId, positionMs, updatedAt: new Date().toISOString() });
}

export async function getTrackResumePosition(trackId: string): Promise<TrackResumePosition | undefined> {
  const database = await openLibraryDatabase();
  return database.get('resume', trackId);
}

export async function getAllTrackResumePositions(): Promise<TrackResumePosition[]> {
  const database = await openLibraryDatabase();
  return database.getAll('resume');
}

function isQualifyingHistoryEntry(entry: PlaybackHistoryEntry): boolean {
  return Boolean(
    entry.qualifiedAt &&
    Number.isFinite(entry.totalDurationMs) &&
    (entry.totalDurationMs ?? 0) > 0 &&
    Number.isFinite(entry.listenedMs) &&
    entry.listenedMs >= (entry.totalDurationMs ?? Number.POSITIVE_INFINITY) * 0.75,
  );
}

async function migrateQualifyingPlaybackStats(database: IDBPDatabase<LibraryDatabase>): Promise<void> {
  // Check the persisted marker before opening a transaction over the full history.
  // Later app launches should not scan the indefinitely growing event store.
  const storedPreferences = await database.get('preferences', 'library');
  const preferences = storedPreferences ?? { ...DEFAULT_PREFERENCES };
  if ((preferences.listeningHistoryVersion ?? 0) >= 1) return;

  const transaction = database.transaction(['tracks', 'history', 'preferences'], 'readwrite');
  const trackStore = transaction.objectStore('tracks');
  const historyStore = transaction.objectStore('history');
  const preferencesStore = transaction.objectStore('preferences');
  const [tracks, history] = await Promise.all([
    trackStore.getAll(),
    historyStore.getAll(),
  ]);

  const stats = new Map<string, { playCount: number; lastPlayedAt?: string }>();
  for (const entry of history) {
    if (!isQualifyingHistoryEntry(entry)) continue;
    const stat = stats.get(entry.trackId) ?? { playCount: 0 };
    stat.playCount += 1;
    if (entry.qualifiedAt && entry.qualifiedAt > (stat.lastPlayedAt ?? '')) {
      stat.lastPlayedAt = entry.qualifiedAt;
    }
    stats.set(entry.trackId, stat);
  }

  await Promise.all([
    ...tracks.map((track) => {
      const stat = stats.get(track.id);
      track.playCount = stat?.playCount ?? 0;
      if (stat?.lastPlayedAt) track.lastPlayedAt = stat.lastPlayedAt;
      else delete track.lastPlayedAt;
      return trackStore.put(track);
    }),
    preferencesStore.put({ ...preferences, listeningHistoryVersion: 1 }),
  ]);
  await transaction.done;
}

async function ensureQualifyingPlaybackStats(database: IDBPDatabase<LibraryDatabase>): Promise<void> {
  if (!historyQualificationMigrationPromise) {
    historyQualificationMigrationPromise = migrateQualifyingPlaybackStats(database).catch((error: unknown) => {
      historyQualificationMigrationPromise = undefined;
      throw error;
    });
  }
  await historyQualificationMigrationPromise;
}


/**
 * Inserts one qualifying session and updates the track's qualifying play count
 * in the same transaction. The session ID is stable for the lifetime of one
 * playback session, so a repeated threshold event cannot create a second play.
 */
export async function recordQualifiedListeningHistory(entry: PlaybackHistoryEntry): Promise<void> {
  if (!isQualifyingHistoryEntry(entry)) return;

  const database = await openLibraryDatabase();
  await ensureQualifyingPlaybackStats(database);
  const transaction = database.transaction(['tracks', 'history'], 'readwrite');
  const trackStore = transaction.objectStore('tracks');
  const historyStore = transaction.objectStore('history');
  const existing = await historyStore.get(entry.id);

  if (existing) {
    await transaction.done;
    return;
  }

  await historyStore.add({
    ...entry,
    ...(entry.artistIds ? { artistIds: [...entry.artistIds] } : {}),
    completed: Boolean(entry.completed),
  });

  const track = await trackStore.get(entry.trackId);
  if (track) {
    track.playCount = (track.playCount ?? 0) + 1;
    const qualifiedAt = entry.qualifiedAt;
    if (qualifiedAt && (!track.lastPlayedAt || qualifiedAt > track.lastPlayedAt)) {
      track.lastPlayedAt = qualifiedAt;
    }
    await trackStore.put(track);
  }

  await transaction.done;
}

export async function updateListeningHistory(id: string, listenedMs: number, completed: boolean): Promise<void> {
  const database = await openLibraryDatabase();
  const entry = await database.get('history', id);
  if (!entry || !isQualifyingHistoryEntry(entry)) return;
  entry.listenedMs = Math.max(entry.listenedMs, listenedMs);
  entry.completed = entry.completed || completed;
  await database.put('history', entry);
}

export async function getListeningHistory(limit = 100): Promise<PlaybackHistoryEntry[]> {
  const database = await openLibraryDatabase();
  const entries = await database.getAll('history');
  return entries
    .filter(isQualifyingHistoryEntry)
    .sort((a, b) => (b.qualifiedAt ?? b.startedAt).localeCompare(a.qualifiedAt ?? a.startedAt))
    .slice(0, Math.max(0, limit));
}

/**
 * Returns every qualifying session for all-time local analytics.
 * Unlike the compact history-list query, this deliberately has no row limit.
 */
export async function getAllQualifyingListeningHistory(): Promise<PlaybackHistoryEntry[]> {
  const database = await openLibraryDatabase();
  const entries = await database.getAll('history');
  return entries.filter(isQualifyingHistoryEntry);
}

export async function getTrackPlaybackStats(): Promise<Map<string, { playCount: number; lastPlayedAt?: string }>> {
  const database = await openLibraryDatabase();
  await ensureQualifyingPlaybackStats(database);
  const tracks = await database.getAll('tracks');
  const stats = new Map<string, { playCount: number; lastPlayedAt?: string }>();
  for (const track of tracks) {
    stats.set(track.id, {
      playCount: track.playCount ?? 0,
      ...(track.lastPlayedAt ? { lastPlayedAt: track.lastPlayedAt } : {}),
    });
  }
  return stats;
}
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
  PlaybackHistoryEntry,
  PlaybackSessionRecord,
} from '../../types/library';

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
  playback: { key: string; value: PlaybackSessionRecord };
  history: {
    key: string;
    value: PlaybackHistoryEntry;
    indexes: { 'by-track': string; 'by-started-at': string };
  };
}

const DATABASE_NAME = 'local-audio-library';
const DATABASE_VERSION = 3;

const DEFAULT_PREFERENCES: LibraryPreferences = {
  id: 'library',
  excludedTrackIds: [],
  excludedFileKeys: [],
  favouriteAlbumIds: [],
  favouriteArtistIds: [],
  recentSearches: [],
};

let databasePromise: Promise<IDBPDatabase<LibraryDatabase>> | undefined;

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
  if (current) { try { (await current).close(); } catch { /* The database may not have opened. */ } }
}

export async function getPreferences(): Promise<LibraryPreferences> {
  const database = await openLibraryDatabase();
  return (await database.get('preferences', 'library')) ?? { ...DEFAULT_PREFERENCES };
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


export async function getPlaybackSession(): Promise<PlaybackSessionRecord | undefined> {
  const database = await openLibraryDatabase();
  return database.get('playback', 'session');
}

export async function savePlaybackSession(record: PlaybackSessionRecord): Promise<void> {
  const database = await openLibraryDatabase();
  await database.put('playback', { ...record, updatedAt: new Date().toISOString() });
}

export async function savePlaybackHistoryEntry(entry: PlaybackHistoryEntry): Promise<void> {
  const database = await openLibraryDatabase();
  await database.put('history', entry);
}

export async function getPlaybackHistory(trackId?: string): Promise<PlaybackHistoryEntry[]> {
  const database = await openLibraryDatabase();
  const entries = trackId
    ? await database.getAllFromIndex('history', 'by-track', trackId)
    : await database.getAll('history');
  return entries.sort((first, second) => second.startedAt.localeCompare(first.startedAt));
}

export async function updateTrackPlaybackStats(
  trackId: string,
  lastPlayedAt: string,
  incrementPlayCount = false,
): Promise<void> {
  const database = await openLibraryDatabase();
  const track = await database.get('tracks', trackId);
  if (!track) return;
  track.lastPlayedAt = lastPlayedAt;
  if (incrementPlayCount) track.playCount = (track.playCount ?? 0) + 1;
  await database.put('tracks', track);
}

export async function replaceAudioSourceWithBlob(trackId: string, blob: Blob, fileName: string): Promise<void> {
  const database = await openLibraryDatabase();
  const [source, track] = await Promise.all([
    database.get('files', trackId),
    database.get('tracks', trackId),
  ]);
  if (!track) throw new Error('This track no longer exists in the local library.');

  await database.put('files', {
    id: trackId,
    kind: 'blob',
    blob,
    fileName,
    size: blob.size,
    folderId: source?.folderId ?? track.folderId,
    relativePath: source?.relativePath ?? track.sourceKey,
    sourceKey: source?.sourceKey ?? track.sourceKey,
    modifiedAt: new Date().toISOString(),
  });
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

  return { tracks, albums: visibleAlbums, artists: visibleArtists, folders, preferences };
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

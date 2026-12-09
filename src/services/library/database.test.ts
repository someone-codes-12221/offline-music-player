import { deleteDB, openDB } from 'idb';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LibraryFolder, LibraryTrack } from '../../types/library';
import {
  excludeTrack, getAllQualifyingListeningHistory, getListeningHistory, getPreferences, getTrackPlaybackStats, loadLibrarySnapshot, openLibraryDatabase,
  resetDatabaseConnectionForTests, saveFolder, savePreferences, saveTrack,
  setAlbumFavourite, setArtistFavourite, setTrackFavourite, toggleFolderExcluded,
} from './database';

const folder: LibraryFolder = {
  id: 'folder-test',
  name: 'Test Music',
  accessMode: 'reselect',
  excluded: false,
  addedAt: '2026-01-01T00:00:00.000Z',
};

const track: LibraryTrack = {
  id: 'track-test',
  uri: 'local-library://track-test',
  title: 'Midnight Signal',
  artistIds: [],
  fingerprint: 'fingerprint-test',
  fileName: 'midnight-signal.wav',
  artist: 'North Window',
  album: 'Night Studies',
  format: 'wav',
  fileSize: 1024,
  isFavourite: false,
  addedAt: '2026-01-01T00:00:00.000Z',
};

beforeEach(async () => {
  await resetDatabaseConnectionForTests();
  await deleteDB('local-audio-library');
  await openLibraryDatabase();
});

describe('local IndexedDB library', () => {
  it('creates the current schema and persists folder and track records', async () => {
    await saveFolder(folder);
    await saveTrack(track);
    const snapshot = await loadLibrarySnapshot();
    expect(snapshot.folders).toHaveLength(1);
    expect(snapshot.tracks[0]?.title).toBe('Midnight Signal');
  });

  it('rebuilds album and artist relationships and persists favourites', async () => {
    await saveTrack(track);
    await setTrackFavourite(track.id, true);
    await (await import('./database')).rebuildCollections();
    let snapshot = await loadLibrarySnapshot();
    expect(snapshot.tracks[0]?.isFavourite).toBe(true);
    expect(snapshot.albums[0]?.title).toBe('Night Studies');
    expect(snapshot.artists[0]?.name).toBe('North Window');

    await setAlbumFavourite(snapshot.albums[0]!.id, true);
    await setArtistFavourite(snapshot.artists[0]!.id, true);
    snapshot = await loadLibrarySnapshot();
    expect(snapshot.albums[0]?.isFavourite).toBe(true);
    expect(snapshot.artists[0]?.isFavourite).toBe(true);
  });

  it('keeps exclusions in preferences and hides excluded folders without deleting tracks', async () => {
    await saveFolder(folder);
    await saveTrack({ ...track, folderId: folder.id });
    await excludeTrack(track.id, true);
    expect((await loadLibrarySnapshot()).tracks).toHaveLength(0);

    await excludeTrack(track.id, false);
    await toggleFolderExcluded(folder.id, true);
    expect((await loadLibrarySnapshot()).tracks).toHaveLength(0);

    await toggleFolderExcluded(folder.id, false);
    expect((await loadLibrarySnapshot()).tracks).toHaveLength(1);
  });

  it('upgrades a version-one database without losing existing tracks', async () => {
    await resetDatabaseConnectionForTests();
    await deleteDB('local-audio-library');
    const legacy = await openDB('local-audio-library', 1, {
      upgrade(database) {
        const store = database.createObjectStore('tracks', { keyPath: 'id' });
        store.put(track);
      },
    });
    legacy.close();

    const migrated = await openLibraryDatabase();
    expect(migrated.version).toBe(4);
    expect((await migrated.get('tracks', track.id))?.title).toBe('Midnight Signal');
    expect(migrated.objectStoreNames.contains('artwork')).toBe(true);
    expect(migrated.objectStoreNames.contains('preferences')).toBe(true);
    expect(migrated.objectStoreNames.contains('playback')).toBe(true);
    expect(migrated.objectStoreNames.contains('history')).toBe(true);
    expect(migrated.objectStoreNames.contains('resume')).toBe(true);
    expect(migrated.objectStoreNames.contains('playbackOptions')).toBe(true);
    const migratedNative = migrated as unknown as IDBDatabase;
    expect(migratedNative.objectStoreNames.contains('experienceSettings')).toBe(false);
    expect(migratedNative.objectStoreNames.contains('experiencePresets')).toBe(false);
    expect(migratedNative.objectStoreNames.contains('lyrics')).toBe(false);
  });


  it('preserves legacy Phase 4 stores and values in an existing version-four database', async () => {
    await resetDatabaseConnectionForTests();
    await deleteDB('local-audio-library');

    const legacy = await openDB('local-audio-library', 4, {
      upgrade(database) {
        database.createObjectStore('experienceSettings', { keyPath: 'id' });
        database.createObjectStore('experiencePresets', { keyPath: 'id' });
        database.createObjectStore('lyrics', { keyPath: 'trackId' });
      },
    });
    const legacySettings = { id: 'main', retained: true };
    const legacyPreset = { id: 'legacy-preset', name: 'Keep me' };
    const legacyLyrics = { trackId: 'legacy-track', rawText: 'Keep this local data' };
    const legacyWriter = legacy as unknown as { put: (storeName: string, value: unknown) => Promise<unknown> };
    await legacyWriter.put('experienceSettings', legacySettings);
    await legacyWriter.put('experiencePresets', legacyPreset);
    await legacyWriter.put('lyrics', legacyLyrics);
    legacy.close();

    const reopened = await openLibraryDatabase();
    expect(reopened.version).toBe(4);
    const reopenedNative = reopened as unknown as IDBDatabase;
    expect(reopenedNative.objectStoreNames.contains('experienceSettings')).toBe(true);
    expect(reopenedNative.objectStoreNames.contains('experiencePresets')).toBe(true);
    expect(reopenedNative.objectStoreNames.contains('lyrics')).toBe(true);
    const legacyReader = reopened as unknown as { get: (storeName: string, key: IDBValidKey) => Promise<unknown> };
    expect(await legacyReader.get('experienceSettings', 'main')).toEqual(legacySettings);
    expect(await legacyReader.get('experiencePresets', 'legacy-preset')).toEqual(legacyPreset);
    expect(await legacyReader.get('lyrics', 'legacy-track')).toEqual(legacyLyrics);
  });

  it('rebuilds old playback-start counters from qualifying history without deleting legacy events', async () => {
    const oldTimestamp = '2026-01-01T00:00:00.000Z';
    const qualifiedTimestamp = '2026-02-01T00:00:00.000Z';
    await saveTrack({ ...track, playCount: 7, lastPlayedAt: oldTimestamp });
    const database = await openLibraryDatabase();

    await database.put('history', {
      id: 'legacy-start-event',
      trackId: track.id,
      startedAt: oldTimestamp,
      listenedMs: 2_000,
      completed: false,
    });
    await database.put('history', {
      id: 'qualified-listening-event',
      trackId: track.id,
      startedAt: '2026-01-31T23:50:00.000Z',
      qualifiedAt: qualifiedTimestamp,
      listenedMs: 45_000,
      totalDurationMs: 60_000,
      title: track.title,
      artist: track.artist,
      album: track.album,
      completed: false,
    });

    const snapshot = await loadLibrarySnapshot();
    expect(snapshot.tracks[0]?.playCount).toBe(1);
    expect(snapshot.tracks[0]?.lastPlayedAt).toBe(qualifiedTimestamp);
    expect((await getTrackPlaybackStats()).get(track.id)).toEqual({
      playCount: 1,
      lastPlayedAt: qualifiedTimestamp,
    });
    expect(await getListeningHistory()).toHaveLength(1);
    expect(await database.get('history', 'legacy-start-event')).toBeDefined();
    expect((await getPreferences()).listeningHistoryVersion).toBe(1);
  });

  it('loads more than the compact history-list limit for all-time insights', async () => {
    const database = await openLibraryDatabase();
    const firstTimestamp = new Date('2026-01-01T00:00:00.000Z').getTime();
    const events = Array.from({ length: 125 }, (_, index) => ({
      id: 'qualified-' + index,
      trackId: track.id,
      startedAt: new Date(firstTimestamp + index * 60_000).toISOString(),
      qualifiedAt: new Date(firstTimestamp + index * 60_000 + 1_000).toISOString(),
      listenedMs: 45_000,
      totalDurationMs: 60_000,
      completed: false,
      title: track.title,
      artist: track.artist,
      artistIds: ['artist-north'],
      album: track.album,
    }));
    const transaction = database.transaction('history', 'readwrite');
    await Promise.all([
      ...events.map((entry) => transaction.store.put(entry)),
      transaction.done,
    ]);

    expect(await getListeningHistory()).toHaveLength(100);
    expect(await getAllQualifyingListeningHistory()).toHaveLength(125);
  });

  it('normalizes duplicate preference IDs before persistence', async () => {
    const preferences = await getPreferences();
    await savePreferences({ ...preferences, favouriteAlbumIds: ['album-a', 'album-a'], recentSearches: ['night', 'night'] });
    expect((await getPreferences()).favouriteAlbumIds).toEqual(['album-a']);
    expect((await getPreferences()).recentSearches).toEqual(['night']);
  });
});

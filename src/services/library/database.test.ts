import { deleteDB, openDB } from 'idb';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LibraryFolder, LibraryTrack } from '../../types/library';
import {
  excludeTrack, getPreferences, loadLibrarySnapshot, openLibraryDatabase,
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

  it('upgrades the Phase 2 schema without losing local tracks or audio sources', async () => {
    await resetDatabaseConnectionForTests();
    await deleteDB('local-audio-library');
    const legacy = await openDB('local-audio-library', 2, {
      upgrade(database) {
        database.createObjectStore('tracks', { keyPath: 'id' });
        database.createObjectStore('albums', { keyPath: 'id' });
        database.createObjectStore('artists', { keyPath: 'id' });
        database.createObjectStore('folders', { keyPath: 'id' });
        database.createObjectStore('files', { keyPath: 'id' });
        database.createObjectStore('artwork', { keyPath: 'id' });
        database.createObjectStore('preferences', { keyPath: 'id' });
      },
    });
    await legacy.put('tracks', track);
    await legacy.put('files', {
      id: track.id,
      kind: 'blob',
      blob: new Blob(['original local audio']),
      fileName: track.fileName,
      size: 20,
    });
    legacy.close();

    const migrated = await openLibraryDatabase();
    expect(migrated.version).toBe(3);
    expect((await migrated.get('tracks', track.id))?.title).toBe('Midnight Signal');
    expect((await migrated.get('files', track.id))?.kind).toBe('blob');
    expect(migrated.objectStoreNames.contains('playback')).toBe(true);
    expect(migrated.objectStoreNames.contains('history')).toBe(true);
  });

  it('normalizes duplicate preference IDs before persistence', async () => {
    const preferences = await getPreferences();
    await savePreferences({ ...preferences, favouriteAlbumIds: ['album-a', 'album-a'], recentSearches: ['night', 'night'] });
    expect((await getPreferences()).favouriteAlbumIds).toEqual(['album-a']);
    expect((await getPreferences()).recentSearches).toEqual(['night']);
  });
});

import { describe, expect, it } from 'vitest';
import type { LibrarySnapshot } from '../../types/library';
import { searchLibrary } from './search';

const snapshot = {
  tracks: [{ id: 't1', title: 'Midnight Signal', artist: 'North Window', album: 'Night Studies', artistIds: [], uri: '', fingerprint: '', fileName: '', format: 'wav', fileSize: 10, isFavourite: false }],
  albums: [{ id: 'a1', title: 'Night Studies', artistName: 'North Window', artistIds: [], trackIds: ['t1'], trackCount: 1, isFavourite: false }],
  artists: [{ id: 'r1', name: 'North Window', artistIds: undefined, albumIds: ['a1'], trackIds: ['t1'], isFavourite: false }],
  folders: [],
  preferences: { id: 'library', excludedTrackIds: [], excludedFileKeys: [], favouriteAlbumIds: [], favouriteArtistIds: [], recentSearches: [] },
} as unknown as LibrarySnapshot;

describe('offline library search', () => {
  it('matches song title, artist and album without case sensitivity', () => {
    expect(searchLibrary(snapshot, 'MIDNIGHT').map((item) => item.type)).toContain('track');
    expect(searchLibrary(snapshot, 'north window').map((item) => item.type)).toContain('artist');
    expect(searchLibrary(snapshot, 'night studies').map((item) => item.type)).toContain('album');
  });

  it('returns no results for empty or unmatched queries', () => {
    expect(searchLibrary(snapshot, '   ')).toEqual([]);
    expect(searchLibrary(snapshot, 'not in the library')).toEqual([]);
  });
});

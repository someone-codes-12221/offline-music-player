import type { LibrarySearchItem, LibrarySnapshot } from '../../types/library';

export function searchLibrary(snapshot: LibrarySnapshot, query: string): LibrarySearchItem[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  const matches: LibrarySearchItem[] = [];

  for (const track of snapshot.tracks) {
    const haystack = [track.title, track.artist, track.album, track.albumArtist, track.genre].filter(Boolean).join(' ').toLocaleLowerCase();
    if (haystack.includes(needle)) matches.push({ type: 'track', id: track.id, title: track.title, subtitle: track.artist + ' · ' + track.album, artworkId: track.artworkId });
  }
  for (const album of snapshot.albums) {
    if ((album.title + ' ' + album.artistName).toLocaleLowerCase().includes(needle)) {
      matches.push({ type: 'album', id: album.id, title: album.title, subtitle: album.artistName + ' · ' + album.trackCount + ' tracks', artworkId: album.artworkId });
    }
  }
  for (const artist of snapshot.artists) {
    if (artist.name.toLocaleLowerCase().includes(needle)) {
      matches.push({ type: 'artist', id: artist.id, title: artist.name, subtitle: artist.trackIds.length + ' songs' });
    }
  }
  return matches.slice(0, 24);
}

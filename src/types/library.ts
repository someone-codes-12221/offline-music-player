import type { Album, Artist, Track } from './music';

export type AudioFormat = 'mp3' | 'flac' | 'wav' | 'm4a' | 'aac' | 'ogg';
export type FolderAccessMode = 'handle' | 'reselect';

export interface LibraryTrack extends Track {
  fingerprint: string;
  sourceKey?: string;
  folderId?: string;
  fileName: string;
  artist: string;
  album: string;
  albumArtist?: string;
  genre?: string;
  year?: number;
  format: AudioFormat;
  fileSize: number;
  bitrate?: number;
  sampleRate?: number;
  artworkId?: string;
  isFavourite: boolean;
  modifiedAt?: string;
}

export interface LibraryAlbum extends Album {
  artistName: string;
  trackCount: number;
  artworkId?: string;
  isFavourite: boolean;
}

export interface LibraryArtist extends Artist {
  isFavourite: boolean;
}

export interface LibraryFolder {
  id: string;
  name: string;
  accessMode: FolderAccessMode;
  handle?: FileSystemDirectoryHandle;
  excluded: boolean;
  addedAt: string;
  lastScannedAt?: string;
  lastError?: string;
}

export interface StoredAudioSource {
  id: string;
  kind: 'blob' | 'handle';
  blob?: Blob;
  handle?: FileSystemFileHandle;
  folderId?: string;
  relativePath?: string;
  fileName: string;
  modifiedAt?: string;
  sourceKey?: string;
  size: number;
}

export interface StoredArtwork {
  id: string;
  blob: Blob;
  mimeType: string;
  size: number;
}

export interface LibraryPreferences {
  id: 'library';
  excludedTrackIds: string[];
  excludedFileKeys: string[];
  favouriteAlbumIds: string[];
  favouriteArtistIds: string[];
  recentSearches: string[];
}

export interface LibrarySnapshot {
  tracks: LibraryTrack[];
  albums: LibraryAlbum[];
  artists: LibraryArtist[];
  folders: LibraryFolder[];
  preferences: LibraryPreferences;
}

export interface ScanStats {
  discovered: number;
  processed: number;
  imported: number;
  updated: number;
  skipped: number;
  failed: number;
  currentFile: string;
  errors: string[];
}

export interface ScanEntry {
  file: File;
  relativePath: string;
  handle?: FileSystemFileHandle;
  trackId?: string;
  sourceKey?: string;
  sidecarArtwork?: Blob;
}

export interface MetadataResult {
  title: string;
  artist: string;
  album: string;
  albumArtist?: string;
  trackNumber?: number;
  discNumber?: number;
  genre?: string;
  year?: number;
  durationMs?: number;
  bitrate?: number;
  sampleRate?: number;
  artwork?: Blob;
}

export type LibrarySearchItem =
  | { type: 'track'; id: string; title: string; subtitle: string; artworkId?: string }
  | { type: 'album'; id: string; title: string; subtitle: string; artworkId?: string }
  | { type: 'artist'; id: string; title: string; subtitle: string; artworkId?: string };


export type PlaybackShuffleMode = 'off' | 'normal' | 'smart';

export interface PlaybackSessionRecord {
  id: 'session';
  queueTrackIds: string[];
  originalQueueTrackIds: string[];
  currentTrackId: string | null;
  queueIndex: number;
  positionsByTrack: Record<string, number>;
  volume: number;
  muted: boolean;
  playbackRate: number;
  shuffleMode: PlaybackShuffleMode;
  repeatMode: 'off' | 'all' | 'one';
  rememberPosition: boolean;
  updatedAt: string;
}

export interface PlaybackHistoryEntry {
  id: string;
  trackId: string;
  startedAt: string;
  endedAt?: string;
  listenedMs: number;
  completed: boolean;
}

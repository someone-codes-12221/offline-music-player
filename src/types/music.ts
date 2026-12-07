export interface Track {
  id: string;
  /** Local URI or platform-provided content URI. */
  uri: string;
  title: string;
  artistIds: string[];
  albumId?: string;
  durationMs?: number;
  trackNumber?: number;
  discNumber?: number;
  artworkUri?: string;
  addedAt?: string;
  lastPlayedAt?: string;
  /** Number of completed plays recorded locally, when available. */
  playCount?: number;
}

export interface Album {
  id: string;
  title: string;
  artistIds: string[];
  trackIds: string[];
  year?: number;
  artworkUri?: string;
}

export interface Artist {
  id: string;
  name: string;
  albumIds: string[];
  trackIds: string[];
  artworkUri?: string;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  trackIds: string[];
  createdAt: string;
  updatedAt: string;
}

export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';
export type RepeatMode = 'off' | 'all' | 'one';

export interface PlaybackState {
  status: PlaybackStatus;
  currentTrackId: string | null;
  queueTrackIds: string[];
  positionMs: number;
  durationMs: number;
  shuffleEnabled: boolean;
  repeatMode: RepeatMode;
}

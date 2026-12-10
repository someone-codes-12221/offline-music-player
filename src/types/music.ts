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
  /** Number of 75%-qualified listening sessions recorded locally. */
  playCount?: number;
  artist?: string;
  album?: string;
  artworkId?: string;
  isFavourite?: boolean;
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
export type ShuffleMode = 'off' | 'normal' | 'smart';
export type SleepTimerMode = 'off' | 'countdown' | 'track-end';

export interface PlaybackState {
  status: PlaybackStatus;
  currentTrackId: string | null;
  /** Ordered queue including the current track and tracks already played. */
  queueTrackIds: string[];
  positionMs: number;
  durationMs: number;
  shuffleMode: ShuffleMode;
  repeatMode: RepeatMode;
  playbackRate: number;
  volume: number;
  muted: boolean;
  isBuffering: boolean;
  error: string | null;
  sleepTimerMode: SleepTimerMode;
  sleepTimerEndsAt: number | null;
  sleepTimerRemainingMs: number;
}

export interface PersistedPlaybackState {
  id: 'current';
  currentTrackId: string | null;
  queueTrackIds: string[];
  /** Queue order before shuffle; optional for records written by earlier versions. */
  sourceOrderTrackIds?: string[];
  shuffleMode: ShuffleMode;
  repeatMode: RepeatMode;
  playbackRate: number;
  volume: number;
  muted: boolean;
  updatedAt: string;
}

export type EqualizerPresetId = 'flat' | 'bass-boost' | 'vocal' | 'treble-boost' | 'warm' | 'custom';

export interface PlaybackOptions {
  id: 'playback-options';
  resumePositionEnabled: boolean;
  crossfadeEnabled: boolean;
  crossfadeDurationSeconds: number;
  gaplessEnabled: boolean;
  equalizerEnabled?: boolean;
  equalizerPreset?: EqualizerPresetId;
  equalizerBands?: [number, number, number, number, number];
}

export interface TrackResumePosition {
  trackId: string;
  positionMs: number;
  updatedAt: string;
}

export interface PlaybackHistoryEntry {
  /** Unique identifier for one qualifying playback session. */
  id: string;
  trackId: string;
  startedAt: string;
  /** Time at which the session first reached the 75% listening threshold. */
  qualifiedAt?: string;
  /** Measured media time actually listened to during this session. */
  listenedMs: number;
  /** Verified duration reported by the active audio resource. */
  totalDurationMs?: number;
  completed: boolean;
  /** Track metadata captured when the session began. */
  title?: string;
  artist?: string;
  album?: string;
  artistIds?: string[];
  artworkId?: string;
  genre?: string;
  year?: number;
}
import type { LibraryTrack, PlaybackShuffleMode } from '../../types/library';
import type { RepeatMode } from '../../types/music';

export type EngineStatus = 'idle' | 'resolving' | 'loading' | 'buffering' | 'playing' | 'paused' | 'error';

export interface SleepTimerState {
  endsAt: number | null;
  stopAfterTrack: boolean;
  fadeOut: boolean;
}

export interface PlaybackSnapshot {
  status: EngineStatus;
  currentTrack: LibraryTrack | null;
  queue: LibraryTrack[];
  queueIndex: number;
  positionMs: number;
  durationMs: number;
  bufferedMs: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  shuffleMode: PlaybackShuffleMode;
  repeatMode: RepeatMode;
  rememberPosition: boolean;
  error: string | null;
  sleepTimer: SleepTimerState | null;
}

export interface ResolvedAudioSource {
  url: string;
  release: () => void;
}

export type AudioSourceResolver = (
  track: LibraryTrack,
  allowPermissionPrompt: boolean,
) => Promise<ResolvedAudioSource>;

export const DEFAULT_PLAYBACK_SNAPSHOT: PlaybackSnapshot = {
  status: 'idle',
  currentTrack: null,
  queue: [],
  queueIndex: -1,
  positionMs: 0,
  durationMs: 0,
  bufferedMs: 0,
  volume: 0.85,
  muted: false,
  playbackRate: 1,
  shuffleMode: 'off',
  repeatMode: 'off',
  rememberPosition: true,
  error: null,
  sleepTimer: null,
};

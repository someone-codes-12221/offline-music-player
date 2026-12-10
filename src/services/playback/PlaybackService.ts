import type { LibraryTrack } from '../../types/library';
import type {
  PlaybackOptions,
  PlaybackState,
  RepeatMode,
  ShuffleMode,
  Track,
} from '../../types/music';

export interface SleepTimerRequest {
  minutes?: number;
  stopAfterCurrentTrack?: boolean;
  fadeSeconds?: number;
}

/**
 * Platform-independent playback contract.
 * Browser and native engines expose the same UI-facing commands and state.
 * Implementations own their audio resources; components never create players.
 */
export interface PlaybackService {
  getState(): PlaybackState;
  /** Normalized progress read from the active media source (0–1). */
  getPlaybackProgress(): number;
  getCurrentTrack(): LibraryTrack | null;
  getQueueTracks(): LibraryTrack[];
  getOptions(): PlaybackOptions;
  subscribe(listener: (state: PlaybackState) => void): () => void;
  initialize(): Promise<void>;
  setLibraryTracks(tracks: LibraryTrack[]): void;
  load(track: Track): Promise<void>;
  playContext(context: LibraryTrack[], startTrackId: string): Promise<void>;
  playShuffled?(context: LibraryTrack[]): Promise<void>;
  playTrack(track: LibraryTrack, context?: LibraryTrack[]): Promise<void>;
  getAudioEnergy?(): number;
  addToQueue(track: LibraryTrack): Promise<void>;
  playNext(track: LibraryTrack): Promise<void>;
  playQueuedTrack(trackId: string): Promise<void>;
  removeFromQueue(trackId: string): void;
  clearUpcoming(): void;
  reorderUpcoming(fromId: string, toId: string): void;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(positionMs: number): Promise<void>;
  skipToNext(): Promise<void>;
  skipToPrevious(force?: boolean): Promise<void>;
  setShuffleMode(mode: ShuffleMode): Promise<void>;
  setRepeatMode(mode: RepeatMode): void;
  setPlaybackRate(rate: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  updateOptions(patch: Partial<PlaybackOptions>): Promise<void>;
  startSleepTimer(request: SleepTimerRequest): void;
  cancelSleepTimer(): void;
  destroy(): Promise<void>;
}
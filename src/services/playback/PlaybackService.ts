import type { PlaybackState, RepeatMode, Track } from '../../types/music';
import type { LibraryTrack, PlaybackShuffleMode } from '../../types/library';
import type { PlaybackSnapshot } from './playbackTypes';

/**
 * Platform-independent playback contract. A platform adapter owns one playback
 * engine and exposes its snapshot/actions to the UI; React components never
 * create or control their own audio elements.
 */
export interface PlaybackService {
  getState(): PlaybackState;
  getSnapshot(): PlaybackSnapshot;
  subscribe(listener: (state: PlaybackState) => void): () => void;
  subscribeSnapshot(listener: (snapshot: PlaybackSnapshot) => void): () => void;
  restore(): Promise<void>;

  load(track: Track): Promise<void>;
  playTracks(tracks: readonly LibraryTrack[], startTrackId?: string): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  togglePlayPause(): Promise<void>;
  seek(positionMs: number): Promise<void>;
  seekBy(deltaMs: number): Promise<void>;
  skipToNext(): Promise<void>;
  skipToPrevious(): Promise<void>;

  playQueueTrack(trackId: string): Promise<void>;
  enqueue(tracks: readonly LibraryTrack[], position?: 'next' | 'end'): Promise<void>;
  removeFromQueue(trackId: string): Promise<void>;
  moveQueueTrack(trackId: string, targetIndex: number): Promise<void>;
  clearUpcoming(): Promise<void>;

  setShuffleMode(mode: PlaybackShuffleMode): Promise<void>;
  setRepeatMode(mode: RepeatMode): Promise<void>;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  setPlaybackRate(rate: number): void;
  setRememberPosition(enabled: boolean): void;

  setSleepTimer(minutes: number, fadeOut?: boolean): void;
  setStopAfterTrack(fadeOut?: boolean): void;
  cancelSleepTimer(): void;
  getSleepRemainingMs(): number | null;
  stopPlayback(): Promise<void>;
}

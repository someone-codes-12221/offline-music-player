import type { PlaybackState, Track } from '../../types/music';

/**
 * Platform-independent playback contract.
 * Web and native implementations share the same UI-facing state and commands.
 */
export interface PlaybackService {
  getState(): PlaybackState;
  subscribe(listener: (state: PlaybackState) => void): () => void;
  load(track: Track): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(positionMs: number): Promise<void>;
  skipToNext(): Promise<void>;
  skipToPrevious(): Promise<void>;
}
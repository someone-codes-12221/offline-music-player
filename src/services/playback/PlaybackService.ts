import type { PlaybackState, Track } from '../../types/music';

/**
 * Platform-independent playback contract.
 *
 * Phase 1 deliberately defines the boundary without supplying an audio engine.
 * A later web or native adapter can implement this interface without coupling
 * playback state to React components.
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

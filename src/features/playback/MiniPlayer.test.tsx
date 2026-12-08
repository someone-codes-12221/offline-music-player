import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { LibraryTrack } from '../../types/library';
import { MiniPlayer } from './MiniPlayer';
import type { PlaybackState } from '../../types/music';

const state: PlaybackState = {
  status: 'paused',
  currentTrackId: 'track-1',
  queueTrackIds: ['track-1'],
  positionMs: 0,
  durationMs: 0,
  shuffleMode: 'off',
  repeatMode: 'off',
  playbackRate: 1,
  volume: 0.8,
  muted: false,
  isBuffering: false,
  error: null,
  sleepTimerMode: 'off',
  sleepTimerEndsAt: null,
  sleepTimerRemainingMs: 0,
};
const track = {
  id: 'track-1',
  uri: 'local-library://track-1',
  title: 'Test track',
  artist: 'Test artist',
  album: 'Test album',
  artistIds: [],
  isFavourite: false,
  fingerprint: 'test-track-fingerprint',
  fileName: 'test-track.mp3',
  format: 'mp3',
  fileSize: 1024,
} as LibraryTrack;

describe('MiniPlayer', () => {
  it('does not occupy space when there is no current track', () => {
    const { container } = render(<MiniPlayer track={null} state={state} service={{ pause: vi.fn(), play: vi.fn() } as never} onOpen={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('shows the real current track and its play control', () => {
    const { getByText, getByRole } = render(<MiniPlayer track={track} state={state} service={{ pause: vi.fn(), play: vi.fn() } as never} onOpen={vi.fn()} />);
    expect(getByText('Test track')).toBeTruthy();
    expect(getByText('Test artist')).toBeTruthy();
    expect(getByRole('button', { name: 'Play' })).toBeTruthy();
  });
});
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryTrack } from '../../types/library';
import type { PlaybackState } from '../../types/music';
import { usePlayback } from './PlaybackContext';
import { NowPlayingScreen } from './NowPlayingScreen';

vi.mock('./PlaybackContext', () => ({ usePlayback: vi.fn() }));

const mockedUsePlayback = vi.mocked(usePlayback);
const track = {
  id: 'now-track',
  uri: 'local-library://now-track',
  title: 'A Quiet Signal',
  artist: 'North Window',
  album: 'Night Studies',
  artistIds: [],
  isFavourite: false,
  fingerprint: 'now-track-fingerprint',
  fileName: 'now-track.mp3',
  format: 'mp3',
  fileSize: 1024,
} as LibraryTrack;

const state: PlaybackState = {
  status: 'paused',
  currentTrackId: track.id,
  queueTrackIds: [track.id],
  positionMs: 12_000,
  durationMs: 180_000,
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

const closeNowPlaying = vi.fn();
const service = {
  setShuffleMode: vi.fn(),
  setRepeatMode: vi.fn(),
  setPlaybackRate: vi.fn(),
  setMuted: vi.fn(),
  setVolume: vi.fn(),
  seek: vi.fn(),
  pause: vi.fn(),
  play: vi.fn(),
  skipToNext: vi.fn(),
  skipToPrevious: vi.fn(),
  setLibraryTracks: vi.fn(),
  updateOptions: vi.fn(),
  startSleepTimer: vi.fn(),
  cancelSleepTimer: vi.fn(),
  clearUpcoming: vi.fn(),
  removeFromQueue: vi.fn(),
  playQueuedTrack: vi.fn(),
  reorderUpcoming: vi.fn(),
};

beforeEach(() => {
  closeNowPlaying.mockClear();
  mockedUsePlayback.mockReturnValue({
    service: service as unknown as ReturnType<typeof usePlayback>['service'],
    state,
    currentTrack: track,
    queueTracks: [track],
    options: {
      id: 'playback-options',
      resumePositionEnabled: true,
      crossfadeEnabled: false,
      crossfadeDurationSeconds: 4,
      gaplessEnabled: false,
    },
    nowPlayingOpen: true,
    openNowPlaying: vi.fn(),
    closeNowPlaying,
    playContext: vi.fn(),
  });
});

describe('NowPlayingScreen', () => {
  it('shows the actual current track and playback controls', () => {
    render(<MemoryRouter><NowPlayingScreen /></MemoryRouter>);
    expect(screen.getByRole('dialog', { name: 'Now playing' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'A Quiet Signal' })).toBeInTheDocument();
    expect(screen.getByText('North Window')).toBeInTheDocument();
    expect(screen.getByText('Night Studies')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous track' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next track' })).toBeInTheDocument();
  });


  it('keeps advanced settings out of the main player until requested', () => {
    render(<MemoryRouter><NowPlayingScreen /></MemoryRouter>);

    expect(screen.getByRole('button', { name: 'More controls' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Speed')).not.toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Volume' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'More controls' }));

    expect(screen.getByLabelText('Speed')).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Volume' })).toBeInTheDocument();
    expect(screen.getByLabelText('Remember position for each track')).toBeInTheDocument();
  });

  it('keeps Visualizer Studio, Lyrics and visual settings inside More controls', () => {
    render(<MemoryRouter><NowPlayingScreen /></MemoryRouter>);

    expect(screen.queryByRole('button', { name: 'Visualizer Studio' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'More controls' }));

    expect(screen.getByRole('button', { name: 'Visualizer Studio' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Animated Lyrics' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Visual settings' })).toBeInTheDocument();
  });

  it('opens a separate queue panel with the current track and upcoming list', () => {
    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state: { ...state, queueTrackIds: [track.id, 'upcoming-track'] },
      currentTrack: track,
      queueTracks: [
        track,
        { ...track, id: 'upcoming-track', title: 'Next in line' },
      ],
      options: {
        id: 'playback-options',
        resumePositionEnabled: true,
        crossfadeEnabled: false,
        crossfadeDurationSeconds: 4,
        gaplessEnabled: false,
      },
      nowPlayingOpen: true,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });

    render(<MemoryRouter><NowPlayingScreen /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Open queue' }));

    expect(screen.getByRole('region', { name: 'Playback queue' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Playback queue' })).getByText('NOW PLAYING')).toBeInTheDocument();
    expect(screen.getByText('Next in line')).toBeInTheDocument();
  });

  it('does not render when the screen is closed or no track is current', () => {
    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state,
      currentTrack: null,
      queueTracks: [],
      options: {
        id: 'playback-options',
        resumePositionEnabled: true,
        crossfadeEnabled: false,
        crossfadeDurationSeconds: 4,
        gaplessEnabled: false,
      },
      nowPlayingOpen: false,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });
    const { container } = render(<MemoryRouter><NowPlayingScreen /></MemoryRouter>);
    expect(container.firstChild).toBeNull();
  });
});
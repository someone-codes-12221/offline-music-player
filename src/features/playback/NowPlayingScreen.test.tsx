import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryTrack } from '../../types/library';
import type { PlaybackState } from '../../types/music';
import { usePlayback } from './PlaybackContext';
import { NowPlayingScreen } from './NowPlayingScreen';
import { DEFAULT_ARTWORK_ACCENT, getArtworkAccent } from './artworkAccent';

vi.mock('./PlaybackContext', () => ({ usePlayback: vi.fn() }));
vi.mock('./artworkAccent', () => ({
  DEFAULT_ARTWORK_ACCENT: { hue: 25, saturation: 63 },
  getArtworkAccent: vi.fn(),
}));

const mockedUsePlayback = vi.mocked(usePlayback);
const mockedGetArtworkAccent = vi.mocked(getArtworkAccent);
const track = {
  id: 'now-track',
  uri: 'local-library://now-track',
  title: 'A Quiet Signal',
  artist: 'North Window',
  album: 'Night Studies',
  albumId: 'night-studies',
  albumArtist: 'North Window',
  trackNumber: 1,
  artistIds: [],
  isFavourite: false,
  fingerprint: 'now-track-fingerprint',
  fileName: 'now-track.mp3',
  format: 'mp3',
  fileSize: 1024,
  durationMs: 180_000,
} as LibraryTrack;
const secondTrack = {
  ...track,
  id: 'second-track',
  uri: 'local-library://second-track',
  title: 'Last Light',
  trackNumber: 2,
  fingerprint: 'second-track-fingerprint',
  fileName: 'second-track.mp3',
  durationMs: 205_000,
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
  getPlaybackProgress: vi.fn(() => state.positionMs / state.durationMs),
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
  playContext: vi.fn(),
  updateOptions: vi.fn(),
  startSleepTimer: vi.fn(),
  cancelSleepTimer: vi.fn(),
  clearUpcoming: vi.fn(),
  removeFromQueue: vi.fn(),
  playQueuedTrack: vi.fn(),
  reorderUpcoming: vi.fn(),
};

const options = {
  id: 'playback-options' as const,
  resumePositionEnabled: true,
  crossfadeEnabled: false,
  crossfadeDurationSeconds: 4,
  gaplessEnabled: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetArtworkAccent.mockResolvedValue(DEFAULT_ARTWORK_ACCENT);
  mockedUsePlayback.mockReturnValue({
    service: service as unknown as ReturnType<typeof usePlayback>['service'],
    state,
    currentTrack: track,
    queueTracks: [track],
    options,
    nowPlayingOpen: true,
    openNowPlaying: vi.fn(),
    closeNowPlaying,
    playContext: vi.fn(),
  });
});

describe('NowPlayingScreen', () => {
  it('shows the expanded player with real track details and transport controls', () => {
    render(<NowPlayingScreen />);

    expect(screen.getByRole('dialog', { name: 'Now playing' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'A Quiet Signal' })).toBeInTheDocument();
    expect(screen.getByText('North Window')).toBeInTheDocument();
    expect(screen.getByText('Night Studies')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'A Quiet Signal album artwork' }).parentElement?.querySelector('.np-playing-artwork__time')).toBeNull();
    expect(screen.getByText('0:12')).toBeInTheDocument();
    expect(screen.getByText('3:00')).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Track position' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous track' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next track' })).toBeInTheDocument();
  });

  it.each([
    [0, 0],
    [45_000, 25],
    [90_000, 50],
    [135_000, 75],
    [180_000, 100],
  ])('maps %s ms of playback to %s percent on the responsive artwork outline', (positionMs, percent) => {
    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state: { ...state, positionMs },
      currentTrack: track,
      queueTracks: [track],
      options,
      nowPlayingOpen: true,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });

    render(<NowPlayingScreen />);

    const progress = screen.getByRole('progressbar', { name: 'Artwork playback progress' });
    const valuePath = progress.querySelector<SVGPathElement>('.np-playing-progress__value');
    const trackPath = progress.querySelector<SVGPathElement>('.np-playing-progress__track');

    expect(progress).toHaveAttribute('aria-valuenow', String(percent));
    expect(valuePath).toHaveAttribute('pathLength', '100');
    expect(valuePath).toHaveAttribute('stroke-dasharray', '100');
    expect(Number(valuePath?.getAttribute('stroke-dashoffset'))).toBeCloseTo(100 - percent);
    expect(valuePath).toHaveAttribute('stroke', 'var(--player-artwork-accent)');
    expect(valuePath?.getAttribute('d')).toBe(trackPath?.getAttribute('d'));
    expect(screen.getByRole('slider', { name: 'Track position' })).toHaveValue(String(positionMs));
  });

  it('uses a normalized SVG viewport that scales with the artwork instead of measuring fixed pixels', () => {
    render(<NowPlayingScreen />);

    const progress = screen.getByRole('progressbar', { name: 'Artwork playback progress' });
    expect(progress).toHaveAttribute('viewBox', '0 0 100 100');
    expect(progress).toHaveAttribute('preserveAspectRatio', 'none');
    expect(progress.parentElement).toHaveClass('np-playing-artwork-wrap');
  });

  it('keeps advanced settings out of the main player until requested', () => {
    render(<NowPlayingScreen />);

    expect(screen.getByRole('button', { name: 'More controls' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Speed')).not.toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Volume' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'More controls' }));

    expect(screen.getByLabelText('Speed')).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Volume' })).toBeInTheDocument();
    expect(screen.getByLabelText('Remember position for each track')).toBeInTheDocument();
  });

  it('shows the album artwork and ordered track list, then starts a selected row with that album queue', async () => {
    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state: { ...state, queueTrackIds: [track.id, secondTrack.id] },
      currentTrack: track,
      queueTracks: [track, secondTrack],
      options,
      nowPlayingOpen: true,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });

    render(<NowPlayingScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Album' }));

    expect(screen.getByRole('region', { name: 'Album and track list' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Night Studies' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Track list' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play A Quiet Signal' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play Last Light' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Play Last Light' }));
    await waitFor(() => expect(service.playContext).toHaveBeenCalledWith([track, secondTrack], secondTrack.id));
  });

  it('keeps seek, pause, resume, previous/next, shuffle and repeat connected to the playback service', () => {
    const { rerender } = render(<NowPlayingScreen />);

    fireEvent.change(screen.getByRole('slider', { name: 'Track position' }), { target: { value: '33000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Previous track' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next track' }));
    fireEvent.click(screen.getByRole('button', { name: 'Shuffle off' }));
    fireEvent.click(screen.getByRole('button', { name: 'Repeat off' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));

    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state: { ...state, status: 'playing' },
      currentTrack: track,
      queueTracks: [track],
      options,
      nowPlayingOpen: true,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });
    rerender(<NowPlayingScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));

    expect(service.seek).toHaveBeenCalledWith(33000);
    expect(service.skipToPrevious).toHaveBeenCalledOnce();
    expect(service.skipToNext).toHaveBeenCalledOnce();
    expect(service.setShuffleMode).toHaveBeenCalledWith('normal');
    expect(service.setRepeatMode).toHaveBeenCalledWith('all');
    expect(service.play).toHaveBeenCalledOnce();
    expect(service.pause).toHaveBeenCalledOnce();
  });

  it('opens a separate queue panel with the current track and upcoming list', () => {
    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state: { ...state, queueTrackIds: [track.id, secondTrack.id] },
      currentTrack: track,
      queueTracks: [track, secondTrack],
      options,
      nowPlayingOpen: true,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });

    render(<NowPlayingScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Open queue' }));

    expect(screen.getByRole('region', { name: 'Playback queue' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Playback queue' })).getByText('NOW PLAYING')).toBeInTheDocument();
    expect(screen.getByText('Last Light')).toBeInTheDocument();
  });

  it('keeps both player views and essential transport controls available at a narrow phone width', () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 });
    try {
      render(<NowPlayingScreen />);
      expect(screen.getByRole('group', { name: 'Player view' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Open queue' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Album' }));
      expect(screen.getByRole('region', { name: 'Album and track list' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Playing' }));
      expect(screen.getByRole('region', { name: 'Expanded now playing' })).toBeInTheDocument();
      expect(screen.getByRole('slider', { name: 'Track position' })).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
    }
  });


  it('uses the current cover accent for both the artwork outline and playback timeline', async () => {
    mockedGetArtworkAccent.mockResolvedValueOnce({ hue: 188, saturation: 54 });
    const artworkTrack = { ...track, artworkId: 'teal-cover' } as LibraryTrack;
    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state: { ...state, positionMs: 30_000 },
      currentTrack: artworkTrack,
      queueTracks: [artworkTrack],
      options,
      nowPlayingOpen: true,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });

    render(<NowPlayingScreen />);

    const dialog = screen.getByRole('dialog', { name: 'Now playing' });
    await waitFor(() => {
      expect(dialog.style.getPropertyValue('--player-artwork-accent-hue')).toBe('188');
    });

    expect(dialog.style.getPropertyValue('--player-artwork-accent-saturation')).toBe('54%');
    expect(screen.getByRole('progressbar', { name: 'Artwork playback progress' })
      .querySelector('.np-playing-progress__value')).toHaveAttribute('stroke', 'var(--player-artwork-accent)');
    expect(dialog.style.getPropertyValue('--timeline-progress')).toBe(((30_000 / 180_000) * 100) + '%');
    expect(screen.getByRole('slider', { name: 'Track position' })).toHaveValue('30000');
    expect(mockedGetArtworkAccent).toHaveBeenCalledWith('teal-cover');
  });

  it('shows zero progress and disables seeking while the new track has no loaded duration', () => {
    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state: { ...state, status: 'loading', positionMs: 42_000, durationMs: 0, isBuffering: true },
      currentTrack: secondTrack,
      queueTracks: [secondTrack],
      options,
      nowPlayingOpen: true,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });

    render(<NowPlayingScreen />);

    const slider = screen.getByRole('slider', { name: 'Track position' });
    expect(slider).toBeDisabled();
    expect(slider).toHaveValue('0');
    expect(slider).toHaveAttribute('aria-valuetext', '--:-- of --:--');
    expect(screen.getByRole('dialog', { name: 'Now playing' }).style
      .getPropertyValue('--timeline-progress')).toBe('0%');
  });

  it('disables seeking when the playback state belongs to a different track', () => {
    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state: { ...state, currentTrackId: track.id, positionMs: 91_000, durationMs: 200_000 },
      currentTrack: secondTrack,
      queueTracks: [secondTrack],
      options,
      nowPlayingOpen: true,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });

    render(<NowPlayingScreen />);

    expect(screen.getByRole('slider', { name: 'Track position' })).toBeDisabled();
    expect(screen.getByRole('slider', { name: 'Track position' })).toHaveValue('0');
  });

  it('clips the actual album artwork to the responsive U-shaped SVG mask', () => {
    render(<NowPlayingScreen />);

    const dialog = screen.getByRole('dialog', { name: 'Now playing' });
    const artwork = screen.getByRole('img', { name: 'A Quiet Signal album artwork' });
    const clipPath = dialog.querySelector('clipPath');
    const maskPath = clipPath?.querySelector('path');
    const clipReference = dialog.style.getPropertyValue('--player-artwork-clip-path');

    expect(artwork).toHaveClass('np-playing-artwork');
    expect(clipPath).toHaveAttribute('clipPathUnits', 'objectBoundingBox');
    expect(clipReference).toMatch(/^url\(#now-playing-artwork-clip-/);
    expect(clipPath?.id).toBe(clipReference.match(/#([^)]*)/)?.[1]);
    expect(maskPath?.getAttribute('d')).toContain('C 0.94444 0.82778 0.76111 0.94444 0.5 0.94444');
  });

  it('does not render when the screen is closed or no track is current', () => {
    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state,
      currentTrack: null,
      queueTracks: [],
      options,
      nowPlayingOpen: false,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });
    const { container } = render(<NowPlayingScreen />);
    expect(container.firstChild).toBeNull();
  });
});

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
const originalGetTotalLengthDescriptor = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getTotalLength');

let measuredPathLength = 720;
const mockedGetTotalLength = vi.fn(() => measuredPathLength);
const resizeObservers: Array<{ observedElements: Element[]; trigger: () => void }> = [];

class TestResizeObserver {
  private callback: ResizeObserverCallback;
  observedElements: Element[] = [];

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    resizeObservers.push({
      observedElements: this.observedElements,
      trigger: () => this.callback([], this as unknown as ResizeObserver),
    });
  }

  observe(target: Element) {
    this.observedElements.push(target);
  }

  unobserve() {}
  disconnect() {}
}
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
  measuredPathLength = 720;
  mockedGetTotalLength.mockImplementation(() => measuredPathLength);
  Object.defineProperty(SVGElement.prototype, 'getTotalLength', {
    configurable: true,
    value: mockedGetTotalLength,
  });
  resizeObservers.length = 0;
  vi.stubGlobal('ResizeObserver', TestResizeObserver);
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

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalGetTotalLengthDescriptor) {
    Object.defineProperty(SVGElement.prototype, 'getTotalLength', originalGetTotalLengthDescriptor);
  } else {
    Reflect.deleteProperty(SVGElement.prototype, 'getTotalLength');
  }
});

describe('NowPlayingScreen', () => {
  it('shows the expanded player with real track details, curved progress and transport controls', () => {
    render(<NowPlayingScreen />);

    expect(screen.getByRole('dialog', { name: 'Now playing' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'A Quiet Signal' })).toBeInTheDocument();
    expect(screen.getByText('North Window')).toBeInTheDocument();
    expect(screen.getByText('Night Studies')).toBeInTheDocument();
    const artworkProgress = screen.getByRole('progressbar', { name: 'Artwork playback progress' });
    expect(artworkProgress).toHaveAttribute('aria-valuenow', '6.666666666666667');
    expect(artworkProgress.parentElement?.querySelector('.np-playing-artwork__time')).toBeNull();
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
    [108_000, 60],
    [135_000, 75],
    [180_000, 100],
  ])('maps %s ms of playback to exactly %s percent on both progress indicators', (positionMs, percent) => {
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

    const { container } = render(<NowPlayingScreen />);
    const path = container.querySelector<SVGPathElement>('.np-playing-progress__value');
    const trackPath = container.querySelector<SVGPathElement>('.np-playing-progress__track');

    expect(path).not.toBeNull();
    expect(path).not.toHaveAttribute('pathLength');
    expect(path).toHaveAttribute('stroke-dasharray', '720');
    expect(Number(path?.getAttribute('stroke-dashoffset'))).toBeCloseTo(720 * (1 - percent / 100));
    expect(mockedGetTotalLength).toHaveBeenCalled();
    expect(path?.getAttribute('d')).toBe(trackPath?.getAttribute('d'));
    expect(screen.getByRole('progressbar', { name: 'Artwork playback progress' }))
      .toHaveAttribute('aria-valuenow', String(percent));
    expect(screen.getByRole('slider', { name: 'Track position' }))
      .toHaveValue(String(positionMs));
    expect(screen.getByRole('dialog', { name: 'Now playing' }).style
      .getPropertyValue('--timeline-progress')).toBe(percent + '%');
  });

  it.each([180_000, 205_000])('keeps 60 percent proportional for a %s ms track', (durationMs) => {
    const positionMs = durationMs * 0.6;
    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state: { ...state, positionMs, durationMs },
      currentTrack: track,
      queueTracks: [track],
      options,
      nowPlayingOpen: true,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });

    render(<NowPlayingScreen />);
    const path = screen.getByRole('progressbar', { name: 'Artwork playback progress' })
      .querySelector<SVGPathElement>('.np-playing-progress__value');
    expect(Number(path?.getAttribute('stroke-dashoffset'))).toBeCloseTo(288);
  });

  it('remeasures the actual path when its SVG viewport is resized', () => {
    render(<NowPlayingScreen />);
    const progress = screen.getByRole('progressbar', { name: 'Artwork playback progress' });
    const path = progress.querySelector<SVGPathElement>('.np-playing-progress__value');
    expect(path).toHaveAttribute('stroke-dasharray', '720');
    expect(resizeObservers).toHaveLength(1);
    const resizeObserver = resizeObservers[0];
    if (!resizeObserver) throw new Error('ResizeObserver was not registered');
    expect(resizeObserver.observedElements).toContain(path?.ownerSVGElement);
    expect(resizeObserver.observedElements).toContain(path?.ownerSVGElement?.parentElement);

    measuredPathLength = 900;
    resizeObserver.trigger();

    expect(path).toHaveAttribute('stroke-dasharray', '900');
    expect(Number(path?.getAttribute('stroke-dashoffset'))).toBeCloseTo(840);
  });

  it('remeasures when the SVG progress path geometry changes', async () => {
    render(<NowPlayingScreen />);
    const progress = screen.getByRole('progressbar', { name: 'Artwork playback progress' });
    const valuePath = progress.querySelector<SVGPathElement>('.np-playing-progress__value');
    const trackPath = progress.querySelector<SVGPathElement>('.np-playing-progress__track');
    const updatedPath = 'M 24 24 V 246 C 24 294 90 336 180 336 C 270 336 336 294 336 246 V 24';

    measuredPathLength = 760;
    valuePath?.setAttribute('d', updatedPath);
    trackPath?.setAttribute('d', updatedPath);

    await waitFor(() => expect(valuePath).toHaveAttribute('stroke-dasharray', '760'));
    expect(valuePath?.getAttribute('d')).toBe(trackPath?.getAttribute('d'));
    expect(Number(valuePath?.getAttribute('stroke-dashoffset'))).toBeCloseTo(
      760 * (1 - state.positionMs / state.durationMs),
    );
  });

  it('discards the previous track measurement and measures again after a track switch', () => {
    const { rerender } = render(<NowPlayingScreen />);
    const originalPath = screen.getByRole('progressbar', { name: 'Artwork playback progress' })
      .querySelector<SVGPathElement>('.np-playing-progress__value');
    expect(originalPath).toHaveAttribute('stroke-dasharray', '720');

    measuredPathLength = 840;
    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state: { ...state, currentTrackId: secondTrack.id, positionMs: 102_500, durationMs: 205_000 },
      currentTrack: secondTrack,
      queueTracks: [secondTrack],
      options,
      nowPlayingOpen: true,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });
    rerender(<NowPlayingScreen />);

    const currentPath = screen.getByRole('progressbar', { name: 'Artwork playback progress' })
      .querySelector<SVGPathElement>('.np-playing-progress__value');
    expect(currentPath).toBe(originalPath);
    expect(currentPath).toHaveAttribute('stroke-dasharray', '840');
    expect(Number(currentPath?.getAttribute('stroke-dashoffset'))).toBeCloseTo(420);
  });

  it('measures again when returning to the Playing view after the SVG is unmounted', () => {
    render(<NowPlayingScreen />);
    expect(mockedGetTotalLength).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Album' }));
    expect(screen.queryByRole('progressbar', { name: 'Artwork playback progress' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Playing' }));
    const progress = screen.getByRole('progressbar', { name: 'Artwork playback progress' });
    expect(progress.querySelector('.np-playing-progress__value')).toHaveAttribute('stroke-dasharray', '720');
    expect(mockedGetTotalLength).toHaveBeenCalledTimes(2);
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


  it('uses the current artwork accent for both progress indicators without owning playback time', async () => {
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
    expect(screen.getByRole('progressbar', { name: 'Artwork playback progress' }))
      .toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByRole('dialog', { name: 'Now playing' }).style
      .getPropertyValue('--timeline-progress')).toBe('0%');
  });

  it('clears progress when the playback state belongs to a different track', () => {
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
    expect(screen.getByRole('progressbar', { name: 'Artwork playback progress' }))
      .toHaveAttribute('aria-valuenow', '0');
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
    expect(dialog.querySelector('.np-playing-progress__track')?.getAttribute('d'))
      .toContain('C 20 298 86 340 180 340');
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

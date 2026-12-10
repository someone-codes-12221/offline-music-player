import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryTrack } from '../../types/library';
import type { PlaybackState } from '../../types/music';
import { usePlayback } from './PlaybackContext';
import { NowPlayingScreen } from './NowPlayingScreen';
import { DEFAULT_ARTWORK_ACCENT, getArtworkAccent } from './artworkAccent';
import { findInstrumentalGap, parseLrcText } from './lyrics';
import { normalizePlaybackProgress } from './playbackProgress';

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

  it('uses the supplied 3:04 of 4:01 reference position for both progress indicators', () => {
    const positionMs = 184_000;
    const durationMs = 241_000;
    const expectedProgress = positionMs / durationMs;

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

    const canvas = screen.getByRole('progressbar', { name: 'Artwork playback progress' })
      .parentElement?.querySelector<HTMLCanvasElement>('.np-playing-progress-canvas');
    const dialog = screen.getByRole('dialog', { name: 'Now playing' });

    expect(Number(canvas?.getAttribute('data-progress'))).toBeCloseTo(expectedProgress, 12);
    expect(Number(screen.getByRole('progressbar', { name: 'Artwork playback progress' })
      .getAttribute('aria-valuenow'))).toBeCloseTo(expectedProgress * 100, 10);
    expect(dialog.style.getPropertyValue('--timeline-progress')).toBe((expectedProgress * 100) + '%');
    expect(screen.getByRole('slider', { name: 'Track position' })).toHaveValue(String(positionMs));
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
    const canvas = container.querySelector<HTMLCanvasElement>('.np-playing-progress-canvas');

    expect(canvas).not.toBeNull();
    expect(canvas).toHaveAttribute('data-progress', String(percent / 100));
    expect(canvas).toHaveAttribute('aria-hidden', 'true');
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
    const canvas = screen.getByRole('progressbar', { name: 'Artwork playback progress' })
      .parentElement?.querySelector<HTMLCanvasElement>('.np-playing-progress-canvas');
    expect(canvas).toHaveAttribute('data-progress', '0.6');
  });

  it('keeps the artwork outline and seek bar synchronized through seek, pause, resume, and track changes', () => {
    const { rerender } = render(<NowPlayingScreen />);

    fireEvent.change(screen.getByRole('slider', { name: 'Track position' }), {
      target: { value: '108000' },
    });
    expect(service.seek).toHaveBeenCalledWith(108000);

    const renderPlaybackState = (nextState: PlaybackState, nextTrack: LibraryTrack) => {
      mockedUsePlayback.mockReturnValue({
        service: service as unknown as ReturnType<typeof usePlayback>['service'],
        state: nextState,
        currentTrack: nextTrack,
        queueTracks: [nextTrack],
        options,
        nowPlayingOpen: true,
        openNowPlaying: vi.fn(),
        closeNowPlaying,
        playContext: vi.fn(),
      });
      rerender(<NowPlayingScreen />);
      const canvas = screen.getByRole('progressbar', { name: 'Artwork playback progress' })
        .parentElement?.querySelector<HTMLCanvasElement>('.np-playing-progress-canvas');
      const expectedProgress = normalizePlaybackProgress(nextState.positionMs, nextState.durationMs);
      expect(canvas).toHaveAttribute('data-progress', String(expectedProgress));
      expect(screen.getByRole('slider', { name: 'Track position' }))
        .toHaveValue(String(Math.min(nextState.positionMs, nextState.durationMs)));
      expect(screen.getByRole('dialog', { name: 'Now playing' }).style
        .getPropertyValue('--timeline-progress')).toBe((expectedProgress * 100) + '%');
    };

    const pausedAtSixtyPercent = { ...state, positionMs: 108_000, status: 'paused' as const };
    renderPlaybackState(pausedAtSixtyPercent, track);

    const resumedAtSixtyPercent = { ...pausedAtSixtyPercent, status: 'playing' as const };
    renderPlaybackState(resumedAtSixtyPercent, track);

    const advancedToSeventyFivePercent = { ...resumedAtSixtyPercent, positionMs: 135_000 };
    renderPlaybackState(advancedToSeventyFivePercent, track);

    fireEvent.change(screen.getByRole('slider', { name: 'Track position' }), {
      target: { value: '45000' },
    });
    expect(service.seek).toHaveBeenCalledWith(45_000);
    const soughtBackward = { ...advancedToSeventyFivePercent, positionMs: 45_000 };
    renderPlaybackState(soughtBackward, track);

    const switchedTrackAtZero = {
      ...soughtBackward,
      currentTrackId: secondTrack.id,
      queueTrackIds: [secondTrack.id],
      positionMs: 0,
      durationMs: 205_000,
    };
    renderPlaybackState(switchedTrackAtZero, secondTrack);

    const newTrackAtFiftyPercent = { ...switchedTrackAtZero, positionMs: 102_500 };
    renderPlaybackState(newTrackAtFiftyPercent, secondTrack);
  });

  it('uses the latest shared playback position when Now Playing is reopened', () => {
    const { rerender } = render(<NowPlayingScreen />);

    const latestState = { ...state, positionMs: 90_000 };
    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state: latestState,
      currentTrack: track,
      queueTracks: [track],
      options,
      nowPlayingOpen: false,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });
    rerender(<NowPlayingScreen />);
    expect(screen.queryByRole('dialog', { name: 'Now playing' })).not.toBeInTheDocument();

    mockedUsePlayback.mockReturnValue({
      service: service as unknown as ReturnType<typeof usePlayback>['service'],
      state: latestState,
      currentTrack: track,
      queueTracks: [track],
      options,
      nowPlayingOpen: true,
      openNowPlaying: vi.fn(),
      closeNowPlaying,
      playContext: vi.fn(),
    });
    rerender(<NowPlayingScreen />);

    const canvas = screen.getByRole('progressbar', { name: 'Artwork playback progress' })
      .parentElement?.querySelector<HTMLCanvasElement>('.np-playing-progress-canvas');
    expect(canvas).toHaveAttribute('data-progress', '0.5');
    expect(screen.getByRole('slider', { name: 'Track position' })).toHaveValue('90000');
  });

  it('keeps advanced settings out of the main player until requested', () => {
    render(<NowPlayingScreen />);

    expect(screen.getByRole('button', { name: 'More playback options' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Speed')).not.toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Volume' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'More playback options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'More controls' }));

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
    fireEvent.click(screen.getByRole('button', { name: 'More playback options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Queue/ }));

    expect(screen.getByRole('region', { name: 'Playback queue' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Playback queue' })).getByText('NOW PLAYING')).toBeInTheDocument();
    expect(screen.getByText('Last Light')).toBeInTheDocument();
  });

  it('keeps player views and essential transport controls available at a narrow phone width', () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 });
    try {
      render(<NowPlayingScreen />);
      expect(screen.getByRole('group', { name: 'Player view' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'More playback options' })).toBeInTheDocument();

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
    expect(dialog.querySelector('.np-playing-progress-canvas')).toBeInTheDocument();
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

  it('exposes equalizer presets and crossfade controls inside More controls', () => {
    render(<NowPlayingScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'More playback options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'More controls' }));

    fireEvent.click(screen.getByRole('checkbox', { name: /Crossfade tracks/i }));
    expect(service.updateOptions).toHaveBeenCalledWith({ crossfadeEnabled: true });

    fireEvent.click(screen.getByRole('button', { name: 'Bass Boost' }));
    expect(service.updateOptions).toHaveBeenCalledWith({
      equalizerEnabled: true,
      equalizerPreset: 'bass-boost',
      equalizerBands: [6, 4, 0, -1, -1],
    });
  });

  it('supports pasting synced .lrc lyrics and toggling zen lyrics mode', async () => {
    render(<NowPlayingScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Lyrics' }));

    const pasteBtn = await screen.findByRole('button', { name: /Paste/i });
    fireEvent.click(pasteBtn);

    const dialog = await screen.findByRole('dialog', { name: 'Paste lyrics' });
    const textarea = within(dialog).getByLabelText('Lyrics text');
    fireEvent.change(textarea, {
      target: { value: '[00:05.00]Hello darkness\n[00:12.00]Midnight signal calling' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save lyrics' }));

    await waitFor(() => expect(screen.getByText('Midnight signal calling')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Zen lyrics mode' }));
    expect(screen.getByRole('dialog', { name: 'Now playing' })).toHaveClass('is-lyrics-zen');
    fireEvent.click(screen.getByRole('button', { name: /Show controls/i }));
    expect(screen.getByRole('dialog', { name: 'Now playing' })).not.toHaveClass('is-lyrics-zen');
  });
});

describe('lyrics enhancements', () => {
  it('parses enhanced inline word timestamps and detects instrumental gaps', () => {
    const parsed = parseLrcText('[00:10.00]Hello <00:10.50>world\n[00:22.00]Next verse');
    expect(parsed?.synced).toBe(true);
    expect(parsed?.lines[0]?.text).toBe('Hello world');
    expect(parsed?.lines[0]?.words).toEqual([
      { text: 'Hello', timeMs: 10_000 },
      { text: 'world', timeMs: 10_500 },
    ]);

    const introGap = findInstrumentalGap(parsed!.lines, 4_000, 60_000);
    expect(introGap?.beforeLineIndex).toBe(0);

    const interludeGap = findInstrumentalGap(parsed!.lines, 16_000, 60_000);
    expect(interludeGap?.beforeLineIndex).toBe(1);
    expect(interludeGap?.progress).toBeGreaterThan(0);
  });
});

describe('normalizePlaybackProgress', () => {
  it.each([
    [0, 100_000, 0],
    [25_000, 100_000, 0.25],
    [50_000, 100_000, 0.5],
    [60_000, 100_000, 0.6],
    [75_000, 100_000, 0.75],
    [100_000, 100_000, 1],
    [120_000, 100_000, 1],
    [Number.NaN, 100_000, 0],
    [50_000, 0, 0],
    [50_000, Number.NaN, 0],
    [Number.POSITIVE_INFINITY, 100_000, 0],
    [50_000, Number.POSITIVE_INFINITY, 0],
    [-10_000, 100_000, 0],
    [90_000, 180_000, 0.5],
    [60_000, 120_000, 0.5],
  ])('normalizes position %s ms against duration %s ms', (positionMs, durationMs, expected) => {
    expect(normalizePlaybackProgress(positionMs, durationMs)).toBe(expected);
  });
});

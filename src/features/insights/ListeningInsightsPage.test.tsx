import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackHistoryEntry } from '../../types/music';
import { getAllQualifyingListeningHistory } from '../../services/library/database';
import { loadAllTrackRecords } from '../../services/library/queries';
import { ListeningInsightsPage } from './ListeningInsightsPage';
import { toDateInputValue } from './insights';

vi.mock('../../services/library/database', () => ({
  getAllQualifyingListeningHistory: vi.fn(),
}));

vi.mock('../../services/library/queries', () => ({
  loadAllTrackRecords: vi.fn(),
}));

const mockedGetHistory = vi.mocked(getAllQualifyingListeningHistory);
const mockedLoadTracks = vi.mocked(loadAllTrackRecords);

const today = new Date();
const todayAtEight = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 8);
const yesterdayAtEight = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 8);

const entries: PlaybackHistoryEntry[] = [
  {
    id: 'play-today',
    trackId: 'track-a',
    startedAt: todayAtEight.toISOString(),
    qualifiedAt: new Date(todayAtEight.getTime() + 120_000).toISOString(),
    listenedMs: 90_000,
    totalDurationMs: 120_000,
    completed: false,
    title: 'Morning Signal',
    artist: 'North Window',
    artistIds: ['artist-north'],
    album: 'Night Studies',
  },
  {
    id: 'play-yesterday',
    trackId: 'track-b',
    startedAt: yesterdayAtEight.toISOString(),
    qualifiedAt: new Date(yesterdayAtEight.getTime() + 120_000).toISOString(),
    listenedMs: 180_000,
    totalDurationMs: 240_000,
    completed: false,
    title: 'Open Sky',
    artist: 'Amber Field',
    artistIds: ['artist-amber'],
    album: 'Open Sky',
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetHistory.mockResolvedValue(entries);
  mockedLoadTracks.mockResolvedValue([]);
});

describe('ListeningInsightsPage', () => {
  it('opens on All Time and derives all four overview statistics from local history', async () => {
    render(<ListeningInsightsPage />);

    expect(screen.getByRole('button', { name: 'All Time' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'false');

    await waitFor(() => {
      expect(screen.getByText('4m')).toBeInTheDocument();
      expect(screen.getAllByText('2', { selector: 'strong' })).toHaveLength(3);
    });
    expect(screen.getByText('Tracks Played')).toBeInTheDocument();
    expect(screen.getByText('Artists Played')).toBeInTheDocument();
    expect(screen.getByText('Albums Played')).toBeInTheDocument();
  });

  it('switches chart metric without changing the selected date range', async () => {
    render(<ListeningInsightsPage />);
    await screen.findByText('Tracks Played');

    fireEvent.click(screen.getByRole('button', { name: 'Tracks' }));
    expect(screen.getByRole('img', { name: 'Qualified track plays by period' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All Time' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Time' }));
    expect(screen.getByRole('img', { name: 'Listening time by period' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All Time' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('updates the overview when a date filter is selected', async () => {
    render(<ListeningInsightsPage />);
    await screen.findByText('Tracks Played');

    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => {
      const trackCount = screen.getAllByText('1', { selector: 'strong' });
      expect(trackCount.length).toBeGreaterThan(0);
    });
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows inclusive custom date inputs and updates the selected period', async () => {
    render(<ListeningInsightsPage />);
    await screen.findByText('Tracks Played');

    fireEvent.click(screen.getByRole('button', { name: 'Custom Range' }));
    const start = screen.getByLabelText('Start date');
    const end = screen.getByLabelText('End date');
    const startValue = toDateInputValue(yesterdayAtEight);
    const endValue = toDateInputValue(todayAtEight);
    expect(start).toHaveAttribute('type', 'date');
    expect(end).toHaveAttribute('type', 'date');

    fireEvent.change(start, { target: { value: startValue } });
    fireEvent.change(end, { target: { value: endValue } });
    expect(start).toHaveValue(startValue);
    expect(end).toHaveValue(endValue);
    expect(screen.getAllByText(/—/).length).toBeGreaterThan(0);
  });

  it('keeps an empty local history calm and displays zero statistics', async () => {
    mockedGetHistory.mockResolvedValue([]);
    render(<ListeningInsightsPage />);

    expect(await screen.findByText('No listening in this period yet')).toBeInTheDocument();
    expect(screen.getAllByText('0m')).toHaveLength(1);
    expect(screen.getAllByText('0', { selector: 'strong' })).toHaveLength(3);
  });

  it('handles a local-history read failure without breaking the page', async () => {
    mockedGetHistory.mockRejectedValue(new Error('IndexedDB unavailable'));
    render(<ListeningInsightsPage />);

    expect(await screen.findByText('Listening history is unavailable')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Listening, over time/ })).toBeInTheDocument();
  });

  it('renders the dashboard chart inside a narrow mobile viewport', async () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 320 });
    try {
      render(<ListeningInsightsPage />);
      await screen.findByRole('img', { name: 'Listening time by period' });
      expect(screen.getByLabelText('Listening overview')).toBeInTheDocument();
      expect(screen.getByRole('group', { name: 'Date range' })).toBeInTheDocument();
      expect(screen.getByRole('group', { name: 'Chart metric' })).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
    }
  });
});


function makeRankedEntry(
  id: string,
  trackId: string,
  title: string,
  artist: string,
  album: string,
  listenedMs: number,
  qualifiedAt = todayAtEight.toISOString(),
): PlaybackHistoryEntry {
  return {
    id,
    trackId,
    startedAt: qualifiedAt,
    qualifiedAt,
    listenedMs,
    totalDurationMs: listenedMs * 1.2,
    completed: false,
    title,
    artist,
    artistIds: ['artist-' + trackId],
    album,
  };
}

describe('Listening Insights music rankings', () => {
  it('shows five ranked entries by default and opens the complete ranking', async () => {
    const rankedHistory = [
      makeRankedEntry('a-1', 'track-a', 'Song A', 'Artist A', 'Album A', 80_000),
      makeRankedEntry('a-2', 'track-a', 'Song A', 'Artist A', 'Album A', 80_000),
      makeRankedEntry('b-1', 'track-b', 'Song B', 'Artist B', 'Album B', 300_000),
      ...Array.from({ length: 5 }, (_, index) => {
        const number = index + 3;
        return makeRankedEntry(
          'play-' + number,
          'track-' + number,
          'Song ' + number,
          'Artist ' + number,
          'Album ' + number,
          50_000,
        );
      }),
    ];
    mockedGetHistory.mockResolvedValue(rankedHistory);
    render(<ListeningInsightsPage />);

    const topTracks = await screen.findByRole('region', { name: 'Top Tracks' });
    expect(within(topTracks).getByText('Song A')).toBeInTheDocument();
    expect(within(topTracks).getByText('Song B')).toBeInTheDocument();
    expect(within(topTracks).queryByText('Song 7')).not.toBeInTheDocument();
    expect(within(topTracks).getByRole('button', { name: 'Play Count' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(topTracks).getByRole('button', { name: 'View all 7 tracks' })).toBeInTheDocument();

    fireEvent.click(within(topTracks).getByRole('button', { name: 'View all 7 tracks' }));
    const completeRanking = screen.getByRole('region', { name: 'Top Tracks' });
    expect(within(completeRanking).getByText('Song 7')).toBeInTheDocument();
    expect(within(completeRanking).getAllByRole('listitem')).toHaveLength(7);
  });

  it('reorders each ranking by listening time and keeps that sort when View All opens', async () => {
    const rankedHistory = [
      makeRankedEntry('a-1', 'track-a', 'Song A', 'Artist A', 'Album A', 80_000),
      makeRankedEntry('a-2', 'track-a', 'Song A', 'Artist A', 'Album A', 80_000),
      makeRankedEntry('b-1', 'track-b', 'Song B', 'Artist B', 'Album B', 300_000),
      ...Array.from({ length: 5 }, (_, index) => {
        const number = index + 3;
        return makeRankedEntry(
          'play-' + number,
          'track-' + number,
          'Song ' + number,
          'Artist ' + number,
          'Album ' + number,
          50_000,
        );
      }),
    ];
    mockedGetHistory.mockResolvedValue(rankedHistory);
    render(<ListeningInsightsPage />);

    const topTracks = await screen.findByRole('region', { name: 'Top Tracks' });
    expect(within(topTracks).getAllByRole('listitem')[0]).toHaveTextContent('Song A');
    fireEvent.click(within(topTracks).getByRole('button', { name: 'Listening Time' }));
    expect(within(topTracks).getAllByRole('listitem')[0]).toHaveTextContent('Song B');
    expect(within(topTracks).getByRole('button', { name: 'Listening Time' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(within(topTracks).getByRole('button', { name: 'View all 7 tracks' }));
    const completeRanking = screen.getByRole('region', { name: 'Top Tracks' });
    expect(within(completeRanking).getAllByRole('listitem')[0]).toHaveTextContent('Song B');
    expect(within(completeRanking).getByRole('button', { name: 'Listening Time' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(completeRanking).getByRole('button', { name: 'Play Count' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('updates all ranking groups when the shared date filter changes', async () => {
    const oldTime = yesterdayAtEight.toISOString();
    mockedGetHistory.mockResolvedValue([
      makeRankedEntry('today-play', 'today-track', 'Today Song', 'Today Artist', 'Today Album', 90_000),
      makeRankedEntry('old-play', 'old-track', 'Older Song', 'Older Artist', 'Older Album', 180_000, oldTime),
    ]);
    render(<ListeningInsightsPage />);

    expect(await screen.findByText('Older Song')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));

    await waitFor(() => {
      expect(screen.getByText('Today Song')).toBeInTheDocument();
      expect(screen.queryByText('Older Song')).not.toBeInTheDocument();
      expect(screen.queryByText('Older Artist')).not.toBeInTheDocument();
      expect(screen.queryByText('Older Album')).not.toBeInTheDocument();
    });
  });

  it('keeps track rankings usable when a history snapshot has no metadata', async () => {
    mockedGetHistory.mockResolvedValue([{
      id: 'missing-metadata',
      trackId: 'deleted-track',
      startedAt: todayAtEight.toISOString(),
      qualifiedAt: todayAtEight.toISOString(),
      listenedMs: 90_000,
      totalDurationMs: 100_000,
      completed: false,
    }]);
    render(<ListeningInsightsPage />);

    const topTracks = await screen.findByRole('region', { name: 'Top Tracks' });
    expect(within(topTracks).getByText('Unknown Track')).toBeInTheDocument();
    expect(screen.getByText('No qualifying artists in this period.')).toBeInTheDocument();
    expect(screen.getByText('No qualifying albums in this period.')).toBeInTheDocument();
  });
});

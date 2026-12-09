import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackHistoryEntry } from '../../types/music';
import { getAllQualifyingListeningHistory } from '../../services/library/database';
import { ListeningInsightsPage } from './ListeningInsightsPage';
import { toDateInputValue } from './insights';

vi.mock('../../services/library/database', () => ({
  getAllQualifyingListeningHistory: vi.fn(),
}));

const mockedGetHistory = vi.mocked(getAllQualifyingListeningHistory);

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

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackHistoryEntry } from '../../types/music';
import { getAllQualifyingListeningHistory } from '../../services/library/database';
import { ListeningInsightsPage } from './ListeningInsightsPage';

vi.mock('../../services/library/database', () => ({
  getAllQualifyingListeningHistory: vi.fn(),
}));

const mockedGetHistory = vi.mocked(getAllQualifyingListeningHistory);

const entries: PlaybackHistoryEntry[] = [
  {
    id: 'play-today',
    trackId: 'track-a',
    startedAt: '2026-07-15T08:00:00.000Z',
    qualifiedAt: '2026-07-15T08:02:00.000Z',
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
    startedAt: '2026-07-14T08:00:00.000Z',
    qualifiedAt: '2026-07-14T08:02:00.000Z',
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
      expect(screen.getByText('2', { selector: 'strong' })).toBeInTheDocument();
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
    const start = screen.getByRole('textbox', { name: 'Start date' });
    const end = screen.getByRole('textbox', { name: 'End date' });
    expect(start).toHaveAttribute('type', 'date');
    expect(end).toHaveAttribute('type', 'date');

    fireEvent.change(start, { target: { value: '2026-07-14' } });
    fireEvent.change(end, { target: { value: '2026-07-15' } });
    expect(screen.getByText('14 Jul 2026 — 15 Jul 2026')).toBeInTheDocument();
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
    expect(screen.getByText('Listening,')).toBeInTheDocument();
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

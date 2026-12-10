import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryTrack } from '../../types/library';
import type { PlaybackState } from '../../types/music';
import { usePlayback } from '../../features/playback/PlaybackContext';
import { AppShell } from './AppShell';
import '../../styles/global.css';

vi.mock('../../features/playback/PlaybackContext', () => ({ usePlayback: vi.fn() }));
vi.mock('../../features/playback/NowPlayingScreen', () => ({ NowPlayingScreen: () => null }));

const mockedUsePlayback = vi.mocked(usePlayback);
const track = {
  id: 'dock-track',
  uri: 'local-library://dock-track',
  title: 'Persistent Track',
  artist: 'Test Artist',
} as unknown as LibraryTrack;
const playbackState = {
  status: 'paused',
  positionMs: 12_000,
  durationMs: 180_000,
  isBuffering: false,
} as unknown as PlaybackState;

function renderAppShell(currentTrack: LibraryTrack | null) {
  mockedUsePlayback.mockReturnValue({
    currentTrack,
    state: playbackState,
    service: { play: vi.fn(), pause: vi.fn() },
    openNowPlaying: vi.fn(),
  } as unknown as ReturnType<typeof usePlayback>);

  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<p>Home page</p>} />
          <Route path="library" element={<p>Library page</p>} />
          <Route path="search" element={<p>Search page</p>} />
          <Route path="insights" element={<p>Insights page</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => { vi.clearAllMocks(); });

describe('AppShell mini-player dock', () => {
  it('keeps the mini-player separate from navigation flow across destinations', async () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 });
    try {
      const { container } = renderAppShell(track);
      const footer = container.querySelector('.app-footer');
      const dock = container.querySelector('.mini-player-dock');
      const navigation = container.querySelector('.bottom-navigation');

      expect(dock?.parentElement).toBe(footer);
      expect(dock?.nextElementSibling).toBe(navigation);
      expect(container.querySelector('.app-content')).toHaveClass('app-content--with-mini-player');
      expect(screen.getByRole('complementary', { name: 'Now playing' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Songs' }));
      expect(await screen.findByText('Library page')).toBeInTheDocument();
      expect(container.querySelector('.mini-player-dock')).toBe(dock);
      expect(container.querySelector('.bottom-navigation')).toBe(navigation);

      fireEvent.click(screen.getByRole('link', { name: 'Search' }));
      expect(await screen.findByText('Search page')).toBeInTheDocument();
      expect(container.querySelector('.mini-player-dock')).toBe(dock);
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
    }
  });

  it('opens Listening Insights from the existing navigation panel, not the bottom navigation', async () => {
    const { container } = renderAppShell(null);
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));

    const quickNavigation = screen.getByRole('navigation', { name: 'Quick navigation' });
    const insightsLink = within(quickNavigation).getByRole('link', { name: 'Listening Insights' });
    expect(insightsLink).toHaveAttribute('href', '/insights');
    expect(container.querySelector('.bottom-navigation')?.textContent).not.toContain('Listening Insights');

    fireEvent.click(insightsLink);
    expect(await screen.findByText('Insights page')).toBeInTheDocument();
  });

  it('removes the dock and reserved page space when no track is playing', () => {
    const { container } = renderAppShell(null);
    expect(container.querySelector('.mini-player-dock')).toBeNull();
    expect(container.querySelector('.app-content')).not.toHaveClass('app-content--with-mini-player');
  });

  it('keeps the app content width-constrained at a 320px viewport', () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 320 });

    try {
      const { container } = renderAppShell(null);
      const appContent = container.querySelector<HTMLElement>('.app-content');
      const appFrame = container.querySelector<HTMLElement>('.app-frame');

      expect(appContent).not.toBeNull();
      expect(appFrame).not.toBeNull();
      expect(getComputedStyle(document.documentElement).minWidth).toBe('0');
      expect(getComputedStyle(document.body).minWidth).toBe('0');
      expect(getComputedStyle(appFrame!).minWidth).toBe('0');
      expect(getComputedStyle(appContent!).minWidth).toBe('0');
      expect(getComputedStyle(appContent!).overscrollBehaviorX).toBe('none');
      expect(getComputedStyle(appContent!).overflowY).toBe('auto');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
    }
  });

});

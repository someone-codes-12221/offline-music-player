import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryTrack } from '../../types/library';
import type { PlaybackState } from '../../types/music';
import { usePlayback } from '../../features/playback/PlaybackContext';
import { AppShell } from './AppShell';

vi.mock('../../features/playback/PlaybackContext', () => ({ usePlayback: vi.fn() }));
vi.mock('../../features/playback/NowPlayingScreen', () => ({ NowPlayingScreen: () => null }));
vi.mock('../common/Artwork', () => ({ Artwork: () => <span aria-hidden="true" /> }));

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
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('AppShell mini-player dock', () => {
  it('keeps the mini-player separate from navigation flow on narrow screens and across routes', () => {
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

      fireEvent.click(screen.getByRole('link', { name: 'Library' }));

      expect(screen.getByText('Library page')).toBeInTheDocument();
      expect(container.querySelector('.mini-player-dock')).toBe(dock);
      expect(container.querySelector('.bottom-navigation')).toBe(navigation);
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
    }
  });

  it('removes the dock and reserved page space when no track is playing', () => {
    const { container } = renderAppShell(null);

    expect(container.querySelector('.mini-player-dock')).toBeNull();
    expect(container.querySelector('.app-content')).not.toHaveClass('app-content--with-mini-player');
  });
});

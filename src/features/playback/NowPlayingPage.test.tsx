import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { PlaybackProvider } from './PlaybackContext';
import { NowPlayingPage } from './NowPlayingPage';

describe('NowPlayingPage', () => {
  it('shows a useful empty state when playback has not started', () => {
    render(
      <MemoryRouter>
        <PlaybackProvider>
          <NowPlayingPage />
        </PlaybackProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Nothing playing yet.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /go to your library/i })).toHaveAttribute('href', '/library');
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
  });
});

import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { PlaybackProvider } from './PlaybackContext';
import { MiniPlayer } from './MiniPlayer';

describe('MiniPlayer', () => {
  it('does not occupy space when there is no current track', () => {
    const { container } = render(
      <MemoryRouter>
        <PlaybackProvider>
          <MiniPlayer />
        </PlaybackProvider>
      </MemoryRouter>,
    );

    expect(container.querySelector('.mini-player')).toBeNull();
  });
});

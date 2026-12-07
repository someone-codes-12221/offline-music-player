import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { Track } from '../../types/music';
import { HomePage } from './HomePage';

describe('HomePage', () => {
  it('renders a music dashboard with honest zero counts and empty states', () => {
    render(<MemoryRouter><HomePage /></MemoryRouter>);

    expect(screen.getByRole('heading', { name: 'Recently played' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Most played' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Recently added' })).toBeInTheDocument();
    expect(screen.getByText('Your listening starts here.')).toBeInTheDocument();
    expect(screen.getByText('No new music yet.')).toBeInTheDocument();
    expect(screen.getByText('Songs')).toBeInTheDocument();
    expect(screen.getByText('Albums')).toBeInTheDocument();
    expect(screen.queryByText(/music,|on your terms|explore your library/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/demo artist|sample track/i)).not.toBeInTheDocument();
  });

  it('derives counts and populated sections from supplied library data', () => {
    const tracks: Track[] = [
      { id: 'a', uri: 'local:a', title: 'First track', artistIds: ['artist-1'], addedAt: '2026-01-01', lastPlayedAt: '2026-02-01', playCount: 8 },
      { id: 'b', uri: 'local:b', title: 'Second track', artistIds: ['artist-1'], addedAt: '2026-01-02', lastPlayedAt: '2026-02-02', playCount: 2 },
    ];
    render(
      <MemoryRouter>
        <HomePage tracks={tracks} artists={[{ id: 'artist-1', name: 'An Artist', albumIds: [], trackIds: ['a', 'b'] }]} />
      </MemoryRouter>,
    );

    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getAllByText('An Artist')).toHaveLength(2);
    expect(screen.getByText('First track')).toBeInTheDocument();
    expect(screen.getByText('8')).toBeInTheDocument();
    expect(screen.queryByText('Your listening starts here.')).not.toBeInTheDocument();
  });
});

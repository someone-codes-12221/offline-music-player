import { render, screen, waitFor } from '@testing-library/react';
import { deleteDB } from 'idb';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LibraryTrack } from '../../types/library';
import { openLibraryDatabase, rebuildCollections, resetDatabaseConnectionForTests, saveTrack } from '../../services/library/database';
import type { Track } from '../../types/music';
import { HomePage } from './HomePage';

const storedTrack: LibraryTrack = {
  id: 'home-track',
  uri: 'local-library://home-track',
  title: 'Quiet Orbit',
  artistIds: [],
  fingerprint: 'quiet-orbit',
  fileName: 'quiet-orbit.wav',
  artist: 'North Window',
  album: 'Night Studies',
  format: 'wav',
  fileSize: 2048,
  isFavourite: false,
  addedAt: '2026-04-01T00:00:00.000Z',
};

beforeEach(async () => {
  await resetDatabaseConnectionForTests();
  await deleteDB('local-audio-library');
  await openLibraryDatabase();
});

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

    expect(screen.getAllByText('2')).toHaveLength(2);
    expect(screen.getAllByText('An Artist')).toHaveLength(6);
    expect(screen.getAllByText('First track')).toHaveLength(3);
    expect(screen.getByText('8')).toBeInTheDocument();
    expect(screen.queryByText('Your listening starts here.')).not.toBeInTheDocument();
  });

  it('loads counts and recently added tracks from the persisted local library', async () => {
    await saveTrack(storedTrack);
    await rebuildCollections();
    const { container } = render(<MemoryRouter><HomePage /></MemoryRouter>);

    await waitFor(() => {
      expect(Array.from(container.querySelectorAll('.overview-stat strong')).map((element) => element.textContent)).toEqual(['1', '1', '1', '0']);
      expect(screen.getByText('Quiet Orbit')).toBeInTheDocument();
    });
    expect(screen.getByText('North Window')).toBeInTheDocument();
  });
});

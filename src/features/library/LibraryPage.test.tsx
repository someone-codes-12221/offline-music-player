import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { deleteDB } from 'idb';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LibraryTrack } from '../../types/library';
import {
  openLibraryDatabase, rebuildCollections, resetDatabaseConnectionForTests,
  saveTrack,
} from '../../services/library/database';
import { LibraryPage } from './LibraryPage';
import { PlaybackProvider } from '../playback/PlaybackContext';
import { resetWebPlaybackServiceForTests } from '../../services/playback/WebPlaybackService';

const track: LibraryTrack = {
  id: 'test-track',
  uri: 'local-library://test-track',
  title: 'Midnight Signal',
  artistIds: [],
  fingerprint: 'test-fingerprint',
  fileName: 'midnight-signal.wav',
  artist: 'North Window',
  album: 'Night Studies',
  format: 'wav',
  fileSize: 1024,
  isFavourite: false,
  addedAt: '2026-01-01T00:00:00.000Z',
};

beforeEach(async () => {
  await resetWebPlaybackServiceForTests();
  await resetDatabaseConnectionForTests();
  await deleteDB('local-audio-library');
  await openLibraryDatabase();
});

describe('LibraryPage', () => {
  it('shows the first-time local music setup without fabricated library content', async () => {
    render(<MemoryRouter><PlaybackProvider><LibraryPage /></PlaybackProvider></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: /Bring your collection in/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /SELECT MUSIC FOLDER/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /IMPORT AUDIO FILES/i })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Songs' })).not.toBeInTheDocument();
  });

  it('shows actual imported categories and supports song favourites', async () => {
    await saveTrack(track);
    await rebuildCollections();
    render(<MemoryRouter><PlaybackProvider><LibraryPage /></PlaybackProvider></MemoryRouter>);

    expect(await screen.findByText('Midnight Signal')).toBeInTheDocument();
    for (const category of ['Songs', 'Albums', 'Artists', 'Playlists', 'Favourites']) {
      expect(screen.getByRole('tab', { name: category })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('tab', { name: 'Artists' }));
    expect(screen.getByText('BROWSE / ARTISTS')).toBeInTheDocument();
    expect(screen.getByText('North Window')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Songs' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add song to favourites' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove song from favourites' })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('tab', { name: 'Favourites' }));
    expect(await screen.findByText('SONGS')).toBeInTheDocument();
    expect(screen.getByText('Midnight Signal')).toBeInTheDocument();
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { deleteDB } from 'idb';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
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

function CategoryTestControls() {
  const navigate = useNavigate();
  return (
    <div>
      <button type="button" onClick={() => navigate('/library?type=songs')}>Go to Songs section</button>
      <button type="button" onClick={() => navigate('/library?type=albums')}>Go to Albums section</button>
      <button type="button" onClick={() => navigate('/library?type=artists')}>Go to Artists section</button>
      <button type="button" onClick={() => navigate('/library?type=playlists')}>Go to Playlists section</button>
      <button type="button" onClick={() => navigate('/library?type=favourites')}>Go to Favourites section</button>
    </div>
  );
}

function renderLibraryPage() {
  return render(
    <MemoryRouter initialEntries={['/library?type=songs']}>
      <PlaybackProvider>
        <Routes><Route path="/library" element={<LibraryPage />} /></Routes>
        <CategoryTestControls />
      </PlaybackProvider>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  await resetWebPlaybackServiceForTests();
  await resetDatabaseConnectionForTests();
  await deleteDB('local-audio-library');
  await openLibraryDatabase();
});

describe('LibraryPage', () => {
  it('shows the first-time local music setup without fabricated library content', async () => {
    render(
      <MemoryRouter initialEntries={['/library?type=songs']}>
        <PlaybackProvider><LibraryPage /></PlaybackProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: /Bring your collection in/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /SELECT MUSIC FOLDER/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /IMPORT AUDIO FILES/i })).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('uses clean song rows with swipe-play-next only in songs, plus favourites, collection sheets, and playlists', async () => {
    await saveTrack(track);
    await rebuildCollections();
    const { container } = renderLibraryPage();

    expect(await screen.findByText('Midnight Signal')).toBeInTheDocument();
    expect(screen.getByText('SONGS')).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Shuffle play/i })).toBeInTheDocument();

    // Clean song row removes the 3 inline right-hand action buttons
    expect(screen.queryByRole('button', { name: 'More options for Midnight Signal' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add song to favourites' })).not.toBeInTheDocument();
    expect(container.querySelector('.library-track[data-swipe-song-row="true"]')).toBeInTheDocument();

    // Long-press / context menu opens Track Action Sheet to favourite
    const songRow = screen.getByRole('button', { name: 'Play Midnight Signal' });
    fireEvent.contextMenu(songRow);
    const favAction = await screen.findByRole('button', { name: 'Add song to favourites' });
    fireEvent.click(favAction);

    // Check Albums sheet & Artist view do NOT expose song swipe-to-Play-Next rows
    fireEvent.click(screen.getByRole('button', { name: 'Go to Albums section' }));
    expect(await screen.findByText('ALBUMS')).toBeInTheDocument();
    expect(screen.getByText('Night Studies')).toBeInTheDocument();
    expect(container.querySelector('[data-swipe-song-row="true"]')).toBeNull();

    // Clicking the album card opens the Album Detail sheet
    fireEvent.click(screen.getByText('Night Studies'));
    expect(await screen.findByRole('dialog', { name: 'Night Studies' })).toBeInTheDocument();
    expect(container.querySelector('[data-swipe-song-row="true"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    fireEvent.click(screen.getByRole('button', { name: 'Go to Artists section' }));
    expect(await screen.findByText('ARTISTS')).toBeInTheDocument();
    expect(screen.getByText('North Window')).toBeInTheDocument();
    expect(container.querySelector('[data-swipe-song-row="true"]')).toBeNull();

    // Check Favourites contains the song cleanly without swipe-play-next enabled
    fireEvent.click(screen.getByRole('button', { name: 'Go to Favourites section' }));
    expect(await screen.findByText('SONGS')).toBeInTheDocument();
    expect(screen.getByText('Midnight Signal')).toBeInTheDocument();
    expect(container.querySelector('.library-favourites [data-swipe-song-row="true"]')).toBeNull();

    // Check Playlists creation and track addition
    fireEvent.click(screen.getByRole('button', { name: 'Go to Playlists section' }));
    fireEvent.click(await screen.findByRole('button', { name: /New playlist/i }));
    fireEvent.change(screen.getByLabelText('New playlist name'), { target: { value: 'Late Night' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByRole('dialog', { name: 'Playlist Late Night' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Add songs/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Midnight Signal/i }));
    await waitFor(() => expect(screen.getByText('Added')).toBeInTheDocument());
  });
});

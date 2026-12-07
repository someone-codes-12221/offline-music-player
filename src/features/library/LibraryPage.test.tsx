import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { LibraryPage } from './LibraryPage';

describe('LibraryPage', () => {
  it('starts in the songs section without the oversized introduction', () => {
    render(<MemoryRouter><LibraryPage /></MemoryRouter>);
    expect(screen.queryByRole('heading', { name: 'Library.' })).not.toBeInTheDocument();
    expect(screen.queryByText('Your music, in one place')).not.toBeInTheDocument();
    expect(screen.queryByText('01—05')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Songs' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('BROWSE / SONGS')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No songs yet' })).toBeInTheDocument();
  });

  it('keeps all library categories and changes the empty view when selected', () => {
    render(<MemoryRouter><LibraryPage /></MemoryRouter>);
    for (const category of ['Songs', 'Albums', 'Artists', 'Playlists', 'Favourites']) {
      expect(screen.getByRole('tab', { name: category })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('tab', { name: 'Artists' }));
    expect(screen.getByRole('tab', { name: 'Artists' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('BROWSE / ARTISTS')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No artists yet' })).toBeInTheDocument();
  });
});

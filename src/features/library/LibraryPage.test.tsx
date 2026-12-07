import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { LibraryPage } from './LibraryPage';

describe('LibraryPage', () => {
  it('starts in the songs section', () => {
    render(
      <MemoryRouter>
        <LibraryPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('tab', { name: 'Songs' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'No songs yet' })).toBeInTheDocument();
  });

  it('changes the empty library view when a section is selected', () => {
    render(
      <MemoryRouter>
        <LibraryPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Artists' }));

    expect(screen.getByRole('tab', { name: 'Artists' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'No artists yet' })).toBeInTheDocument();
  });
});

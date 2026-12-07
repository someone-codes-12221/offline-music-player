import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { HomePage } from './HomePage';

describe('HomePage', () => {
  it('renders the editorial home shell without inventing music content', () => {
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /music, on your terms/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Recently played' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Recently added' })).toBeInTheDocument();
    expect(screen.queryByText(/demo artist|sample track/i)).not.toBeInTheDocument();
  });

  it('links the primary action to the library', () => {
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /explore your library/i })).toHaveAttribute('href', '/library');
  });
});

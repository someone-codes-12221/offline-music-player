import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { BottomNavigation } from './BottomNavigation';

function CurrentRoute() {
  const location = useLocation();
  return <output data-testid="current-route">{location.pathname + location.search}</output>;
}

function renderNavigation(initialEntry = '/') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <BottomNavigation />
      <Routes>
        <Route path="/" element={<p>Home destination</p>} />
        <Route path="/library" element={<p>Library destination</p>} />
        <Route path="/search" element={<p>Search destination</p>} />
      </Routes>
      <CurrentRoute />
    </MemoryRouter>,
  );
}

function visibleCategoryLabels(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('.category-navigation__item'))
    .filter((item) => item.getAttribute('aria-hidden') !== 'true')
    .map((item) => item.textContent ?? '');
}

describe('BottomNavigation', () => {
  it('starts with Songs, Albums and Artists and moves a selected category to the left', () => {
    const { container } = renderNavigation();

    expect(visibleCategoryLabels(container)).toEqual(['Songs', 'Albums', 'Artists']);
    expect(screen.getByRole('link', { name: 'Home' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Search' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Artists' }));
    expect(screen.getByTestId('current-route')).toHaveTextContent('/library?type=artists');
    expect(visibleCategoryLabels(container)).toEqual(['Artists', 'Playlists', 'Favourites']);

    fireEvent.click(screen.getByRole('button', { name: 'Favourites' }));
    expect(screen.getByTestId('current-route')).toHaveTextContent('/library?type=favourites');
    expect(visibleCategoryLabels(container)).toEqual(['Favourites', 'Songs', 'Albums']);
  });

  it('swipes to the next category and keeps Home and Search as separate destinations', () => {
    const { container } = renderNavigation();
    const viewport = container.querySelector('.category-navigation');
    expect(viewport).not.toBeNull();

    fireEvent.touchStart(viewport!, { touches: [{ identifier: 1, clientX: 240, clientY: 12 }] });
    fireEvent.touchEnd(viewport!, { changedTouches: [{ identifier: 1, clientX: 160, clientY: 13 }] });

    expect(screen.getByTestId('current-route')).toHaveTextContent('/library?type=albums');
    expect(visibleCategoryLabels(container)).toEqual(['Albums', 'Artists', 'Playlists']);

    fireEvent.click(screen.getByRole('link', { name: 'Search' }));
    expect(screen.getByText('Search destination')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Home' }));
    expect(screen.getByText('Home destination')).toBeInTheDocument();
  });
});

import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { BottomNavigation } from './BottomNavigation';

function CurrentRoute() {
  const location = useLocation();
  return <output data-testid="current-route">{location.pathname + location.search}</output>;
}

function LibraryDestination() {
  const location = useLocation();
  const section = new URLSearchParams(location.search).get('type') ?? 'songs';
  return <p data-testid="library-section">{section}</p>;
}

function renderNavigation(initialEntry = '/') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <BottomNavigation />
      <Routes>
        <Route path="/" element={<p>Home destination</p>} />
        <Route path="/library" element={<LibraryDestination />} />
        <Route path="/search" element={<p>Search destination</p>} />
      </Routes>
      <CurrentRoute />
    </MemoryRouter>,
  );
}

function visibleCategoryLabels(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('.category-navigation__item'))
    .filter((item) => item.getAttribute('aria-hidden') !== 'true')
    .map((item) => item.getAttribute('aria-label') ?? '');
}

describe('BottomNavigation', () => {
  it('starts with Songs, Albums and Artists and moves a selected category to the left', () => {
    const { container } = renderNavigation();

    expect(visibleCategoryLabels(container)).toEqual(['Songs', 'Albums', 'Artists']);
    expect(screen.getByRole('link', { name: 'Home' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Search' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Artists' }));
    fireEvent.transitionEnd(container.querySelector('[data-testid="liquid-navigation-indicator"]')!, { propertyName: 'transform' });
    expect(screen.getByTestId('current-route')).toHaveTextContent('/library?type=artists');
    expect(visibleCategoryLabels(container)).toEqual(['Artists', 'Playlists', 'Favourites']);

    fireEvent.click(screen.getByRole('button', { name: 'Favourites' }));
    fireEvent.transitionEnd(container.querySelector('[data-testid="liquid-navigation-indicator"]')!, { propertyName: 'transform' });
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

  it('uses one liquid indicator and coordinates its travel with category-strip movement', () => {
    const { container } = renderNavigation('/library?type=songs');
    const indicators = container.querySelectorAll('.bottom-navigation__indicator');
    const indicator = container.querySelector<HTMLElement>('[data-testid="liquid-navigation-indicator"]');

    expect(indicators).toHaveLength(1);
    expect(indicator).not.toBeNull();
    expect(indicator).toHaveAttribute('data-active-index', '1');

    fireEvent.click(screen.getByRole('button', { name: 'Artists' }));

    // The spotlight first travels to the tapped icon while the category strip holds.
    expect(indicator).toHaveAttribute('data-active-index', '3');
    expect(visibleCategoryLabels(container)).toEqual(['Songs', 'Albums', 'Artists']);
    expect(screen.getByRole('button', { name: 'Artists' })).toHaveAttribute('aria-current', 'page');

    fireEvent.transitionEnd(indicator!, { propertyName: 'transform' });

    // Then the selected category slides into the leftmost slot with the same marker.
    expect(indicator).toHaveAttribute('data-active-index', '1');
    expect(visibleCategoryLabels(container)).toEqual(['Artists', 'Playlists', 'Favourites']);
    expect(screen.getByTestId('current-route')).toHaveTextContent('/library?type=artists');
  });

  it('initializes the indicator and visible window from a directly opened category route', () => {
    const { container } = renderNavigation('/library?type=favourites');
    const indicator = container.querySelector('[data-testid="liquid-navigation-indicator"]');

    expect(indicator).toHaveAttribute('data-active-index', '1');
    expect(visibleCategoryLabels(container)).toEqual(['Favourites', 'Songs', 'Albums']);
    expect(screen.getByRole('button', { name: 'Favourites' })).toHaveAttribute('aria-current', 'page');
    expect(container.querySelectorAll('.bottom-navigation__indicator')).toHaveLength(1);
  });

  it('keeps navigation immediate when reduced motion is preferred', () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({
        matches: true,
        media: '(prefers-reduced-motion: reduce)',
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }),
    });

    try {
      const { container } = renderNavigation('/library?type=songs');
      const indicator = container.querySelector('[data-testid="liquid-navigation-indicator"]');

      fireEvent.click(screen.getByRole('button', { name: 'Artists' }));

      expect(screen.getByTestId('current-route')).toHaveTextContent('/library?type=artists');
      expect(visibleCategoryLabels(container)).toEqual(['Artists', 'Playlists', 'Favourites']);
      expect(indicator).toHaveAttribute('data-active-index', '1');
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });


  it('loops forward and backward across the Songs/Favourites boundary without empty slots', () => {
    const { container } = renderNavigation('/library?type=songs');
    const viewport = container.querySelector('.category-navigation');
    expect(viewport).not.toBeNull();

    const sequence = ['Songs', 'Albums', 'Artists', 'Playlists', 'Favourites'];
    const swipe = (direction: 'next' | 'previous') => {
      const startX = direction === 'next' ? 240 : 160;
      const endX = direction === 'next' ? 160 : 240;
      fireEvent.touchStart(viewport!, {
        touches: [{ identifier: 1, clientX: startX, clientY: 12 }],
      });
      fireEvent.touchEnd(viewport!, {
        changedTouches: [{ identifier: 1, clientX: endX, clientY: 13 }],
      });
    };

    let selectedIndex = 0;
    for (let step = 0; step < 30; step += 1) {
      swipe('next');
      selectedIndex = (selectedIndex + 1) % sequence.length;

      expect(screen.getByTestId('current-route')).toHaveTextContent(
        '/library?type=' + sequence[selectedIndex]!.toLowerCase(),
      );
      expect(screen.getByTestId('library-section')).toHaveTextContent(
        sequence[selectedIndex]!.toLowerCase(),
      );
      expect(visibleCategoryLabels(container)).toEqual([
        sequence[selectedIndex]!,
        sequence[(selectedIndex + 1) % sequence.length]!,
        sequence[(selectedIndex + 2) % sequence.length]!,
      ]);
      expect(visibleCategoryLabels(container)).toHaveLength(3);
    }

    for (let step = 0; step < 35; step += 1) {
      swipe('previous');
      selectedIndex = (selectedIndex + sequence.length - 1) % sequence.length;

      expect(screen.getByTestId('current-route')).toHaveTextContent(
        '/library?type=' + sequence[selectedIndex]!.toLowerCase(),
      );
      expect(screen.getByTestId('library-section')).toHaveTextContent(
        sequence[selectedIndex]!.toLowerCase(),
      );
      expect(visibleCategoryLabels(container)).toEqual([
        sequence[selectedIndex]!,
        sequence[(selectedIndex + 1) % sequence.length]!,
        sequence[(selectedIndex + 2) % sequence.length]!,
      ]);
    }
  });

  it('handles rapid direction reversals and tap selection without waiting for track transition events', async () => {
    const { container } = renderNavigation('/library?type=songs');
    const viewport = container.querySelector('.category-navigation');
    const swipe = (startX: number, endX: number) => {
      fireEvent.touchStart(viewport!, {
        touches: [{ identifier: 1, clientX: startX, clientY: 12 }],
      });
      fireEvent.touchEnd(viewport!, {
        changedTouches: [{ identifier: 1, clientX: endX, clientY: 13 }],
      });
    };

    swipe(240, 160);
    swipe(160, 240);

    expect(screen.getByTestId('current-route')).toHaveTextContent('/library?type=songs');
    expect(visibleCategoryLabels(container)).toEqual(['Songs', 'Albums', 'Artists']);

    for (let step = 0; step < 12; step += 1) swipe(240, 160);
    await new Promise((resolve) => window.setTimeout(resolve, 1));
    const visibleBeforeTap = visibleCategoryLabels(container);
    const target = visibleBeforeTap[2]!;
    fireEvent.click(screen.getByRole('button', { name: target }));
    fireEvent.transitionEnd(
      container.querySelector('[data-testid="liquid-navigation-indicator"]')!,
      { propertyName: 'transform' },
    );

    expect(screen.getByTestId('current-route')).toHaveTextContent(
      '/library?type=' + target.toLowerCase(),
    );
    expect(visibleCategoryLabels(container)[0]).toBe(target);
    expect(visibleCategoryLabels(container)).toHaveLength(3);
  });

  it('rebases the buffered track while preserving the five-category cycle', () => {
    const { container } = renderNavigation('/library?type=songs');
    const viewport = container.querySelector('.category-navigation');
    const track = container.querySelector<HTMLElement>('.category-navigation__track');
    expect(track).not.toBeNull();

    for (let step = 0; step < 100; step += 1) {
      fireEvent.touchStart(viewport!, {
        touches: [{ identifier: 1, clientX: 240, clientY: 12 }],
      });
      fireEvent.touchEnd(viewport!, {
        changedTouches: [{ identifier: 1, clientX: 160, clientY: 13 }],
      });
    }

    const position = Number(track?.dataset.trackPosition);
    expect(position).toBeGreaterThanOrEqual(10);
    expect(position).toBeLessThanOrEqual(42);
    expect(position % 5).toBe(0);
    expect(visibleCategoryLabels(container)).toEqual(['Songs', 'Albums', 'Artists']);
    expect(screen.getByTestId('current-route')).toHaveTextContent('/library?type=songs');
  });

});

import { useEffect, useRef, useState, type TouchEvent, type TransitionEvent } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { MUSIC_CATEGORY_ITEMS, NAVIGATION_ITEMS } from '../../app/navigation';

const CATEGORY_COUNT = MUSIC_CATEGORY_ITEMS.length;
const CENTER_COPY_START = CATEGORY_COUNT;
const TRACK_ITEMS = Array.from(
  { length: CATEGORY_COUNT * 3 },
  (_, index) => MUSIC_CATEGORY_ITEMS[index % CATEGORY_COUNT]!,
);

interface PendingCategorySelection {
  readonly trackIndex: number;
  readonly indicatorIndex: number;
}

function positiveModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function routeCategoryIndex(search: string): number {
  const requested = new URLSearchParams(search).get('type');
  const index = MUSIC_CATEGORY_ITEMS.findIndex((item) => item.id === requested);
  return index < 0 ? 0 : index;
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function BottomNavigation() {
  const location = useLocation();
  const navigate = useNavigate();
  const isLibraryRoute = location.pathname === '/library';
  const selectedRouteIndex = routeCategoryIndex(location.search);
  const selectedCategory = MUSIC_CATEGORY_ITEMS[selectedRouteIndex];
  const initialIndicatorIndex = isLibraryRoute ? 1 : location.pathname === '/search' ? 4 : 0;
  const [position, setPosition] = useState(
    () => CENTER_COPY_START + (isLibraryRoute ? selectedRouteIndex : 0),
  );
  const [indicatorIndex, setIndicatorIndex] = useState(initialIndicatorIndex);
  const [isRebasing, setIsRebasing] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClick = useRef(false);
  const pendingCategorySelection = useRef<PendingCategorySelection | null>(null);

  const homeItem = NAVIGATION_ITEMS.find((item) => item.id === 'home' && item.visible);
  const searchItem = NAVIGATION_ITEMS.find((item) => item.id === 'search' && item.visible);

  // Keep direct links, refreshes, browser history and in-app routes in sync.
  // A click-driven category change is handled in two coordinated motion stages below.
  useEffect(() => {
    if (pendingCategorySelection.current) return;

    const frame = window.requestAnimationFrame(() => {
      if (isLibraryRoute) {
        const currentCategoryIndex = positiveModulo(position, CATEGORY_COUNT);
        if (currentCategoryIndex !== selectedRouteIndex) {
          const forwardDistance = positiveModulo(
            selectedRouteIndex - currentCategoryIndex,
            CATEGORY_COUNT,
          );
          const shortestDistance = forwardDistance <= CATEGORY_COUNT / 2
            ? forwardDistance
            : forwardDistance - CATEGORY_COUNT;
          setPosition(position + shortestDistance);
        }
        setIndicatorIndex(1);
        return;
      }

      setIndicatorIndex(location.pathname === '/search' ? 4 : 0);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [isLibraryRoute, location.pathname, location.search, position, selectedRouteIndex]);

  const openCategoryAt = (trackIndex: number) => {
    const category = MUSIC_CATEGORY_ITEMS[positiveModulo(trackIndex, CATEGORY_COUNT)];
    if (!category) return;

    const visibleSlot = Math.max(0, Math.min(2, trackIndex - position));
    const destinationIndicatorIndex = 1 + visibleSlot;

    if (
      isLibraryRoute
      && positiveModulo(position, CATEGORY_COUNT) === selectedRouteIndex
      && visibleSlot === 0
    ) {
      return;
    }

    if (prefersReducedMotion() || destinationIndicatorIndex === indicatorIndex) {
      pendingCategorySelection.current = null;
      setPosition(trackIndex);
      setIndicatorIndex(1);
    } else {
      pendingCategorySelection.current = {
        trackIndex,
        indicatorIndex: destinationIndicatorIndex,
      };
      setIndicatorIndex(destinationIndicatorIndex);
    }

    navigate('/library?type=' + category.id);
  };

  const handleIndicatorTransitionEnd = (event: TransitionEvent<HTMLSpanElement>) => {
    if (event.target !== event.currentTarget || event.propertyName !== 'transform') return;

    const pending = pendingCategorySelection.current;
    if (!pending || pending.indicatorIndex !== indicatorIndex) return;

    // Once the spotlight reaches the clicked category, slide the category strip
    // underneath it and bring the same indicator back to the leftmost category slot.
    pendingCategorySelection.current = null;
    setPosition(pending.trackIndex);
    setIndicatorIndex(1);
  };

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    if (touch) touchStart.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStart.current;
    touchStart.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;

    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.abs(deltaX) < 42 || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return;

    event.preventDefault();
    suppressNextClick.current = true;
    window.setTimeout(() => { suppressNextClick.current = false; }, 400);

    const nextPosition = position + (deltaX < 0 ? 1 : -1);
    const category = MUSIC_CATEGORY_ITEMS[positiveModulo(nextPosition, CATEGORY_COUNT)];
    if (!category) return;

    pendingCategorySelection.current = null;
    setPosition(nextPosition);
    setIndicatorIndex(1);
    navigate('/library?type=' + category.id);
  };

  const handleTrackTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.propertyName !== 'transform') return;
    if (position >= CENTER_COPY_START && position < CENTER_COPY_START + CATEGORY_COUNT) return;

    setIsRebasing(true);
    setPosition(CENTER_COPY_START + positiveModulo(position, CATEGORY_COUNT));
    window.requestAnimationFrame(() => setIsRebasing(false));
  };

  return (
    <nav className="bottom-navigation" aria-label="Main navigation">
      <span
        className="bottom-navigation__indicator"
        data-testid="liquid-navigation-indicator"
        data-active-index={indicatorIndex}
        aria-hidden="true"
        style={{ transform: 'translate3d(' + indicatorIndex * 100 + '%, 0, 0)' }}
        onTransitionEnd={handleIndicatorTransitionEnd}
      />

      {homeItem ? (
        <NavLink
          to={homeItem.to}
          end
          aria-label={homeItem.label}
          className={({ isActive }) =>
            'bottom-navigation__destination' + (isActive ? ' is-active' : '')
          }
          onClick={() => {
            pendingCategorySelection.current = null;
            setIndicatorIndex(0);
          }}
        >
          <homeItem.icon size={20} strokeWidth={1.9} aria-hidden="true" />
        </NavLink>
      ) : <span />}

      <div
        className="category-navigation"
        role="group"
        aria-label="Music categories"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => { touchStart.current = null; }}
      >
        <div
          className={'category-navigation__track' + (isRebasing ? ' is-rebasing' : '')}
          style={{ transform: 'translate3d(-' + (position * 100 / (CATEGORY_COUNT * 3)) + '%, 0, 0)' }}
          onTransitionEnd={handleTrackTransitionEnd}
        >
          {TRACK_ITEMS.map((category, index) => {
            const Icon = category.icon;
            const isVisible = index >= position && index < position + 3;
            const isActive = isLibraryRoute && isVisible && category.id === selectedCategory?.id;
            return (
              <button
                key={index}
                className={'category-navigation__item' + (isActive ? ' is-active' : '')}
                type="button"
                aria-label={category.label}
                aria-hidden={!isVisible}
                aria-current={isActive ? 'page' : undefined}
                tabIndex={isVisible ? 0 : -1}
                onClick={() => {
                  if (suppressNextClick.current) {
                    suppressNextClick.current = false;
                    return;
                  }
                  openCategoryAt(index);
                }}
              >
                <Icon size={20} strokeWidth={1.9} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>

      {searchItem ? (
        <NavLink
          to={searchItem.to}
          aria-label={searchItem.label}
          className={({ isActive }) =>
            'bottom-navigation__destination' + (isActive ? ' is-active' : '')
          }
          onClick={() => {
            pendingCategorySelection.current = null;
            setIndicatorIndex(4);
          }}
        >
          <searchItem.icon size={20} strokeWidth={1.9} aria-hidden="true" />
        </NavLink>
      ) : <span />}
    </nav>
  );
}

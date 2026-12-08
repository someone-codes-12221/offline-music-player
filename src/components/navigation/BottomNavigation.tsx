import { useCallback, useEffect, useRef, useState, type TouchEvent, type TransitionEvent } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { MUSIC_CATEGORY_ITEMS, NAVIGATION_ITEMS } from '../../app/navigation';

const CATEGORY_COUNT = MUSIC_CATEGORY_ITEMS.length;
const BUFFER_CYCLES = 11;
const TRACK_ITEM_COUNT = CATEGORY_COUNT * BUFFER_CYCLES;
const CENTER_COPY_START = CATEGORY_COUNT * Math.floor(BUFFER_CYCLES / 2);
const EDGE_BUFFER = CATEGORY_COUNT * 2;
const REBASE_SHIFT = CATEGORY_COUNT * 5;
const MAX_TRACK_POSITION = TRACK_ITEM_COUNT - EDGE_BUFFER - 3;

const TRACK_ITEMS = Array.from({ length: TRACK_ITEM_COUNT }, (_, index) => ({
  category: MUSIC_CATEGORY_ITEMS[index % CATEGORY_COUNT]!,
  cycle: Math.floor(index / CATEGORY_COUNT),
}));

interface PendingCategorySelection {
  readonly trackIndex: number;
  readonly indicatorIndex: number;
  readonly selectionId: number;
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
  const initialPosition = CENTER_COPY_START + (isLibraryRoute ? selectedRouteIndex : 0);

  const [position, setPosition] = useState(initialPosition);
  const positionRef = useRef(initialPosition);
  const [indicatorIndex, setIndicatorIndex] = useState(initialIndicatorIndex);
  const [isRebasing, setIsRebasing] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClick = useRef(false);
  const pendingCategorySelection = useRef<PendingCategorySelection | null>(null);
  const selectionId = useRef(0);
  const rebaseFrame = useRef<number | null>(null);

  const homeItem = NAVIGATION_ITEMS.find((item) => item.id === 'home' && item.visible);
  const searchItem = NAVIGATION_ITEMS.find((item) => item.id === 'search' && item.visible);

  /**
   * Move the virtual track while keeping a full buffer on both sides.
   * The track repeats every five items, so shifting the physical position by
   * five complete cycles preserves the exact visible category sequence.
   */
  const moveTrackTo = useCallback((requestedPosition: number) => {
    let nextPosition = requestedPosition;
    let didRebase = false;

    while (nextPosition < EDGE_BUFFER) {
      nextPosition += REBASE_SHIFT;
      didRebase = true;
    }
    while (nextPosition > MAX_TRACK_POSITION) {
      nextPosition -= REBASE_SHIFT;
      didRebase = true;
    }

    positionRef.current = nextPosition;
    setPosition(nextPosition);

    if (didRebase) {
      setIsRebasing(true);
      if (rebaseFrame.current !== null) {
        window.cancelAnimationFrame(rebaseFrame.current);
      }
      rebaseFrame.current = window.requestAnimationFrame(() => {
        rebaseFrame.current = null;
        setIsRebasing(false);
      });
    }
  }, []);

  useEffect(() => () => {
    if (rebaseFrame.current !== null) {
      window.cancelAnimationFrame(rebaseFrame.current);
    }
  }, []);

  // Synchronise direct links, refreshes and browser history with the carousel.
  // Gesture/click navigation updates positionRef before changing the route, so
  // this only moves the track when an external route change selects another item.
  useEffect(() => {
    if (pendingCategorySelection.current) return;

    const frame = window.requestAnimationFrame(() => {
      if (isLibraryRoute) {
        const currentCategoryIndex = positiveModulo(positionRef.current, CATEGORY_COUNT);
        if (currentCategoryIndex !== selectedRouteIndex) {
          const forwardDistance = positiveModulo(
            selectedRouteIndex - currentCategoryIndex,
            CATEGORY_COUNT,
          );
          const shortestDistance = forwardDistance <= CATEGORY_COUNT / 2
            ? forwardDistance
            : forwardDistance - CATEGORY_COUNT;
          moveTrackTo(positionRef.current + shortestDistance);
        }
        setIndicatorIndex(1);
        return;
      }

      pendingCategorySelection.current = null;
      setIndicatorIndex(location.pathname === '/search' ? 4 : 0);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [isLibraryRoute, location.pathname, location.search, moveTrackTo, selectedRouteIndex]);

  const openCategoryAt = (trackIndex: number) => {
    const visibleSlot = trackIndex - positionRef.current;
    if (visibleSlot < 0 || visibleSlot > 2) return;

    const category = MUSIC_CATEGORY_ITEMS[positiveModulo(trackIndex, CATEGORY_COUNT)];
    if (!category) return;

    if (
      isLibraryRoute
      && positiveModulo(positionRef.current, CATEGORY_COUNT) === selectedRouteIndex
      && visibleSlot === 0
    ) {
      return;
    }

    const destinationIndicatorIndex = 1 + visibleSlot;
    const nextSelectionId = selectionId.current + 1;
    selectionId.current = nextSelectionId;

    if (prefersReducedMotion() || destinationIndicatorIndex === indicatorIndex) {
      pendingCategorySelection.current = null;
      moveTrackTo(trackIndex);
      setIndicatorIndex(1);
    } else {
      pendingCategorySelection.current = {
        trackIndex,
        indicatorIndex: destinationIndicatorIndex,
        selectionId: nextSelectionId,
      };
      setIndicatorIndex(destinationIndicatorIndex);
    }

    navigate('/library?type=' + category.id);
  };

  const handleIndicatorTransitionEnd = (event: TransitionEvent<HTMLSpanElement>) => {
    if (event.target !== event.currentTarget || event.propertyName !== 'transform') return;

    const pending = pendingCategorySelection.current;
    if (!pending || pending.selectionId !== selectionId.current) return;
    if (pending.indicatorIndex !== indicatorIndex) return;

    pendingCategorySelection.current = null;
    moveTrackTo(pending.trackIndex);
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

    // A swipe interrupts any pending icon-tap animation. Updating the ref
    // synchronously means rapid/reversed gestures never use a stale React state.
    pendingCategorySelection.current = null;
    selectionId.current += 1;
    const direction = deltaX < 0 ? 1 : -1;
    const nextPosition = positionRef.current + direction;
    const category = MUSIC_CATEGORY_ITEMS[positiveModulo(nextPosition, CATEGORY_COUNT)];
    if (!category) return;

    moveTrackTo(nextPosition);
    setIndicatorIndex(1);
    navigate('/library?type=' + category.id);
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
            selectionId.current += 1;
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
          data-track-position={position}
          style={{
            transform: 'translate3d(-' + (position * 100 / TRACK_ITEM_COUNT) + '%, 0, 0)',
          }}
        >
          {TRACK_ITEMS.map(({ category, cycle }, index) => {
            const Icon = category.icon;
            const isVisible = index >= position && index < position + 3;
            const isActive = isLibraryRoute && isVisible && category.id === selectedCategory?.id;
            return (
              <button
                key={category.id + '-' + cycle}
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
            selectionId.current += 1;
            setIndicatorIndex(4);
          }}
        >
          <searchItem.icon size={20} strokeWidth={1.9} aria-hidden="true" />
        </NavLink>
      ) : <span />}
    </nav>
  );
}

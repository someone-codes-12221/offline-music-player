import { useEffect, useRef, useState, type TouchEvent, type TransitionEvent } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { MUSIC_CATEGORY_ITEMS, NAVIGATION_ITEMS } from '../../app/navigation';

const CATEGORY_COUNT = MUSIC_CATEGORY_ITEMS.length;
const CENTER_COPY_START = CATEGORY_COUNT;
const TRACK_ITEMS = Array.from(
  { length: CATEGORY_COUNT * 3 },
  (_, index) => MUSIC_CATEGORY_ITEMS[index % CATEGORY_COUNT]!,
);

function positiveModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function routeCategoryIndex(search: string): number {
  const requested = new URLSearchParams(search).get('type');
  const index = MUSIC_CATEGORY_ITEMS.findIndex((item) => item.id === requested);
  return index < 0 ? 0 : index;
}

export function BottomNavigation() {
  const location = useLocation();
  const navigate = useNavigate();
  const isLibraryRoute = location.pathname === '/library';
  const selectedRouteIndex = routeCategoryIndex(location.search);
  const [position, setPosition] = useState(
    () => CENTER_COPY_START + (isLibraryRoute ? selectedRouteIndex : 0),
  );
  const [isRebasing, setIsRebasing] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClick = useRef(false);

  const homeItem = NAVIGATION_ITEMS.find((item) => item.id === 'home' && item.visible);
  const searchItem = NAVIGATION_ITEMS.find((item) => item.id === 'search' && item.visible);

  useEffect(() => {
    if (!isLibraryRoute || positiveModulo(position, CATEGORY_COUNT) === selectedRouteIndex) return;

    const frame = window.requestAnimationFrame(() => {
      setIsRebasing(true);
      setPosition(CENTER_COPY_START + selectedRouteIndex);
      window.requestAnimationFrame(() => setIsRebasing(false));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isLibraryRoute, position, selectedRouteIndex]);

  const openCategoryAt = (trackIndex: number) => {
    const category = MUSIC_CATEGORY_ITEMS[positiveModulo(trackIndex, CATEGORY_COUNT)];
    if (!category) return;
    setPosition(trackIndex);
    navigate('/library?type=' + category.id);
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
    setPosition(nextPosition);
    navigate('/library?type=' + category.id);
  };

  const handleTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.propertyName !== 'transform') return;
    if (position >= CENTER_COPY_START && position < CENTER_COPY_START + CATEGORY_COUNT) return;

    setIsRebasing(true);
    setPosition(CENTER_COPY_START + positiveModulo(position, CATEGORY_COUNT));
    window.requestAnimationFrame(() => setIsRebasing(false));
  };

  return (
    <nav className="bottom-navigation" aria-label="Main navigation">
      {homeItem ? (
        <NavLink
          to={homeItem.to}
          end
          className={({ isActive }) =>
            'bottom-navigation__destination' + (isActive ? ' is-active' : '')
          }
        >
          <homeItem.icon size={17} strokeWidth={1.8} aria-hidden="true" />
          <span>{homeItem.label}</span>
        </NavLink>
      ) : <span />}

      <div
        className={'category-navigation' + (isLibraryRoute ? ' is-category-active' : '')}
        role="group"
        aria-label="Music categories"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => { touchStart.current = null; }}
      >
        <span className="category-navigation__indicator" aria-hidden="true" />
        <div
          className={'category-navigation__track' + (isRebasing ? ' is-rebasing' : '')}
          style={{ transform: 'translate3d(-' + (position * 100 / (CATEGORY_COUNT * 3)) + '%, 0, 0)' }}
          onTransitionEnd={handleTransitionEnd}
        >
          {TRACK_ITEMS.map((category, index) => {
            const Icon = category.icon;
            const isVisible = index >= position && index < position + 3;
            const isActive = isLibraryRoute && index === position;
            return (
              <button
                key={index}
                className={'category-navigation__item' + (isActive ? ' is-active' : '')}
                type="button"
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
                <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>{category.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {searchItem ? (
        <NavLink
          to={searchItem.to}
          className={({ isActive }) =>
            'bottom-navigation__destination' + (isActive ? ' is-active' : '')
          }
        >
          <searchItem.icon size={17} strokeWidth={1.8} aria-hidden="true" />
          <span>{searchItem.label}</span>
        </NavLink>
      ) : <span />}
    </nav>
  );
}

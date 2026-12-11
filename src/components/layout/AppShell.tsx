import { useEffect, useRef, useState, type TouchEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom';
import { AudioLines, FolderPlus, Menu, MoreHorizontal, X } from 'lucide-react';
import { MUSIC_CATEGORY_ITEMS, NAVIGATION_ITEMS } from '../../app/navigation';
import { BottomNavigation } from '../navigation/BottomNavigation';
import { MiniPlayer } from '../../features/playback/MiniPlayer';
import { NowPlayingScreen } from '../../features/playback/NowPlayingScreen';
import { usePlayback } from '../../features/playback/PlaybackContext';
import '../../features/playback/playback.css';

type TransitionDirection = 'next' | 'prev' | 'fade';

const TAB_ROUTES: readonly string[] = [
  '/',
  ...MUSIC_CATEGORY_ITEMS.map((item) => '/library?type=' + item.id),
  '/search',
];

function getTabRouteIndex(pathname: string, search: string): number {
  if (pathname === '/') return 0;
  if (pathname === '/search') return TAB_ROUTES.length - 1;
  if (pathname === '/library') {
    const requestedType = new URLSearchParams(search).get('type');
    const categoryIndex = MUSIC_CATEGORY_ITEMS.findIndex((item) => item.id === requestedType);
    return 1 + (categoryIndex >= 0 ? categoryIndex : 0);
  }
  return -1;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function AppShell() {
  const [panel, setPanel] = useState<'navigation' | 'more' | null>(null);
  const playback = usePlayback();
  const location = useLocation();
  const navigate = useNavigate();
  const currentOutlet = useOutlet();
  const routeKey = location.pathname + location.search;
  const [prevRouteKey, setPrevRouteKey] = useState(routeKey);
  const [prevTabIndex, setPrevTabIndex] = useState(() => getTabRouteIndex(location.pathname, location.search));
  const [displayedRoute, setDisplayedRoute] = useState({ key: routeKey, outlet: currentOutlet });
  const [transitionPhase, setTransitionPhase] = useState<'idle' | 'out' | 'in'>('idle');
  const [transitionDirection, setTransitionDirection] = useState<TransitionDirection>('fade');
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const pendingSwipeDirectionRef = useRef<TransitionDirection | null>(null);
  const swipeTouchRef = useRef<{
    x: number;
    y: number;
    startedAt: number;
    lockedAxis: 'x' | 'y' | null;
    lastDx: number;
  } | null>(null);

  if (routeKey !== prevRouteKey) {
    const nextIndex = getTabRouteIndex(location.pathname, location.search);
    let direction: TransitionDirection = 'fade';
    if (prevTabIndex >= 0 && nextIndex >= 0 && prevTabIndex !== nextIndex) {
      direction = nextIndex > prevTabIndex ? 'next' : 'prev';
    }
    setPrevRouteKey(routeKey);
    setPrevTabIndex(nextIndex);
    if (prefersReducedMotion()) {
      setDisplayedRoute({ key: routeKey, outlet: currentOutlet });
      setTransitionDirection('fade');
      setTransitionPhase('idle');
      setDragOffsetX(0);
      setIsDragging(false);
    } else {
      setTransitionDirection(direction);
      setTransitionPhase('out');
    }
  } else if (transitionPhase === 'idle' && displayedRoute.key === routeKey && displayedRoute.outlet !== currentOutlet) {
    setDisplayedRoute({ key: routeKey, outlet: currentOutlet });
  }

  useEffect(() => {
    if (transitionPhase !== 'out') return undefined;
    const pendingDir = pendingSwipeDirectionRef.current;
    if (pendingDir) {
      pendingSwipeDirectionRef.current = null;
    }
    let enterTimer: number | undefined;
    const swapTimer = window.setTimeout(() => {
      if (pendingDir) setTransitionDirection(pendingDir);
      setDragOffsetX(0);
      setIsDragging(false);
      setDisplayedRoute({ key: routeKey, outlet: currentOutlet });
      setTransitionPhase('in');
      enterTimer = window.setTimeout(() => {
        setTransitionPhase('idle');
      }, 280);
    }, 125);

    return () => {
      window.clearTimeout(swapTimer);
      if (enterTimer !== undefined) window.clearTimeout(enterTimer);
    };
  }, [transitionPhase, routeKey, currentOutlet]);

  const togglePanel = (next: 'navigation' | 'more') => {
    setPanel((current) => (current === next ? null : next));
  };

  const handleContentTouchStart = (event: TouchEvent<HTMLElement>) => {
    if (event.touches.length !== 1 || transitionPhase === 'out') return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [draggable="true"], .recent-carousel, [data-swipe-song-row="true"]')) {
      swipeTouchRef.current = null;
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;
    swipeTouchRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      startedAt: performance.now(),
      lockedAxis: null,
      lastDx: 0,
    };
  };

  const handleContentTouchMove = (event: TouchEvent<HTMLElement>) => {
    const swipe = swipeTouchRef.current;
    const touch = event.touches[0];
    if (!swipe || !touch) return;

    const dx = touch.clientX - swipe.x;
    const dy = touch.clientY - swipe.y;

    if (!swipe.lockedAxis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.25) {
        swipe.lockedAxis = 'x';
        setIsDragging(true);
      } else {
        swipe.lockedAxis = 'y';
        return;
      }
    }

    if (swipe.lockedAxis !== 'x') return;

    const currentIndex = getTabRouteIndex(location.pathname, location.search);
    if (currentIndex < 0) return;

    const movingNext = dx < 0;
    const hasTarget = movingNext ? currentIndex < TAB_ROUTES.length - 1 : currentIndex > 0;
    const resistedDx = hasTarget
      ? Math.max(-120, Math.min(120, dx * 0.55))
      : Math.max(-36, Math.min(36, dx * 0.2));

    swipe.lastDx = dx;
    setDragOffsetX(resistedDx);
  };

  const handleContentTouchEnd = () => {
    const swipe = swipeTouchRef.current;
    swipeTouchRef.current = null;
    if (!swipe || swipe.lockedAxis !== 'x') {
      setIsDragging(false);
      setDragOffsetX(0);
      return;
    }

    const dx = swipe.lastDx;
    const elapsedMs = Math.max(1, performance.now() - swipe.startedAt);
    const velocity = Math.abs(dx) / elapsedMs;
    const currentIndex = getTabRouteIndex(location.pathname, location.search);
    const shouldNavigate = currentIndex >= 0 && (Math.abs(dx) >= 54 || (Math.abs(dx) >= 28 && velocity > 0.36));

    if (shouldNavigate) {
      const targetIndex = dx < 0 ? currentIndex + 1 : currentIndex - 1;
      const targetRoute = TAB_ROUTES[targetIndex];
      if (targetRoute) {
        pendingSwipeDirectionRef.current = dx < 0 ? 'next' : 'prev';
        setPanel(null);
        setIsDragging(false);
        navigate(targetRoute);
        return;
      }
    }

    setIsDragging(false);
    setDragOffsetX(0);
  };

  const pageTransitionClass = [
    'page-transition',
    transitionDirection !== 'fade' ? 'page-transition--directional' : '',
    transitionPhase === 'out' ? 'is-fading-out is-exiting--' + transitionDirection : '',
    transitionPhase === 'in' ? 'is-entering--' + transitionDirection : '',
    isDragging ? 'is-dragging' : '',
  ].filter(Boolean).join(' ');

  const dragOpacity = isDragging
    ? Math.max(0.68, 1 - Math.abs(dragOffsetX) / 300)
    : undefined;

  return (
    <div className="app-shell">
      <div className="ambient-field" aria-hidden="true" />
      <div className="app-frame">
        <header className="app-header">
          <button
            className="app-header__action"
            type="button"
            aria-label={panel === 'navigation' ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={panel === 'navigation'}
            onClick={() => togglePanel('navigation')}
          >
            {panel === 'navigation' ? <X size={21} /> : <Menu size={22} />}
          </button>
          <Link className="app-header__brand" to="/" onClick={() => setPanel(null)}>
            <span className="app-header__mark" aria-hidden="true"><AudioLines size={16} strokeWidth={1.7} /></span>
            <span>SONORA MUSIC PLAYER</span>
          </Link>
          <div className="app-header__actions">
            <Link className="app-header__action" to="/library?sources=1" aria-label="Manage music sources" onClick={() => setPanel(null)}>
              <FolderPlus size={20} />
            </Link>
            <button
              className="app-header__action"
              type="button"
              aria-label="More options"
              aria-expanded={panel === 'more'}
              onClick={() => togglePanel('more')}
            >
              <MoreHorizontal size={22} />
            </button>
          </div>
        </header>

        {panel ? (
          <div className="header-panel" role="region" aria-label="Header options">
            {panel === 'navigation' ? (
              <nav className="header-panel__links" aria-label="Quick navigation">
                {NAVIGATION_ITEMS.filter((item) => item.visible).map((item) => {
                  const Icon = item.icon;
                  return <NavLink key={item.id} to={item.to} onClick={() => setPanel(null)}><Icon size={17} aria-hidden="true" /><span>{item.label}</span></NavLink>;
                })}
              </nav>
            ) : (
              <div className="header-panel__message">
                <span className="privacy-note__dot" aria-hidden="true" />
                <div><strong>Private by design</strong><p>Your music stays in this browser on this device. No account or streaming service.</p></div>
              </div>
            )}
          </div>
        ) : null}

        <main
          className={'app-content' + (playback.currentTrack ? ' app-content--with-mini-player' : '')}
          onTouchStart={handleContentTouchStart}
          onTouchMove={handleContentTouchMove}
          onTouchEnd={handleContentTouchEnd}
          onTouchCancel={handleContentTouchEnd}
        >
          <div
            className={pageTransitionClass}
            style={
              transitionPhase === 'idle' && (isDragging || dragOffsetX !== 0)
                ? { transform: `translate3d(${dragOffsetX}px, 0, 0)`, opacity: dragOpacity }
                : undefined
            }
          >
            {displayedRoute.outlet}
          </div>
        </main>
        <footer className="app-footer">
          {playback.currentTrack ? (
            <div className="mini-player-dock">
              <MiniPlayer
                track={playback.currentTrack}
                state={playback.state}
                service={playback.service}
                onOpen={playback.openNowPlaying}
              />
            </div>
          ) : null}
          <BottomNavigation />
        </footer>
      </div>
      <NowPlayingScreen />
    </div>
  );
}

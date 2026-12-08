import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { AudioLines, Menu, MoreHorizontal, Search, X } from 'lucide-react';
import { NAVIGATION_ITEMS } from '../../app/navigation';
import { BottomNavigation } from '../navigation/BottomNavigation';
import { MiniPlayer } from '../../features/playback/MiniPlayer';
import { NowPlayingScreen } from '../../features/playback/NowPlayingScreen';
import { usePlayback } from '../../features/playback/PlaybackContext';
import '../../features/playback/playback.css';

export function AppShell() {
  const [panel, setPanel] = useState<'navigation' | 'more' | null>(null);
  const playback = usePlayback();

  const togglePanel = (next: 'navigation' | 'more') => {
    setPanel((current) => (current === next ? null : next));
  };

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
            <span>LOCAL AUDIO</span>
          </Link>
          <div className="app-header__actions">
            <Link className="app-header__action" to="/search" aria-label="Search library" onClick={() => setPanel(null)}>
              <Search size={20} />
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

        <main className={'app-content' + (playback.currentTrack ? ' app-content--with-mini-player' : '')}>
          <Outlet />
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

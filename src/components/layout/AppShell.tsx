import { useEffect, useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { AudioLines, Disc3, Menu, Mic2, MoreHorizontal, Music2, Search, X } from 'lucide-react';
import { NAVIGATION_ITEMS } from '../../app/navigation';
import { BottomNavigation } from '../navigation/BottomNavigation';
import { MiniPlayer } from '../../features/playback/MiniPlayer';
import { NowPlayingScreen } from '../../features/playback/NowPlayingScreen';
import { usePlayback } from '../../features/playback/PlaybackContext';
import { Artwork } from '../common/Artwork';
import type { LibrarySnapshot } from '../../types/library';
import { loadLibrarySnapshot, saveRecentSearch } from '../../services/library/database';
import { searchLibrary } from '../../services/library/search';
import '../../features/playback/playback.css';

export function AppShell() {
  const [panel, setPanel] = useState<'navigation' | 'search' | 'more' | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [library, setLibrary] = useState<LibrarySnapshot>();
  const [searchError, setSearchError] = useState('');
  const playback = usePlayback();

  const togglePanel = (next: 'navigation' | 'search' | 'more') => {
    setPanel((current) => (current === next ? null : next));
    if (next === 'search') setSearchError('');
  };

  useEffect(() => {
    if (panel !== 'search') return;
    let active = true;
    void loadLibrarySnapshot().then((snapshot) => {
      if (active) setLibrary(snapshot);
    }).catch(() => {
      if (active) setSearchError('Local library storage could not be opened in this browser.');
    });
    return () => { active = false; };
  }, [panel]);

  const searchResults = library ? searchLibrary(library, searchQuery) : [];
  const onSearchSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (searchQuery.trim()) await saveRecentSearch(searchQuery);
    setPanel('search');
  };

  const resultIcon = (type: string) => type === 'album' ? Disc3 : type === 'artist' ? Mic2 : Music2;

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
            <button
              className="app-header__action"
              type="button"
              aria-label="Search library"
              aria-expanded={panel === 'search'}
              onClick={() => togglePanel('search')}
            >
              <Search size={20} />
            </button>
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
            ) : panel === 'search' ? (
              <div className="header-panel__search">
                <form onSubmit={(event) => void onSearchSubmit(event)}>
                  <Search size={17} aria-hidden="true" />
                  <input autoFocus type="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search songs, albums, artists" aria-label="Search songs, albums and artists" />
                  {searchQuery ? <button type="button" aria-label="Clear search" onClick={() => setSearchQuery('')}><X size={15} /></button> : null}
                </form>
                {searchError ? <p className="header-panel__search-note">{searchError}</p> : null}
                {!searchQuery.trim() && library?.preferences.recentSearches.length ? (
                  <div className="header-panel__recent"><span className="eyebrow">RECENT SEARCHES</span>{library.preferences.recentSearches.map((query) => <button type="button" key={query} onClick={() => setSearchQuery(query)}>{query}</button>)}</div>
                ) : null}
                {searchQuery.trim() ? (
                  <div className="header-panel__results">
                    {searchResults.length ? searchResults.map((item) => {
                      const Icon = resultIcon(item.type);
                      return (
                        <Link key={item.type + item.id} to={'/library?type=' + (item.type === 'artist' ? 'artists' : item.type === 'album' ? 'albums' : 'songs')} onClick={() => setPanel(null)}>
                          <Artwork artworkId={item.artworkId} alt="" className="header-panel__result-art" />
                          <span><strong>{item.title}</strong><small>{item.type.toUpperCase()} · {item.subtitle}</small></span>
                          <Icon size={15} aria-hidden="true" />
                        </Link>
                      );
                    }) : <p className="header-panel__search-note">{library ? 'No matches in your local library.' : 'Opening your local index…'}</p>}
                  </div>
                ) : null}
              </div>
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
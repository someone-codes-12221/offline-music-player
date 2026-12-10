import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Disc3, Mic2, Music2, Play, Search, X } from 'lucide-react';
import { Artwork } from '../../components/common/Artwork';
import type { LibrarySnapshot, LibraryTrack } from '../../types/library';
import { loadLibrarySnapshot, saveRecentSearch } from '../../services/library/database';
import { searchLibrary } from '../../services/library/search';
import { useOptionalPlayback } from '../playback/PlaybackContext';

function resultIcon(type: string) {
  if (type === 'album') return Disc3;
  if (type === 'artist') return Mic2;
  return Music2;
}

export function SearchPage() {
  const playback = useOptionalPlayback();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [library, setLibrary] = useState<LibrarySnapshot>();
  const [loading, setLoading] = useState(true);
  const [searchError, setSearchError] = useState('');

  useEffect(() => {
    let active = true;
    void loadLibrarySnapshot().then((snapshot) => {
      if (active) setLibrary(snapshot);
    }).catch(() => {
      if (active) setSearchError('Local library storage could not be opened in this browser.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const searchResults = library ? searchLibrary(library, searchQuery) : [];

  const onSearchSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;
    try {
      await saveRecentSearch(query);
      setLibrary(await loadLibrarySnapshot());
      setSearchError('');
    } catch {
      setSearchError('This search could not be saved to recent searches.');
    }
  };

  const playMatchedTrack = (trackId: string) => {
    if (!library || !playback) {
      navigate('/library?type=songs');
      return;
    }
    const trackMatches = searchResults
      .filter((entry) => entry.type === 'track')
      .map((entry) => library.tracks.find((track) => track.id === entry.id))
      .filter((track): track is LibraryTrack => Boolean(track));
    const targetList = trackMatches.length ? trackMatches : library.tracks;
    void playback.playContext(targetList, trackId).catch(() => undefined);
  };

  return (
    <div className="page page-enter search-page">
      <div className="section-heading">
        <div><span className="eyebrow">LOCAL INDEX</span><h2>Search</h2></div>
        <span className="section-heading__meta">ON DEVICE</span>
      </div>

      <div className="header-panel__search search-page__content">
        <form onSubmit={(event) => void onSearchSubmit(event)}>
          <Search size={17} aria-hidden="true" />
          <input
            autoFocus
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search songs, albums, artists"
            aria-label="Search songs, albums and artists"
          />
          {searchQuery ? (
            <button type="button" aria-label="Clear search" onClick={() => setSearchQuery('')}><X size={15} /></button>
          ) : null}
        </form>

        {searchError ? <p className="header-panel__search-note" role="status">{searchError}</p> : null}
        {loading ? <p className="header-panel__search-note">Opening your local index…</p> : null}

        {!searchQuery.trim() && library?.preferences.recentSearches.length ? (
          <div className="header-panel__recent">
            <span className="eyebrow">RECENT SEARCHES</span>
            {library.preferences.recentSearches.map((query) => (
              <button type="button" key={query} onClick={() => setSearchQuery(query)}>{query}</button>
            ))}
          </div>
        ) : null}

        {searchQuery.trim() ? (
          <div className="header-panel__results">
            {searchResults.length ? searchResults.map((item) => {
              if (item.type === 'track') {
                return (
                  <button
                    type="button"
                    key={item.type + item.id}
                    className="header-panel__result-btn"
                    onClick={() => playMatchedTrack(item.id)}
                  >
                    <Artwork artworkId={item.artworkId} alt="" className="header-panel__result-art" />
                    <span><strong>{item.title}</strong><small>TRACK · {item.subtitle}</small></span>
                    <Play size={15} fill="currentColor" aria-hidden="true" />
                  </button>
                );
              }
              const Icon = resultIcon(item.type);
              const category = item.type === 'album' ? 'albums' : 'artists';
              return (
                <Link
                  key={item.type + item.id}
                  to={'/library?type=' + category + '&open=' + encodeURIComponent(item.id)}
                >
                  <Artwork artworkId={item.artworkId} alt="" className="header-panel__result-art" />
                  <span><strong>{item.title}</strong><small>{item.type.toUpperCase()} · {item.subtitle}</small></span>
                  <Icon size={15} aria-hidden="true" />
                </Link>
              );
            }) : (
              <p className="header-panel__search-note">
                {library ? 'No matches in your local library.' : 'Opening your local index…'}
              </p>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

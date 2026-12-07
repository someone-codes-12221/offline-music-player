import { useEffect, useState } from 'react';
import { Clock3, Disc3, Headphones, Music2, PlayCircle } from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';
import { SectionHeading } from '../../components/common/SectionHeading';
import type { Album, Artist, Playlist, Track } from '../../types/music';
import type { LibrarySnapshot } from '../../types/library';
import { getArtwork, loadLibrarySnapshot } from '../../services/library/database';
import './home.css';

interface HomePageProps {
  tracks?: readonly Track[];
  albums?: readonly Album[];
  artists?: readonly Artist[];
  playlists?: readonly Playlist[];
}

function artistLabel(track: Track, artistsById: Map<string, Artist>) {
  const names = track.artistIds
    .map((id) => artistsById.get(id)?.name)
    .filter((name): name is string => Boolean(name));
  return names.length > 0 ? names.join(', ') : 'Unknown artist';
}

function addedDate(value?: string) {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function Artwork({ track, size = 'regular' }: { track: Track; size?: 'regular' | 'large' }) {
  const [loadedArtwork, setLoadedArtwork] = useState<{ id: string; url: string }>();
  const artworkId = (track as Track & { artworkId?: string }).artworkId;

  useEffect(() => {
    let url: string | undefined;
    let cancelled = false;
    if (artworkId) {
      void getArtwork(artworkId).then((record) => {
        if (record && !cancelled) {
          url = URL.createObjectURL(record.blob);
          setLoadedArtwork({ id: artworkId, url });
        }
      }).catch(() => undefined);
    }
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [artworkId]);

  const objectUrl = loadedArtwork && loadedArtwork.id === artworkId ? loadedArtwork.url : undefined;

  if (track.artworkUri) {
    return <img className={'track-artwork track-artwork--' + size} src={track.artworkUri} alt="" loading="lazy" />;
  }
  return objectUrl ? (
    <img className={'track-artwork track-artwork--' + size} src={objectUrl} alt="" loading="lazy" decoding="async" />
  ) : (
    <div className={'track-artwork track-artwork--placeholder track-artwork--' + size} aria-hidden="true">
      <Disc3 size={size === 'large' ? 27 : 20} strokeWidth={1.35} />
    </div>
  );
}

export function HomePage({
  tracks = [],
  albums = [],
  artists = [],
  playlists = [],
}: HomePageProps) {
  const [localLibrary, setLocalLibrary] = useState<LibrarySnapshot>();
  useEffect(() => {
    let active = true;
    void loadLibrarySnapshot().then((snapshot) => {
      if (active) setLocalLibrary(snapshot);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const libraryTracks = tracks.length ? tracks : localLibrary?.tracks ?? [];
  const libraryAlbums = albums.length ? albums : localLibrary?.albums ?? [];
  const libraryArtists = artists.length ? artists : localLibrary?.artists ?? [];
  const libraryPlaylists = playlists;
  const artistsById = new Map(libraryArtists.map((artist) => [artist.id, artist]));
  const recentlyPlayed = [...libraryTracks]
    .filter((track) => Boolean(track.lastPlayedAt))
    .sort((a, b) => Date.parse(b.lastPlayedAt ?? '') - Date.parse(a.lastPlayedAt ?? ''))
    .slice(0, 12);
  const mostPlayed = [...libraryTracks]
    .filter((track) => (track.playCount ?? 0) > 0)
    .sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0))
    .slice(0, 5);
  const recentlyAdded = [...libraryTracks]
    .filter((track) => Boolean(track.addedAt))
    .sort((a, b) => Date.parse(b.addedAt ?? '') - Date.parse(a.addedAt ?? ''))
    .slice(0, 5);

  const stats = [
    { label: 'Songs', value: libraryTracks.length, icon: Music2 },
    { label: 'Albums', value: libraryAlbums.length, icon: Disc3 },
    { label: 'Artists', value: libraryArtists.length, icon: Headphones },
    { label: 'Playlists', value: libraryPlaylists.length, icon: PlayCircle },
  ];

  return (
    <div className="page page-enter home-page">
      <section className="library-overview" aria-label="Library overview">
        {stats.map(({ label, value, icon: Icon }) => (
          <div className="overview-stat" key={label}>
            <Icon size={16} strokeWidth={1.55} aria-hidden="true" />
            <strong>{value}</strong>
            <span>{label}</span>
          </div>
        ))}
      </section>

      <section className="home-section home-section--recent" aria-labelledby="recently-played-title">
        <SectionHeading id="recently-played-title" eyebrow="YOUR LISTENING" title="Recently played" />
        {recentlyPlayed.length > 0 ? (
          <div className="recent-carousel" aria-label="Recently played tracks">
            {recentlyPlayed.map((track) => (
              <article className="recent-card" key={track.id}>
                <Artwork track={track} size="large" />
                <h3>{track.title}</h3>
                <p>{artistLabel(track, artistsById)}</p>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Headphones}
            title="Your listening starts here."
            description="Tracks will appear here after you start listening."
            variant="artwork"
          />
        )}
      </section>

      <section className="home-section" aria-labelledby="most-played-title">
        <SectionHeading id="most-played-title" eyebrow="YOUR ROTATION" title="Most played" />
        {mostPlayed.length > 0 ? (
          <div className="track-list">
            {mostPlayed.map((track, index) => (
              <article className="track-row" key={track.id}>
                <span className="track-row__rank">{String(index + 1).padStart(2, '0')}</span>
                <Artwork track={track} />
                <div className="track-row__details">
                  <h3>{track.title}</h3>
                  <p>{artistLabel(track, artistsById)}</p>
                </div>
                <span className="track-row__plays">
                  <strong>{track.playCount}</strong>
                  <small>{track.playCount === 1 ? 'play' : 'plays'}</small>
                </span>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={PlayCircle}
            title="Your favourites will find their rhythm."
            description="Play counts will appear here when listening history is available."
          />
        )}
      </section>

      <section className="home-section home-section--last" aria-labelledby="recently-added-title">
        <SectionHeading id="recently-added-title" eyebrow="NEW IN YOUR LIBRARY" title="Recently added" />
        {recentlyAdded.length > 0 ? (
          <div className="track-list">
            {recentlyAdded.map((track) => (
              <article className="track-row track-row--added" key={track.id}>
                <Artwork track={track} />
                <div className="track-row__details">
                  <h3>{track.title}</h3>
                  <p>{artistLabel(track, artistsById)}</p>
                </div>
                <time className="track-row__date" dateTime={track.addedAt}>
                  {addedDate(track.addedAt)}
                </time>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Clock3}
            title="No new music yet."
            description="Newly imported tracks will appear here."
            variant="artwork"
          />
        )}
      </section>
    </div>
  );
}

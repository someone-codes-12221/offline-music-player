import { useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown, ArrowUp, Check, FolderMinus, Heart, ListMusic, ListPlus,
  Pencil, Play, Plus, Search, Shuffle, Trash2, X,
} from 'lucide-react';
import { Artwork } from '../../components/common/Artwork';
import type { LibraryAlbum, LibraryArtist, LibraryTrack } from '../../types/library';
import type { Playlist } from '../../types/music';

import { formatTrackDuration } from '../../utils/format';

interface CollectionSheetProps {
  kind: 'album' | 'artist';
  album?: LibraryAlbum;
  artist?: LibraryArtist;
  artworkId?: string;
  tracks: LibraryTrack[];
  currentTrackId: string | null;
  onClose: () => void;
  onPlayTrack: (tracks: LibraryTrack[], trackId: string) => void;
  onShufflePlay: (tracks: LibraryTrack[]) => void;
  onToggleFavourite: () => void;
}

function renderInBody(node: ReactNode) {
  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}

export function CollectionDetailSheet({
  kind,
  album,
  artist,
  artworkId,
  tracks,
  currentTrackId,
  onClose,
  onPlayTrack,
  onShufflePlay,
  onToggleFavourite,
}: CollectionSheetProps) {
  const title = kind === 'album' ? (album?.title ?? 'Album') : (artist?.name ?? 'Artist');
  const subtitle = kind === 'album'
    ? (album?.artistName ?? 'Unknown Artist') + (album?.year ? ' · ' + album.year : '')
    : tracks.length + (tracks.length === 1 ? ' song' : ' songs');
  const isFavourite = kind === 'album' ? Boolean(album?.isFavourite) : Boolean(artist?.isFavourite);

  return renderInBody(
    <div className="library-sheet-backdrop library-sheet-backdrop--centered" role="presentation" onClick={onClose}>
      <section
        className="library-sheet library-sheet--floating"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="library-sheet__header">
          <Artwork
            artworkId={artworkId}
            alt={title + ' artwork'}
            className={'library-sheet__art' + (kind === 'artist' ? ' is-artist' : '')}
          />
          <div className="library-sheet__title">
            <span className="eyebrow">{kind.toUpperCase()}</span>
            <h2>{title}</h2>
            <p>{subtitle}</p>
          </div>
          <button type="button" className="library-icon-button" aria-label="Close" onClick={onClose}>
            <X size={19} />
          </button>
        </div>

        <div className="library-sheet__actions">
          <button
            type="button"
            className="library-sheet__primary"
            disabled={!tracks.length}
            onClick={() => { if (tracks[0]) onPlayTrack(tracks, tracks[0].id); }}
          >
            <Play size={15} fill="currentColor" /> Play all
          </button>
          <button
            type="button"
            className="library-sheet__secondary"
            disabled={!tracks.length}
            onClick={() => onShufflePlay(tracks)}
          >
            <Shuffle size={15} /> Shuffle
          </button>
          <button
            type="button"
            className={'library-sheet__icon-pill' + (isFavourite ? ' is-favourite' : '')}
            aria-label={isFavourite ? 'Remove from favourites' : 'Add to favourites'}
            onClick={onToggleFavourite}
          >
            <Heart size={16} fill={isFavourite ? 'currentColor' : 'none'} />
          </button>
        </div>

        <div className="library-sheet__list">
          {tracks.length ? tracks.map((track, index) => {
            const isCurrent = track.id === currentTrackId;
            return (
              <button
                type="button"
                key={track.id}
                className={'library-sheet__track' + (isCurrent ? ' is-current' : '')}
                onClick={() => onPlayTrack(tracks, track.id)}
              >
                <span className="library-sheet__track-index">
                  {String(track.trackNumber ?? index + 1).padStart(2, '0')}
                </span>
                <span className="library-sheet__track-copy">
                  <strong>{track.title}</strong>
                  <small>{track.artist} · {track.album}</small>
                </span>
                <span className="library-track__duration">{formatTrackDuration(track.durationMs)}</span>
              </button>
            );
          }) : (
            <p className="library-sheet__empty">No tracks found.</p>
          )}
        </div>
      </section>
    </div>
  );
}

interface PlaylistSheetProps {
  playlist: Playlist;
  allTracks: LibraryTrack[];
  currentTrackId: string | null;
  onClose: () => void;
  onPlayTrack: (tracks: LibraryTrack[], trackId: string) => void;
  onShufflePlay: (tracks: LibraryTrack[]) => void;
  onRename: (name: string) => Promise<void>;
  onDelete: () => Promise<void>;
  onAddTrack: (trackId: string) => Promise<void>;
  onRemoveTrack: (trackId: string) => Promise<void>;
  onMoveTrack: (trackId: string, direction: 'up' | 'down') => Promise<void>;
}

export function PlaylistDetailSheet({
  playlist,
  allTracks,
  currentTrackId,
  onClose,
  onPlayTrack,
  onShufflePlay,
  onRename,
  onDelete,
  onAddTrack,
  onRemoveTrack,
  onMoveTrack,
}: PlaylistSheetProps) {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(playlist.name);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');

  const trackMap = useMemo(() => new Map(allTracks.map((track) => [track.id, track])), [allTracks]);
  const playlistTracks = useMemo(
    () => playlist.trackIds
      .map((id) => trackMap.get(id))
      .filter((track): track is LibraryTrack => Boolean(track)),
    [playlist.trackIds, trackMap],
  );
  const memberIds = useMemo(() => new Set(playlist.trackIds), [playlist.trackIds]);
  const filteredLibraryTracks = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    if (!q) return allTracks;
    return allTracks.filter((track) =>
      track.title.toLowerCase().includes(q) ||
      track.artist.toLowerCase().includes(q) ||
      track.album.toLowerCase().includes(q),
    );
  }, [allTracks, pickerQuery]);

  const coverArtworkId = playlistTracks.find((track) => track.artworkId)?.artworkId;

  const commitRename = async () => {
    if (draftName.trim() && draftName.trim() !== playlist.name) {
      await onRename(draftName.trim());
    }
    setEditingName(false);
  };

  return renderInBody(
    <div className="library-sheet-backdrop" role="presentation" onClick={onClose}>
      <section
        className="library-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={'Playlist ' + playlist.name}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="library-sheet__header">
          <Artwork artworkId={coverArtworkId} alt={playlist.name + ' artwork'} className="library-sheet__art" />
          <div className="library-sheet__title">
            <span className="eyebrow">PLAYLIST</span>
            {editingName ? (
              <div className="library-sheet__rename-row">
                <input
                  type="text"
                  value={draftName}
                  aria-label="Playlist name"
                  autoFocus
                  onChange={(event) => setDraftName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void commitRename();
                    if (event.key === 'Escape') setEditingName(false);
                  }}
                />
                <button type="button" aria-label="Save playlist name" onClick={() => void commitRename()}>
                  <Check size={15} />
                </button>
              </div>
            ) : (
              <h2>{playlist.name}</h2>
            )}
            <p>{playlistTracks.length} {playlistTracks.length === 1 ? 'song' : 'songs'}</p>
          </div>
          <button
            type="button"
            className="library-icon-button"
            aria-label="Rename playlist"
            onClick={() => {
              setDraftName(playlist.name);
              setEditingName((value) => !value);
            }}
          >
            <Pencil size={16} />
          </button>
          <button type="button" className="library-icon-button" aria-label="Close" onClick={onClose}>
            <X size={19} />
          </button>
        </div>

        <div className="library-sheet__actions">
          <button
            type="button"
            className="library-sheet__primary"
            disabled={!playlistTracks.length}
            onClick={() => { if (playlistTracks[0]) onPlayTrack(playlistTracks, playlistTracks[0].id); }}
          >
            <Play size={15} fill="currentColor" /> Play
          </button>
          <button
            type="button"
            className="library-sheet__secondary"
            disabled={!playlistTracks.length}
            onClick={() => onShufflePlay(playlistTracks)}
          >
            <Shuffle size={15} /> Shuffle
          </button>
          <button
            type="button"
            className={'library-sheet__secondary' + (pickerOpen ? ' is-active' : '')}
            onClick={() => setPickerOpen((value) => !value)}
          >
            <Plus size={15} /> Add songs
          </button>
          <button
            type="button"
            className="library-sheet__icon-pill is-danger"
            aria-label="Delete playlist"
            onClick={() => void onDelete()}
          >
            <Trash2 size={15} />
          </button>
        </div>

        {pickerOpen ? (
          <div className="library-playlist-picker" aria-label="Add songs to playlist">
            <div className="library-playlist-picker__search">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                value={pickerQuery}
                onChange={(event) => setPickerQuery(event.target.value)}
                placeholder="Filter your songs…"
                aria-label="Filter songs to add"
              />
            </div>
            <div className="library-playlist-picker__rows">
              {filteredLibraryTracks.map((track) => {
                const added = memberIds.has(track.id);
                return (
                  <button
                    type="button"
                    key={track.id}
                    className={'library-playlist-picker__row' + (added ? ' is-added' : '')}
                    disabled={added}
                    onClick={() => void onAddTrack(track.id)}
                  >
                    <Artwork artworkId={track.artworkId} alt="" className="library-playlist-picker__art" />
                    <span>
                      <strong>{track.title}</strong>
                      <small>{track.artist}</small>
                    </span>
                    <span className="library-playlist-picker__badge">
                      {added ? <><Check size={13} /> Added</> : <><Plus size={13} /> Add</>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="library-sheet__list">
          {playlistTracks.length ? playlistTracks.map((track, index) => {
            const isCurrent = track.id === currentTrackId;
            return (
              <div key={track.id} className={'library-playlist-track' + (isCurrent ? ' is-current' : '')}>
                <button
                  type="button"
                  className="library-playlist-track__play"
                  onClick={() => onPlayTrack(playlistTracks, track.id)}
                >
                  <Artwork artworkId={track.artworkId} alt="" className="library-playlist-picker__art" />
                  <span className="library-sheet__track-copy">
                    <strong>{track.title}</strong>
                    <small>{track.artist}</small>
                  </span>
                </button>
                <div className="library-playlist-track__controls">
                  <button
                    type="button"
                    className="library-icon-button"
                    disabled={index === 0}
                    aria-label={'Move ' + track.title + ' up'}
                    onClick={() => void onMoveTrack(track.id, 'up')}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    className="library-icon-button"
                    disabled={index === playlistTracks.length - 1}
                    aria-label={'Move ' + track.title + ' down'}
                    onClick={() => void onMoveTrack(track.id, 'down')}
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    className="library-icon-button"
                    aria-label={'Remove ' + track.title + ' from playlist'}
                    onClick={() => void onRemoveTrack(track.id)}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            );
          }) : (
            <p className="library-sheet__empty">No songs in this playlist yet. Tap Add songs above.</p>
          )}
        </div>
      </section>
    </div>
  );
}

interface PlaylistPickerSheetProps {
  selectedCount: number;
  playlists: Playlist[];
  onClose: () => void;
  onAddToPlaylist: (playlistId: string) => Promise<void>;
  onCreatePlaylistWithTracks: (name: string) => Promise<void>;
}

export function PlaylistPickerSheet({
  selectedCount,
  playlists,
  onClose,
  onAddToPlaylist,
  onCreatePlaylistWithTracks,
}: PlaylistPickerSheetProps) {
  const [newPlaylistName, setNewPlaylistName] = useState('');

  return renderInBody(
    <div className="library-sheet-backdrop library-sheet-backdrop--centered" role="presentation" onClick={onClose}>
      <section
        className="library-sheet library-sheet--floating library-sheet--compact"
        role="dialog"
        aria-modal="true"
        aria-label="Add to playlist"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="library-sheet__header">
          <div className="library-sheet__title">
            <span className="eyebrow">PLAYLIST</span>
            <h2>Add {selectedCount} {selectedCount === 1 ? 'song' : 'songs'}</h2>
          </div>
          <button type="button" className="library-icon-button" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="library-action-list">
          <div className="library-playlist-create-inline">
            <input
              type="text"
              placeholder="New playlist name…"
              value={newPlaylistName}
              onChange={(event) => setNewPlaylistName(event.target.value)}
              aria-label="New playlist name"
            />
            <button
              type="button"
              disabled={!newPlaylistName.trim()}
              onClick={() => void onCreatePlaylistWithTracks(newPlaylistName.trim()).then(onClose)}
            >
              Create & add
            </button>
          </div>
          {playlists.map((playlist) => (
            <button
              type="button"
              key={playlist.id}
              onClick={() => void onAddToPlaylist(playlist.id).then(onClose)}
            >
              <ListMusic size={16} />
              <span>{playlist.name}</span>
              <small>{playlist.trackIds.length} tracks</small>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

interface TrackActionSheetProps {
  track: LibraryTrack;
  playlists: Playlist[];
  onClose: () => void;
  onPlayNext: () => Promise<void>;
  onAddToQueue: () => Promise<void>;
  onToggleFavourite: () => Promise<void>;
  onAddToPlaylist: (playlistId: string) => Promise<void>;
  onCreatePlaylistWithTrack: (name: string) => Promise<void>;
  onExclude: () => Promise<void>;
}

export function TrackActionSheet({
  track,
  playlists,
  onClose,
  onPlayNext,
  onAddToQueue,
  onToggleFavourite,
  onAddToPlaylist,
  onCreatePlaylistWithTrack,
  onExclude,
}: TrackActionSheetProps) {
  const [choosingPlaylist, setChoosingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  return renderInBody(
    <div className="library-sheet-backdrop" role="presentation" onClick={onClose}>
      <section
        className="library-sheet library-sheet--compact"
        role="dialog"
        aria-modal="true"
        aria-label={'Options for ' + track.title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="library-sheet__header">
          <Artwork artworkId={track.artworkId} alt="" className="library-sheet__art library-sheet__art--small" />
          <div className="library-sheet__title">
            <h2>{track.title}</h2>
            <p>{track.artist} · {track.album}</p>
          </div>
          <button type="button" className="library-icon-button" aria-label="Close options" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {choosingPlaylist ? (
          <div className="library-action-list">
            <div className="library-playlist-create-inline">
              <input
                type="text"
                placeholder="New playlist name…"
                value={newPlaylistName}
                onChange={(event) => setNewPlaylistName(event.target.value)}
                aria-label="New playlist name"
              />
              <button
                type="button"
                disabled={!newPlaylistName.trim()}
                onClick={() => void onCreatePlaylistWithTrack(newPlaylistName.trim()).then(onClose)}
              >
                Create & add
              </button>
            </div>
            {playlists.map((playlist) => {
              const alreadyIn = playlist.trackIds.includes(track.id);
              return (
                <button
                  type="button"
                  key={playlist.id}
                  disabled={alreadyIn}
                  onClick={() => void onAddToPlaylist(playlist.id).then(onClose)}
                >
                  <ListMusic size={16} />
                  <span>{playlist.name}</span>
                  <small>{alreadyIn ? 'Added' : playlist.trackIds.length + ' tracks'}</small>
                </button>
              );
            })}
            <button type="button" onClick={() => setChoosingPlaylist(false)}>
              <X size={16} /> <span>Back</span>
            </button>
          </div>
        ) : (
          <div className="library-action-list">
            <button type="button" onClick={() => void onPlayNext().then(onClose)}>
              <ListPlus size={16} /> <span>Play next</span>
            </button>
            <button type="button" onClick={() => void onAddToQueue().then(onClose)}>
              <ListMusic size={16} /> <span>Add to queue</span>
            </button>
            <button type="button" onClick={() => void onToggleFavourite().then(onClose)}>
              <Heart size={16} fill={track.isFavourite ? 'currentColor' : 'none'} />
              <span>{track.isFavourite ? 'Remove song from favourites' : 'Add song to favourites'}</span>
            </button>
            <button type="button" onClick={() => setChoosingPlaylist(true)}>
              <Plus size={16} /> <span>Add to playlist</span>
            </button>
            <button type="button" className="is-danger" onClick={() => void onExclude().then(onClose)}>
              <FolderMinus size={16} /> <span>Exclude from library</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

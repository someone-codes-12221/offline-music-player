import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Disc3, Heart, ListMusic, Mic2, MoreHorizontal, Music2, RefreshCw, Play, ListPlus,
  Folder, FolderMinus, FolderPlus, FileAudio, AlertCircle, Check, X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';
import { Artwork } from '../../components/common/Artwork';
import type { LibraryAlbum, LibraryArtist, LibraryFolder, LibrarySnapshot, LibraryTrack, ScanStats } from '../../types/library';
import {
  excludeTrack, loadLibrarySnapshot, removeFolder, setAlbumFavourite,
  setArtistFavourite, setTrackFavourite, toggleFolderExcluded,
} from '../../services/library/database';
import { loadAllTrackRecords } from '../../services/library/queries';
import {
  createFolderRecord, importAudioFiles, scanAllAvailableFolders, scanDirectoryHandle,
  scanReselectedFolder, type ScanProgress,
} from '../../services/library/scanner';
import { SUPPORTED_AUDIO_ACCEPT } from '../../services/library/audioFormats';
import { pickAudioFiles, pickMusicDirectory, requestReadPermission } from '../../platform/web/BrowserFileAccess';
import { usePlayback } from '../playback/PlaybackContext';
import './library.css';

type LibrarySection = 'songs' | 'albums' | 'artists' | 'playlists' | 'favourites';
type PickerMode = 'new-folder' | 'files' | { refreshFolderId: string };
type FileWithPath = File & { webkitRelativePath?: string };

const SECTIONS: Array<{ id: LibrarySection; label: string; icon: LucideIcon }> = [
  { id: 'songs', label: 'Songs', icon: Music2 },
  { id: 'albums', label: 'Albums', icon: Disc3 },
  { id: 'artists', label: 'Artists', icon: Mic2 },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'favourites', label: 'Favourites', icon: Heart },
];

function initialStats(): ScanStats {
  return { discovered: 0, processed: 0, imported: 0, updated: 0, skipped: 0, failed: 0, currentFile: '', errors: [] };
}

function formatDuration(durationMs?: number): string {
  if (!durationMs || !Number.isFinite(durationMs)) return '—:—';
  const seconds = Math.floor(durationMs / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

async function requestPersistentStorage(): Promise<boolean> {
  try { return await navigator.storage?.persist?.() ?? false; } catch { return false; }
}

function storageNotice(): string {
  return ' Browser storage is best-effort on this device and may be cleared by the browser; keep your original music files safe.';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The requested operation could not be completed.';
}

export function LibraryPage() {
  const { service } = usePlayback();
  const [selectedSection, setSelectedSection] = useState<LibrarySection>('songs');
  const [listLimits, setListLimits] = useState<Record<LibrarySection, number>>({
    songs: 80, albums: 80, artists: 80, playlists: 80, favourites: 80,
  });
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSection = searchParams.get('type');
  const activeSection: LibrarySection =
    requestedSection === 'songs' || requestedSection === 'albums' || requestedSection === 'artists'
      ? requestedSection
      : selectedSection;
  const listLimit = listLimits[activeSection];
  const loadMore = () => setListLimits((limits) => ({
    ...limits,
    [activeSection]: limits[activeSection] + 80,
  }));
  const chooseSection = (section: LibrarySection) => {
    setSelectedSection(section);
    if (searchParams.has('type')) {
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.delete('type');
        return next;
      }, { replace: true });
    }
  };
  const [snapshot, setSnapshot] = useState<LibrarySnapshot>();
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [scanStats, setScanStats] = useState<ScanStats>(initialStats);
  const [notice, setNotice] = useState('');
  const [sourceManagerOpen, setSourceManagerOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<PickerMode | null>(null);
  const [openTrackMenu, setOpenTrackMenu] = useState<string | null>(null);
  const [showExcluded, setShowExcluded] = useState(false);
  const [excludedTracks, setExcludedTracks] = useState<LibraryTrack[]>([]);
  const directoryInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const touchStart = useRef<number | null>(null);

  const refreshView = async () => {
    const next = await loadLibrarySnapshot();
    setSnapshot(next);
  };

  useEffect(() => {
    let active = true;
    void loadLibrarySnapshot().then((result) => {
      if (active) setSnapshot(result);
    }).catch((error: unknown) => {
      if (active) setNotice('Local library storage is unavailable: ' + errorMessage(error));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const runOperation = async (operation: (onProgress: ScanProgress) => Promise<ScanStats>, completedLabel: string) => {
    setScanning(true);
    setNotice('Preparing your local music…');
    setScanStats(initialStats());
    try {
      const result = await operation((progress) => setScanStats(progress));
      setScanStats(result);
      await refreshView();
      setNotice(completedLabel);
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setScanning(false);
    }
  };

  const addFolder = async () => {
    try {
      const handle = await pickMusicDirectory();
      if (handle) {
        const permission = await requestReadPermission(handle);
        if (permission !== 'granted') {
          setNotice('Folder permission was not granted. Nothing was imported.');
          return;
        }
        const persistent = await requestPersistentStorage();
        const folder = await createFolderRecord(handle.name, 'handle', handle);
        setSourceManagerOpen(true);
        await runOperation((progress) => scanDirectoryHandle(folder, progress), 'Folder scan complete.');
        if (!persistent) setNotice((current) => current + storageNotice());
        return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setNotice(errorMessage(error));
      return;
    }

    setPickerMode('new-folder');
    const input = directoryInput.current;
    if (input) {
      input.value = '';
      input.setAttribute('webkitdirectory', '');
      input.setAttribute('directory', '');
      input.click();
    }
  };

  const importFiles = async () => {
    try {
      const handles = await pickAudioFiles();
      if (handles) {
        const entries = await Promise.all(handles.map(async (handle) => ({
          file: await handle.getFile(),
          relativePath: handle.name,
          handle,
        })));
        const persistent = await requestPersistentStorage();
        await runOperation((progress) => importAudioFiles(entries, progress), 'File import complete.');
        if (!persistent) setNotice((current) => current + storageNotice());
        return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setNotice(errorMessage(error));
      return;
    }
    setPickerMode('files');
    if (fileInput.current) {
      fileInput.current.value = '';
      fileInput.current.click();
    }
  };

  const onDirectoryInput = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []) as FileWithPath[];
    event.currentTarget.value = '';
    const mode = pickerMode;
    setPickerMode(null);
    if (!files.length || !mode || mode === 'files') return;
    if (!files.some((file) => file.webkitRelativePath?.includes('/'))) {
      setNotice('This browser did not provide folder paths. Use Import Audio Files or try a browser with folder selection support.');
      return;
    }

    if (mode === 'new-folder') {
      const folderName = files[0]?.webkitRelativePath?.split('/')[0] || 'Selected music folder';
      const folder = await createFolderRecord(folderName, 'reselect');
      await requestPersistentStorage();
      await runOperation((progress) => scanReselectedFolder(folder.id, files, progress), 'Folder import complete. This browser will ask you to reselect it for future refreshes.');
    } else {
      await runOperation((progress) => scanReselectedFolder(mode.refreshFolderId, files, progress), 'Folder refresh complete.');
    }
  };

  const onFileInput = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    setPickerMode(null);
    if (!files.length) return;
    const persistent = await requestPersistentStorage();
    const entries = files.map((file) => ({ file, relativePath: file.name }));
    await runOperation((progress) => importAudioFiles(entries, progress), 'File import complete. Audio copies are stored locally in this browser.');
    if (!persistent) setNotice((current) => current + storageNotice());
  };

  const refreshLibrary = async () => {
    setScanning(true);
    setNotice('Refreshing configured music folders…');
    setScanStats(initialStats());
    try {
      const result = await scanAllAvailableFolders((progress) => setScanStats(progress));
      setScanStats(result.stats);
      await refreshView();
      setNotice(result.needsReselection.length
        ? 'Reselect these folders to refresh them: ' + result.needsReselection.map((folder) => folder.name).join(', ')
        : 'Library refresh complete.');
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setScanning(false);
    }
  };

  const refreshReselectedFolder = (folder: LibraryFolder) => {
    setPickerMode({ refreshFolderId: folder.id });
    if (directoryInput.current) {
      directoryInput.current.value = '';
      directoryInput.current.setAttribute('webkitdirectory', '');
      directoryInput.current.setAttribute('directory', '');
      directoryInput.current.click();
    }
  };

  const toggleFolder = async (folder: LibraryFolder) => {
    await toggleFolderExcluded(folder.id, !folder.excluded);
    await refreshView();
  };

  const deleteFolderSource = async (folder: LibraryFolder) => {
    await removeFolder(folder.id);
    await refreshView();
    setNotice('Source removed. Your original music files and already imported library entries were not deleted.');
  };

  const toggleTrack = async (track: LibraryTrack) => {
    await setTrackFavourite(track.id, !track.isFavourite);
    await refreshView();
  };

  const toggleAlbum = async (album: LibraryAlbum) => {
    await setAlbumFavourite(album.id, !album.isFavourite);
    await refreshView();
  };

  const toggleArtist = async (artist: LibraryArtist) => {
    await setArtistFavourite(artist.id, !artist.isFavourite);
    await refreshView();
  };

  const excludeOneTrack = async (track: LibraryTrack) => {
    await excludeTrack(track.id, true);
    setOpenTrackMenu(null);
    await refreshView();
    setNotice('Track excluded from the visible library. The source file was not deleted.');
  };

  const restoreTrack = async (id: string) => {
    await excludeTrack(id, false);
    setExcludedTracks((items) => items.filter((item) => item.id !== id));
    await refreshView();
  };

  const loadExcludedTracks = async () => {
    const preferences = snapshot?.preferences;
    const all = await loadAllTrackRecords();
    const excluded = new Set(preferences?.excludedTrackIds ?? []);
    setExcludedTracks(all.filter((track) => excluded.has(track.id)));
    setShowExcluded(true);
  };

  const visibleTracks = snapshot?.tracks ?? [];
  const orderedTracks = (ids: string[]) => ids
    .map((id) => visibleTracks.find((track) => track.id === id))
    .filter((track): track is LibraryTrack => Boolean(track))
    .sort((first, second) => (first.discNumber ?? 1) - (second.discNumber ?? 1)
      || (first.trackNumber ?? 0) - (second.trackNumber ?? 0));
  const playTrackFromList = (track: LibraryTrack) => {
    const context = activeSection === 'favourites'
      ? visibleTracks.filter((item) => item.isFavourite)
      : visibleTracks;
    void service.playTracks(context, track.id);
  };
  const playAlbum = (album: LibraryAlbum) => {
    const tracks = orderedTracks(album.trackIds);
    if (tracks.length) void service.playTracks(tracks, tracks[0]?.id);
  };
  const playArtist = (artist: LibraryArtist) => {
    const tracks = orderedTracks(artist.trackIds);
    if (tracks.length) void service.playTracks(tracks, tracks[0]?.id);
  };
  const progressPercent = scanStats.discovered ? Math.round((scanStats.processed / scanStats.discovered) * 100) : 0;
  const hasSources = Boolean(snapshot?.folders.length || visibleTracks.length || snapshot?.preferences.excludedTrackIds.length);

  const renderTrack = (track: LibraryTrack) => (
    <article className="library-track" key={track.id}>
      <Artwork artworkId={track.artworkId} alt={track.album + ' artwork'} className="library-track__art" />
      <div className="library-track__copy">
        <strong>{track.title}</strong>
        <span>{track.artist} <i>·</i> {track.album}</span>
      </div>
      <span className="library-track__duration">{formatDuration(track.durationMs)}</span>
      <button className="library-icon-button library-track-play" type="button" aria-label={'Play ' + track.title} onClick={() => playTrackFromList(track)}>
        <Play size={16} fill="currentColor" />
      </button>
      <button className={'library-icon-button' + (track.isFavourite ? ' is-favourite' : '')} type="button" aria-label={track.isFavourite ? 'Remove song from favourites' : 'Add song to favourites'} onClick={() => void toggleTrack(track)}>
        <Heart size={17} fill={track.isFavourite ? 'currentColor' : 'none'} />
      </button>
      <button className="library-icon-button" type="button" aria-label={'More options for ' + track.title} aria-expanded={openTrackMenu === track.id} onClick={() => setOpenTrackMenu(openTrackMenu === track.id ? null : track.id)}>
        <MoreHorizontal size={19} />
      </button>
      {openTrackMenu === track.id ? (
        <div className="library-track__menu">
          <button type="button" onClick={() => void service.enqueue([track], 'end')}><ListPlus size={15} /> Add to queue</button>
          <button type="button" onClick={() => void service.enqueue([track], 'next')}><Play size={15} /> Play next</button>
          <button type="button" onClick={() => void excludeOneTrack(track)}><FolderMinus size={15} /> Exclude from library</button>
          <span>Original audio file stays untouched.</span>
        </div>
      ) : null}
    </article>
  );

  const renderAlbum = (album: LibraryAlbum) => (
    <article className="library-collection" key={album.id}>
      <Artwork artworkId={album.artworkId} alt={album.title + ' artwork'} className="library-collection__art" />
      <div className="library-collection__copy">
        <strong>{album.title}</strong>
        <span>{album.artistName}</span>
        <small>{album.trackCount} {album.trackCount === 1 ? 'track' : 'tracks'}</small>
      </div>
      <button className="library-icon-button library-collection-play" type="button" aria-label={'Play album ' + album.title} onClick={() => playAlbum(album)}>
        <Play size={15} fill="currentColor" />
      </button>
      <button className={'library-icon-button' + (album.isFavourite ? ' is-favourite' : '')} type="button" aria-label={album.isFavourite ? 'Remove album from favourites' : 'Add album to favourites'} onClick={() => void toggleAlbum(album)}>
        <Heart size={16} fill={album.isFavourite ? 'currentColor' : 'none'} />
      </button>
    </article>
  );

  const renderArtist = (artist: LibraryArtist) => {
    const artworkId = visibleTracks.find((track) => track.artistIds.includes(artist.id) && track.artworkId)?.artworkId;
    return (
      <article className="library-collection library-collection--artist" key={artist.id}>
        <Artwork artworkId={artworkId} alt={artist.name + ' artwork'} className="library-collection__art" />
        <div className="library-collection__copy">
          <strong>{artist.name}</strong>
          <span>{artist.trackIds.length} {artist.trackIds.length === 1 ? 'song' : 'songs'}</span>
        </div>
        <button className="library-icon-button library-collection-play" type="button" aria-label={'Play artist ' + artist.name} onClick={() => playArtist(artist)}>
          <Play size={15} fill="currentColor" />
        </button>
        <button className={'library-icon-button' + (artist.isFavourite ? ' is-favourite' : '')} type="button" aria-label={artist.isFavourite ? 'Remove artist from favourites' : 'Add artist to favourites'} onClick={() => void toggleArtist(artist)}>
          <Heart size={16} fill={artist.isFavourite ? 'currentColor' : 'none'} />
        </button>
      </article>
    );
  };

  const isEmptySetup = !loading && !hasSources && visibleTracks.length === 0;

  return (
    <div
      className="page page-enter library-page"
      onTouchStart={(event) => { touchStart.current = event.touches[0]?.clientY ?? null; }}
      onTouchEnd={(event) => {
        const end = event.changedTouches[0]?.clientY;
        if (touchStart.current !== null && end !== undefined && end - touchStart.current > 84 && window.scrollY <= 0 && !scanning) void refreshLibrary();
        touchStart.current = null;
      }}
    >
      <input ref={directoryInput} className="library-hidden-input" type="file" multiple onChange={(event) => void onDirectoryInput(event)} />
      <input ref={fileInput} className="library-hidden-input" type="file" multiple accept={SUPPORTED_AUDIO_ACCEPT} onChange={(event) => void onFileInput(event)} />

      <div className="library-toolbar">
        <span className="eyebrow">{visibleTracks.length.toString().padStart(2, '0')} TRACKS IN YOUR LIBRARY</span>
        <div className="library-toolbar__actions">
          <button className="library-quiet-action" type="button" onClick={() => setSourceManagerOpen((open) => !open)} aria-expanded={sourceManagerOpen}>
            <Folder size={15} /> Sources
          </button>
          <button className="library-quiet-action" type="button" onClick={() => void refreshLibrary()} disabled={scanning}>
            <RefreshCw size={15} className={scanning ? 'is-spinning' : ''} /> Refresh
          </button>
        </div>
      </div>

      {sourceManagerOpen ? (
        <section className="library-source-panel" aria-label="Library sources">
          <div className="library-source-panel__heading">
            <div><span className="eyebrow">LOCAL SOURCES</span><h2>Music locations</h2></div>
            <button className="library-icon-button" type="button" aria-label="Close sources" onClick={() => setSourceManagerOpen(false)}><X size={18} /></button>
          </div>
          <p className="library-source-panel__note">Removing a source only stops future scans. It never deletes your original audio files or imported library entries.</p>
          <div className="library-source-actions">
            <button type="button" onClick={() => void addFolder()}><FolderPlus size={16} /> Add folder</button>
            <button type="button" onClick={() => void importFiles()}><FileAudio size={16} /> Import audio files</button>
          </div>
          {snapshot?.folders.length ? snapshot.folders.map((folder) => (
            <div className="library-folder-row" key={folder.id}>
              <Folder size={17} />
              <div><strong>{folder.name}</strong><span>{folder.accessMode === 'handle' ? 'Saved folder access' : 'Reselect folder to refresh'}{folder.excluded ? ' · Excluded' : ''}</span></div>
              <button type="button" onClick={() => void toggleFolder(folder)}>{folder.excluded ? 'Include' : 'Exclude'}</button>
              {folder.accessMode === 'reselect' ? <button type="button" onClick={() => refreshReselectedFolder(folder)}>Reselect</button> : null}
              <button className="library-remove-source" type="button" aria-label={'Remove ' + folder.name} onClick={() => void deleteFolderSource(folder)}><X size={15} /></button>
            </div>
          )) : <p className="library-source-panel__empty">No folders configured. Imported individual files remain stored below this app's library.</p>}
          <button className="library-restore-toggle" type="button" onClick={() => { if (showExcluded) setShowExcluded(false); else void loadExcludedTracks(); }}>{showExcluded ? 'Hide excluded tracks' : 'Restore excluded tracks'}</button>
          {showExcluded ? (
            <div className="library-excluded-list">
              {excludedTracks.length ? excludedTracks.map((track) => (
                <div key={track.id}><span>{track.title} <small>· {track.artist}</small></span><button type="button" onClick={() => void restoreTrack(track.id)}>Restore</button></div>
              )) : <p>No excluded tracks.</p>}
            </div>
          ) : null}
        </section>
      ) : null}

      {scanning ? (
        <section className="library-scan-panel" aria-live="polite">
          <div className="library-scan-panel__visual" aria-hidden="true"><span /><span /><span /><span /><span /></div>
          <div className="library-scan-panel__copy">
            <strong>Reading your music</strong>
            <span>{scanStats.currentFile || 'Preparing local files'}</span>
          </div>
          <div className="library-scan-panel__progress"><span style={{ width: progressPercent + '%' }} /></div>
          <div className="library-scan-panel__stats">
            <span>{scanStats.processed} / {scanStats.discovered} processed</span>
            <span>{scanStats.imported} added · {scanStats.skipped} skipped · {scanStats.failed} failed</span>
          </div>
        </section>
      ) : null}

      {notice ? <p className="library-notice" role="status"><Check size={14} /> {notice}</p> : null}

      {loading ? <p className="library-loading">Opening your local library…</p> : null}

      {isEmptySetup ? (
        <section className="library-setup">
          <div className="library-setup__art" aria-hidden="true"><span className="library-setup__disc"><span /></span><span className="library-setup__orbit" /></div>
          <span className="eyebrow">YOUR MUSIC, LOCALLY</span>
          <h1 aria-label="Bring your collection in.">Bring your<br /><em>collection</em> in.</h1>
          <p>Choose a music folder or import audio files. Your music stays in this browser on this device—nothing is uploaded.</p>
          <div className="library-setup__actions">
            <button type="button" onClick={() => void addFolder()}><FolderPlus size={17} /> SELECT MUSIC FOLDER</button>
            <button type="button" onClick={() => void importFiles()}><FileAudio size={17} /> IMPORT AUDIO FILES</button>
          </div>
          <small>MP3 · FLAC · WAV · M4A · AAC · OGG</small>
          <p className="library-setup__compat">Folder access depends on your browser. When persistent folder access is unavailable, you'll be asked to reselect the folder when refreshing.</p>
        </section>
      ) : (
        <>
          <div className="library-tabs-wrap">
            <div className="library-tabs" role="tablist" aria-label="Library sections">
              {SECTIONS.map((section) => {
                const Icon = section.icon;
                const active = section.id === activeSection;
                return (
                  <button key={section.id} id={'tab-' + section.id} type="button" role="tab" aria-selected={active} aria-controls="library-panel" className={'library-tab' + (active ? ' is-active' : '')} onClick={() => chooseSection(section.id)}>
                    <Icon size={16} strokeWidth={1.65} aria-hidden="true" /><span>{section.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <section className="library-panel" id="library-panel" role="tabpanel" aria-labelledby={'tab-' + activeSection} tabIndex={0}>
            <div className="library-panel__topline">
              <span className="eyebrow">BROWSE / {activeSection.toUpperCase()}</span>
              <span className="library-panel__count">{activeSection === 'songs' ? visibleTracks.length : activeSection === 'albums' ? snapshot?.albums.length ?? 0 : activeSection === 'artists' ? snapshot?.artists.length ?? 0 : activeSection === 'favourites' ? 'SAVED' : '—'}</span>
            </div>

            {activeSection === 'songs' ? (
              visibleTracks.length ? <><div className="library-track-list">{visibleTracks.slice(0, listLimit).map(renderTrack)}</div>{visibleTracks.length > listLimit ? <button className="library-load-more" type="button" onClick={loadMore}>LOAD MORE TRACKS</button> : null}</>
                : <EmptyState icon={Music2} title="No songs yet" description="Add a music folder or import audio files to build your local collection." />
            ) : null}

            {activeSection === 'albums' ? (
              snapshot?.albums.length ? <><div className="library-collection-grid">{snapshot.albums.slice(0, listLimit).map(renderAlbum)}</div>{snapshot.albums.length > listLimit ? <button className="library-load-more" type="button" onClick={() => loadMore}>LOAD MORE ALBUMS</button> : null}</>
                : <EmptyState icon={Disc3} title="No albums yet" description="Albums are grouped from the metadata in your imported music." variant="artwork" />
            ) : null}

            {activeSection === 'artists' ? (
              snapshot?.artists.length ? <><div className="library-collection-grid">{snapshot.artists.slice(0, listLimit).map(renderArtist)}</div>{snapshot.artists.length > listLimit ? <button className="library-load-more" type="button" onClick={() => loadMore}>LOAD MORE ARTISTS</button> : null}</>
                : <EmptyState icon={Mic2} title="No artists yet" description="Artists are gathered from the music stored in your library." variant="artwork" />
            ) : null}

            {activeSection === 'playlists' ? <EmptyState icon={ListMusic} title="Playlists are ready for a later phase" description="Your songs, albums and artists are available now. Playlist creation and editing are not part of this phase." /> : null}

            {activeSection === 'favourites' ? (
              (visibleTracks.some((track) => track.isFavourite) || snapshot?.albums.some((album) => album.isFavourite) || snapshot?.artists.some((artist) => artist.isFavourite)) ? (
                <div className="library-favourites">
                  {visibleTracks.some((track) => track.isFavourite) ? <><h3>SONGS</h3><div className="library-track-list">{visibleTracks.filter((track) => track.isFavourite).slice(0, listLimit).map(renderTrack)}</div></> : null}
                  {snapshot?.albums.some((album) => album.isFavourite) ? <><h3>ALBUMS</h3><div className="library-collection-grid">{snapshot.albums.filter((album) => album.isFavourite).slice(0, listLimit).map(renderAlbum)}</div></> : null}
                  {snapshot?.artists.some((artist) => artist.isFavourite) ? <><h3>ARTISTS</h3><div className="library-collection-grid">{snapshot.artists.filter((artist) => artist.isFavourite).slice(0, listLimit).map(renderArtist)}</div></> : null}
                </div>
              ) : (
                <EmptyState icon={Heart} title="Nothing saved yet" description="Favourite songs, albums or artists to gather them here." />
              )
            ) : null}
          </section>
        </>
      )}

      {scanStats.failed > 0 && !scanning ? <div className="library-scan-errors"><AlertCircle size={15} /><div><strong>{scanStats.failed} file errors</strong><details><summary>View details</summary>{scanStats.errors.map((error) => <p key={error}>{error}</p>)}</details></div></div> : null}
      <p className="library-footnote">Your collection stays on this device. Music files are never uploaded.</p>
    </div>
  );
}

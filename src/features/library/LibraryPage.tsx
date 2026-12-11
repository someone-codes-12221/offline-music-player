import {
  useEffect, useMemo, useRef, useState,
  type ChangeEvent, type DragEvent, type KeyboardEvent, type MouseEvent, type TouchEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle, Check, Disc3, FileAudio, Folder, FolderMinus, FolderPlus,
  Heart, ListMusic, ListPlus, Mic2, Music2, Play, Plus, RefreshCw, Shuffle, X,
} from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';
import { Artwork } from '../../components/common/Artwork';
import type {
  LibraryAlbum, LibraryArtist, LibraryFolder, LibrarySnapshot, LibraryTrack, ScanStats,
} from '../../types/library';
import type { Playlist } from '../../types/music';
import {
  addTrackToPlaylist, createPlaylist, deletePlaylist, excludeTrack, getFolders,
  loadLibrarySnapshot, moveTrackInPlaylist, removeFolder, removeTrackFromPlaylist,
  renamePlaylist, setAlbumFavourite, setArtistFavourite, setTrackFavourite, toggleFolderExcluded,
} from '../../services/library/database';
import { loadAllTrackRecords } from '../../services/library/queries';
import {
  createFolderRecord, importAudioFiles, scanAllAvailableFolders, scanAutoGrantedFolders,
  scanDirectoryHandle, scanReselectedFolder, type ScanProgress,
} from '../../services/library/scanner';
import { SUPPORTED_AUDIO_ACCEPT } from '../../services/library/audioFormats';
import { usePlayback } from '../playback/PlaybackContext';
import { pickAudioFiles, pickMusicDirectory, requestReadPermission } from '../../platform/web/BrowserFileAccess';
import {
  isNativeAndroid,
  pickAndroidMusicFolder,
  scanAndroidFolders,
  scanAndroidMediaLibrary,
} from '../../platform/android/CapacitorLocalAudio';
import {
  CollectionDetailSheet, PlaylistDetailSheet, PlaylistPickerSheet,
} from './LibraryCollectionSheets';
import { formatTrackDuration } from '../../utils/format';
import './library.css';

type LibrarySection = 'songs' | 'albums' | 'artists' | 'playlists' | 'favourites';
type PickerMode = 'new-folder' | 'files' | { refreshFolderId: string };
type FileWithPath = File & { webkitRelativePath?: string };
type SelectedCollection = { kind: 'album'; id: string } | { kind: 'artist'; id: string } | null;

function initialStats(): ScanStats {
  return { discovered: 0, processed: 0, imported: 0, updated: 0, skipped: 0, failed: 0, currentFile: '', errors: [] };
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

async function readDroppedEntry(entry: FileSystemEntry, prefix = ''): Promise<Array<{ file: File; relativePath: string }>> {
  const path = prefix ? prefix + '/' + entry.name : entry.name;
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => {
      (entry as FileSystemFileEntry).file(resolve, reject);
    });
    return [{ file, relativePath: path }];
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const collected: Array<{ file: File; relativePath: string }> = [];
    let batch: FileSystemEntry[] = [];
    do {
      batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
        reader.readEntries(resolve, reject);
      });
      for (const child of batch) {
        collected.push(...await readDroppedEntry(child, path));
      }
    } while (batch.length > 0);
    return collected;
  }
  return [];
}

function formatStorageBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(1) + ' GB';
  return Math.max(1, Math.round(bytes / (1024 ** 2))) + ' MB';
}

interface SongRowItemProps {
  track: LibraryTrack;
  isCurrent: boolean;
  isSelected: boolean;
  selectionActive: boolean;
  swipeToPlayNext: boolean;
  onPlay: (track: LibraryTrack) => void;
  onPlayNext: (track: LibraryTrack) => void;
  onLongPressSelect: (track: LibraryTrack) => void;
  onToggleSelect: (track: LibraryTrack) => void;
}

function SongRowItem({
  track,
  isCurrent,
  isSelected,
  selectionActive,
  swipeToPlayNext,
  onPlay,
  onPlayNext,
  onLongPressSelect,
  onToggleSelect,
}: SongRowItemProps) {
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [queuedFlash, setQueuedFlash] = useState(false);

  const touchStateRef = useRef<{
    x: number;
    y: number;
    startedAt: number;
    lockedAxis: 'x' | 'y' | null;
    lastDx: number;
    longPressTimer: number | null;
    suppressNextClick: boolean;
  } | null>(null);

  const clearLongPress = () => {
    const timer = touchStateRef.current?.longPressTimer;
    if (timer !== null && timer !== undefined) {
      window.clearTimeout(timer);
      if (touchStateRef.current) touchStateRef.current.longPressTimer = null;
    }
  };

  useEffect(() => () => {
    clearLongPress();
  }, []);

  const handleTouchStart = (event: TouchEvent<HTMLElement>) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    if (!touch) return;
    const longPressTimer = window.setTimeout(() => {
      if (touchStateRef.current && !touchStateRef.current.lockedAxis) {
        touchStateRef.current.suppressNextClick = true;
        onLongPressSelect(track);
      }
    }, 420);

    touchStateRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      startedAt: performance.now(),
      lockedAxis: null,
      lastDx: 0,
      longPressTimer,
      suppressNextClick: false,
    };
  };

  const handleTouchMove = (event: TouchEvent<HTMLElement>) => {
    const swipe = touchStateRef.current;
    const touch = event.touches[0];
    if (!swipe || !touch) return;

    const dx = touch.clientX - swipe.x;
    const dy = touch.clientY - swipe.y;

    if (!swipe.lockedAxis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      clearLongPress();
      if (swipeToPlayNext && !selectionActive && dx > 0 && dx > Math.abs(dy) * 1.15) {
        swipe.lockedAxis = 'x';
        swipe.suppressNextClick = true;
        setIsDragging(true);
        event.stopPropagation();
      } else {
        swipe.lockedAxis = 'y';
        return;
      }
    }

    if (swipe.lockedAxis !== 'x') return;
    event.stopPropagation();
    const clamped = Math.max(0, Math.min(96, dx * 0.85));
    swipe.lastDx = dx;
    setDragX(clamped);
  };

  const handleTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const swipe = touchStateRef.current;
    clearLongPress();
    if (!swipe) return;

    const didSwipePlayNext = swipe.lockedAxis === 'x';
    const dx = swipe.lastDx;
    const elapsedMs = Math.max(1, performance.now() - swipe.startedAt);
    const velocity = dx / elapsedMs;

    if (didSwipePlayNext) {
      event.stopPropagation();
      const shouldQueue = dx >= 52 || (dx >= 28 && velocity > 0.32);
      if (shouldQueue) {
        onPlayNext(track);
        setQueuedFlash(true);
        window.setTimeout(() => setQueuedFlash(false), 900);
      }
    }

    const suppressClick = swipe.suppressNextClick;
    touchStateRef.current = suppressClick
      ? {
          x: 0,
          y: 0,
          startedAt: 0,
          lockedAxis: null,
          lastDx: 0,
          longPressTimer: null,
          suppressNextClick: true,
        }
      : null;

    setIsDragging(false);
    setDragX(0);
  };

  const handleClick = () => {
    if (touchStateRef.current?.suppressNextClick) {
      touchStateRef.current = null;
      return;
    }
    if (selectionActive) {
      onToggleSelect(track);
      return;
    }
    onPlay(track);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (selectionActive) onToggleSelect(track);
      else onPlay(track);
    }
  };

  const handleContextMenu = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    onLongPressSelect(track);
  };

  const revealRatio = Math.min(1, dragX / 60);

  return (
    <article
      className={
        'library-track'
        + (isCurrent ? ' is-current' : '')
        + (isSelected ? ' is-selected' : '')
        + (queuedFlash ? ' is-queued-flash' : '')
      }
      data-swipe-song-row={swipeToPlayNext ? 'true' : undefined}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onContextMenu={handleContextMenu}
    >
      {swipeToPlayNext ? (
        <div
          className={'library-track__swipe-bg' + (dragX >= 52 ? ' is-ready' : '')}
          style={{ opacity: revealRatio }}
          aria-hidden="true"
        >
          <ListPlus size={16} />
          <span>Play next</span>
        </div>
      ) : null}
      <div
        className={'library-track__surface' + (isDragging ? ' is-dragging' : '')}
        style={dragX > 0 ? { transform: `translate3d(${dragX}px, 0, 0)` } : undefined}
        role="button"
        tabIndex={0}
        aria-label={'Play ' + track.title}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
      >
        <Artwork artworkId={track.artworkId} alt={track.album + ' artwork'} className="library-track__art" />
        <div className="library-track__copy">
          <strong>{track.title}</strong>
          <span>{track.artist} <i>·</i> {track.album}</span>
        </div>
        <span className="library-track__duration">{formatTrackDuration(track.durationMs)}</span>
      </div>
    </article>
  );
}

export function LibraryPage() {
  const playback = usePlayback();
  const [listLimits, setListLimits] = useState<Record<LibrarySection, number>>({
    songs: 80, albums: 80, artists: 80, playlists: 80, favourites: 80,
  });
  const [searchParams, setSearchParams] = useSearchParams();
  const sourcesParam = searchParams.get('sources') === '1';
  const openParam = searchParams.get('open');
  const requestedSection = searchParams.get('type');
  const validSection: LibrarySection | null =
    requestedSection === 'songs' || requestedSection === 'albums' || requestedSection === 'artists' ||
    requestedSection === 'playlists' || requestedSection === 'favourites'
      ? requestedSection
      : null;
  const [retainedSection, setRetainedSection] = useState<LibrarySection>(validSection ?? 'songs');
  if (validSection && validSection !== retainedSection) {
    setRetainedSection(validSection);
  }
  const activeSection: LibrarySection = validSection ?? retainedSection;
  const listLimit = listLimits[activeSection];
  const loadMore = () => setListLimits((limits) => ({
    ...limits,
    [activeSection]: limits[activeSection] + 80,
  }));

  const [snapshot, setSnapshot] = useState<LibrarySnapshot>();
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [scanStats, setScanStats] = useState<ScanStats>(initialStats);
  const [notice, setNotice] = useState('');
  const [sourceManagerOpen, setSourceManagerOpen] = useState(sourcesParam);
  const isSourceManagerOpen = sourceManagerOpen || sourcesParam;
  const pickerMode = useRef<PickerMode | null>(null);
  const [showExcluded, setShowExcluded] = useState(false);
  const [excludedTracks, setExcludedTracks] = useState<LibraryTrack[]>([]);
  const [selectedCollection, setSelectedCollection] = useState<SelectedCollection>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>([]);
  const [playlistPickerOpen, setPlaylistPickerOpen] = useState(false);
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [isDropActive, setIsDropActive] = useState(false);
  const [storageLabel, setStorageLabel] = useState('');

  const directoryInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const touchStart = useRef<number | null>(null);
  const autoScannedRef = useRef(false);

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

    if (!autoScannedRef.current) {
      autoScannedRef.current = true;
      if (isNativeAndroid()) {
        void getFolders().then(async (folders) => {
          const selected = folders.filter((folder) => !folder.excluded && folder.accessMode === 'android');
          if (!active || !selected.length) return;
          const res = await scanAndroidFolders(selected, (progress) => {
            if (active) setScanStats(progress);
          });
          if (!active) return;
          if (res.imported > 0 || res.updated > 0) {
            await refreshView();
            if (active && res.imported > 0) {
              setNotice(`Auto-scanned folders: added ${res.imported} new ${res.imported === 1 ? 'song' : 'songs'}.`);
            }
          }
        }).catch(() => undefined);
      } else {
        void scanAutoGrantedFolders().then(async (res) => {
          if (!active || (res.imported === 0 && res.updated === 0)) return;
          await refreshView();
          if (active && res.imported > 0) {
            setNotice(`Auto-scanned folders: added ${res.imported} new ${res.imported === 1 ? 'song' : 'songs'}.`);
          }
        }).catch(() => undefined);
      }
    }

    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!isSourceManagerOpen || !navigator.storage?.estimate) return undefined;
    let active = true;
    void navigator.storage.estimate().then((estimate) => {
      if (!active || estimate.usage === undefined || !estimate.quota) return;
      setStorageLabel(`${formatStorageBytes(estimate.usage)} used of ${formatStorageBytes(estimate.quota)} browser storage`);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [isSourceManagerOpen, snapshot?.tracks.length]);

  const runOperation = async (operation: (onProgress: ScanProgress) => Promise<ScanStats>, completedLabel: string) => {
    setScanning(true);
    setNotice('Scanning your local music…');
    setScanStats(initialStats());
    try {
      const result = await operation((progress) => setScanStats(progress));
      setScanStats(result);
      await refreshView();
      const summaryParts: string[] = [];
      if (result.imported > 0) summaryParts.push(`${result.imported} added`);
      if (result.updated > 0) summaryParts.push(`${result.updated} updated`);
      setNotice(summaryParts.length ? `${completedLabel} (${summaryParts.join(' · ')})` : completedLabel);
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setScanning(false);
    }
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    if (!isDropActive) setIsDropActive(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDropActive(false);
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDropActive(false);
    if (scanning) return;

    const items = Array.from(event.dataTransfer.items ?? []);
    const entries: Array<{ file: File; relativePath: string }> = [];

    for (const item of items) {
      const webkitEntry = (item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.();
      if (webkitEntry) {
        entries.push(...await readDroppedEntry(webkitEntry));
      }
    }

    if (!entries.length && event.dataTransfer.files?.length) {
      for (const file of Array.from(event.dataTransfer.files)) {
        entries.push({ file, relativePath: file.name });
      }
    }

    if (!entries.length) return;
    await requestPersistentStorage();
    await runOperation((progress) => importAudioFiles(entries, progress), 'Import complete.');
  };

  const addFolder = async () => {
    if (isNativeAndroid()) {
      try {
        const picked = await pickAndroidMusicFolder();
        if (!picked) return;
        const folder = await createFolderRecord(picked.name, 'android', undefined, {
          androidUri: picked.uri,
          androidRelativePath: picked.relativePath,
          androidVolumeId: picked.volumeId,
        });
        setSourceManagerOpen(true);
        await runOperation(
          (progress) => scanAndroidMediaLibrary(progress, folder),
          'Folder scan complete.',
        );
      } catch (error) {
        setNotice(errorMessage(error));
      }
      return;
    }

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
      // Fall back to directory input if showDirectoryPicker fails in this context.
    }

    pickerMode.current = 'new-folder';
    const input = directoryInput.current;
    if (input) {
      input.value = '';
      input.setAttribute('webkitdirectory', '');
      input.setAttribute('directory', '');
      (input as HTMLInputElement & { webkitdirectory?: boolean }).webkitdirectory = true;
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
    pickerMode.current = 'files';
    if (fileInput.current) {
      fileInput.current.value = '';
      fileInput.current.click();
    }
  };

  const onDirectoryInput = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []) as FileWithPath[];
    event.currentTarget.value = '';
    const mode = pickerMode.current;
    pickerMode.current = null;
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
    pickerMode.current = null;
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
      if (isNativeAndroid()) {
        const folders = (await getFolders()).filter((folder) => !folder.excluded && folder.accessMode === 'android');
        if (!folders.length) {
          setNotice('No music folders selected. Tap Add folder to choose a music folder.');
          return;
        }
        const result = await scanAndroidFolders(folders, (progress) => setScanStats(progress));
        setScanStats(result);
        await refreshView();
        setNotice(`Folder refresh complete (${result.imported} added · ${result.updated} updated).`);
      } else {
        const result = await scanAllAvailableFolders((progress) => setScanStats(progress));
        setScanStats(result.stats);
        await refreshView();
        setNotice(result.needsReselection.length
          ? 'Reselect these folders to refresh them: ' + result.needsReselection.map((folder) => folder.name).join(', ')
          : 'Library refresh complete.');
      }
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setScanning(false);
    }
  };

  const refreshReselectedFolder = (folder: LibraryFolder) => {
    pickerMode.current = { refreshFolderId: folder.id };
    if (directoryInput.current) {
      directoryInput.current.value = '';
      directoryInput.current.setAttribute('webkitdirectory', '');
      directoryInput.current.setAttribute('directory', '');
      (directoryInput.current as HTMLInputElement & { webkitdirectory?: boolean }).webkitdirectory = true;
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

  const playTracks = (tracks: LibraryTrack[], startTrackId: string) => {
    void playback.playContext(tracks, startTrackId).catch((error: unknown) => {
      setNotice(error instanceof Error ? error.message : 'The selected track could not be played.');
    });
  };

  const shuffleTracks = (tracks: LibraryTrack[]) => {
    if (!tracks.length) return;
    const runner = playback.playShuffled
      ? playback.playShuffled(tracks)
      : playback.playContext(tracks, tracks[Math.floor(Math.random() * tracks.length)]!.id);
    void runner.catch((error: unknown) => {
      setNotice(error instanceof Error ? error.message : 'Shuffle playback could not be started.');
    });
  };

  const queuePlayNext = (track: LibraryTrack) => {
    void playback.service.playNext(track).then(() => {
      setNotice('Playing next: ' + track.title);
    }).catch(() => undefined);
  };

  const toggleAlbum = async (album: LibraryAlbum) => {
    await setAlbumFavourite(album.id, !album.isFavourite);
    await refreshView();
  };

  const toggleArtist = async (artist: LibraryArtist) => {
    await setArtistFavourite(artist.id, !artist.isFavourite);
    await refreshView();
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

  const handleCreatePlaylist = async () => {
    const trimmed = newPlaylistName.trim();
    if (!trimmed) return;
    const created = await createPlaylist(trimmed);
    setNewPlaylistName('');
    setCreatingPlaylist(false);
    await refreshView();
    setSelectedPlaylistId(created.id);
  };

  const visibleTracks = useMemo(() => snapshot?.tracks ?? [], [snapshot]);
  const playlists = useMemo(() => snapshot?.playlists ?? [], [snapshot]);
  const progressPercent = scanStats.discovered ? Math.round((scanStats.processed / scanStats.discovered) * 100) : 0;
  const hasSources = Boolean(snapshot?.folders.length || visibleTracks.length || snapshot?.preferences.excludedTrackIds.length);

  const effectiveCollection: SelectedCollection = useMemo(() => {
    if (selectedCollection) return selectedCollection;
    if (!openParam || !snapshot) return null;
    if (activeSection === 'albums' && snapshot.albums.some((album) => album.id === openParam)) {
      return { kind: 'album', id: openParam };
    }
    if (activeSection === 'artists' && snapshot.artists.some((artist) => artist.id === openParam)) {
      return { kind: 'artist', id: openParam };
    }
    return null;
  }, [selectedCollection, openParam, snapshot, activeSection]);

  const closeCollectionSheet = () => {
    setSelectedCollection(null);
    if (openParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('open');
      setSearchParams(next, { replace: true });
    }
  };

  const selectedTracks = useMemo(
    () => visibleTracks.filter((track) => selectedTrackIds.includes(track.id)),
    [visibleTracks, selectedTrackIds],
  );
  const selectionActive = selectedTracks.length > 0;
  const allSelectedFavourited = selectionActive && selectedTracks.every((track) => track.isFavourite);

  const startSelection = (track: LibraryTrack) => {
    setSelectedTrackIds((prev) => (prev.includes(track.id) ? prev : [...prev, track.id]));
  };

  const toggleSelection = (track: LibraryTrack) => {
    setSelectedTrackIds((prev) => (
      prev.includes(track.id) ? prev.filter((id) => id !== track.id) : [...prev, track.id]
    ));
  };

  const clearSelection = () => {
    setSelectedTrackIds([]);
    setPlaylistPickerOpen(false);
  };

  const handleSelectedPlayNext = async () => {
    for (let index = selectedTracks.length - 1; index >= 0; index -= 1) {
      const item = selectedTracks[index];
      if (item) await playback.service.playNext(item);
    }
    setNotice(
      selectedTracks.length === 1
        ? 'Playing next: ' + selectedTracks[0]!.title
        : `Queued ${selectedTracks.length} songs to play next.`,
    );
    clearSelection();
  };

  const handleSelectedAddToQueue = async () => {
    for (const item of selectedTracks) {
      await playback.service.addToQueue(item);
    }
    setNotice(
      selectedTracks.length === 1
        ? 'Added to queue: ' + selectedTracks[0]!.title
        : `Added ${selectedTracks.length} songs to queue.`,
    );
    clearSelection();
  };

  const handleSelectedToggleFavourite = async () => {
    const targetState = !allSelectedFavourited;
    for (const item of selectedTracks) {
      if (item.isFavourite !== targetState) {
        await setTrackFavourite(item.id, targetState);
      }
    }
    await refreshView();
    clearSelection();
  };

  const handleSelectedExclude = async () => {
    for (const item of selectedTracks) {
      await excludeTrack(item.id, true);
    }
    await refreshView();
    setNotice(
      selectedTracks.length === 1
        ? 'Track excluded from the visible library. The source file was not deleted.'
        : `${selectedTracks.length} tracks excluded from the visible library. Source files were not deleted.`,
    );
    clearSelection();
  };

  const renderTrack = (
    track: LibraryTrack,
    context: LibraryTrack[] = visibleTracks,
    swipeToPlayNext = false,
  ) => (
    <SongRowItem
      key={track.id}
      track={track}
      isCurrent={track.id === playback.state.currentTrackId}
      isSelected={selectedTrackIds.includes(track.id)}
      selectionActive={selectionActive}
      swipeToPlayNext={swipeToPlayNext}
      onPlay={(chosen) => playTracks(context, chosen.id)}
      onPlayNext={queuePlayNext}
      onLongPressSelect={startSelection}
      onToggleSelect={toggleSelection}
    />
  );

  const renderAlbum = (album: LibraryAlbum) => {
    const albumTracks = visibleTracks
      .filter((track) => track.albumId === album.id)
      .sort((a, b) => (a.discNumber ?? 1) - (b.discNumber ?? 1) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0));
    return (
      <article
        className="library-collection library-collection--interactive"
        key={album.id}
        onClick={() => setSelectedCollection({ kind: 'album', id: album.id })}
      >
        <Artwork artworkId={album.artworkId} alt={album.title + ' artwork'} className="library-collection__art" />
        <div className="library-collection__copy">
          <strong>{album.title}</strong>
          <span>{album.artistName}</span>
          <small>{album.trackCount} {album.trackCount === 1 ? 'track' : 'tracks'}</small>
        </div>
        <button
          className="library-icon-button"
          type="button"
          aria-label={'Play album ' + album.title}
          disabled={!albumTracks.length}
          onClick={(event) => {
            event.stopPropagation();
            if (albumTracks[0]) playTracks(albumTracks, albumTracks[0].id);
          }}
        >
          <Play size={16} fill="currentColor" />
        </button>
        <button
          className={'library-icon-button' + (album.isFavourite ? ' is-favourite' : '')}
          type="button"
          aria-label={album.isFavourite ? 'Remove album from favourites' : 'Add album to favourites'}
          onClick={(event) => {
            event.stopPropagation();
            void toggleAlbum(album);
          }}
        >
          <Heart size={16} fill={album.isFavourite ? 'currentColor' : 'none'} />
        </button>
      </article>
    );
  };

  const renderArtist = (artist: LibraryArtist) => {
    const artworkId = visibleTracks.find((track) => track.artistIds.includes(artist.id) && track.artworkId)?.artworkId;
    const artistTracks = visibleTracks
      .filter((track) => track.artistIds.includes(artist.id))
      .sort((a, b) => (a.discNumber ?? 1) - (b.discNumber ?? 1) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0));
    return (
      <article
        className="library-collection library-collection--artist library-collection--interactive"
        key={artist.id}
        onClick={() => setSelectedCollection({ kind: 'artist', id: artist.id })}
      >
        <Artwork artworkId={artworkId} alt={artist.name + ' artwork'} className="library-collection__art" />
        <div className="library-collection__copy">
          <strong>{artist.name}</strong>
          <span>{artist.trackIds.length} {artist.trackIds.length === 1 ? 'song' : 'songs'}</span>
        </div>
        <button
          className="library-icon-button"
          type="button"
          aria-label={'Play artist ' + artist.name}
          disabled={!artistTracks.length}
          onClick={(event) => {
            event.stopPropagation();
            if (artistTracks[0]) playTracks(artistTracks, artistTracks[0].id);
          }}
        >
          <Play size={16} fill="currentColor" />
        </button>
        <button
          className={'library-icon-button' + (artist.isFavourite ? ' is-favourite' : '')}
          type="button"
          aria-label={artist.isFavourite ? 'Remove artist from favourites' : 'Add artist to favourites'}
          onClick={(event) => {
            event.stopPropagation();
            void toggleArtist(artist);
          }}
        >
          <Heart size={16} fill={artist.isFavourite ? 'currentColor' : 'none'} />
        </button>
      </article>
    );
  };

  const renderPlaylistCard = (playlist: Playlist) => {
    const playlistTracks = playlist.trackIds
      .map((id) => visibleTracks.find((track) => track.id === id))
      .filter((track): track is LibraryTrack => Boolean(track));
    const coverArtId = playlistTracks.find((track) => track.artworkId)?.artworkId;
    return (
      <article
        className="library-collection library-collection--interactive"
        key={playlist.id}
        onClick={() => setSelectedPlaylistId(playlist.id)}
      >
        <Artwork artworkId={coverArtId} alt={playlist.name + ' artwork'} className="library-collection__art" />
        <div className="library-collection__copy">
          <strong>{playlist.name}</strong>
          <span>Playlist</span>
          <small>{playlistTracks.length} {playlistTracks.length === 1 ? 'song' : 'songs'}</small>
        </div>
        <button
          className="library-icon-button"
          type="button"
          aria-label={'Play playlist ' + playlist.name}
          disabled={!playlistTracks.length}
          onClick={(event) => {
            event.stopPropagation();
            if (playlistTracks[0]) playTracks(playlistTracks, playlistTracks[0].id);
          }}
        >
          <Play size={16} fill="currentColor" />
        </button>
        <button
          className="library-icon-button"
          type="button"
          aria-label={'Shuffle playlist ' + playlist.name}
          disabled={!playlistTracks.length}
          onClick={(event) => {
            event.stopPropagation();
            shuffleTracks(playlistTracks);
          }}
        >
          <Shuffle size={15} />
        </button>
      </article>
    );
  };

  const selectedAlbum = effectiveCollection?.kind === 'album'
    ? snapshot?.albums.find((album) => album.id === effectiveCollection.id)
    : undefined;
  const selectedArtist = effectiveCollection?.kind === 'artist'
    ? snapshot?.artists.find((artist) => artist.id === effectiveCollection.id)
    : undefined;
  const sheetTracks = useMemo(() => {
    if (selectedAlbum) {
      return visibleTracks
        .filter((track) => track.albumId === selectedAlbum.id)
        .sort((a, b) => (a.discNumber ?? 1) - (b.discNumber ?? 1) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0));
    }
    if (selectedArtist) {
      return visibleTracks
        .filter((track) => track.artistIds.includes(selectedArtist.id))
        .sort((a, b) => (a.discNumber ?? 1) - (b.discNumber ?? 1) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0));
    }
    return [];
  }, [selectedAlbum, selectedArtist, visibleTracks]);

  const activePlaylist = selectedPlaylistId
    ? playlists.find((playlist) => playlist.id === selectedPlaylistId) ?? null
    : null;

  const favouriteTracks = visibleTracks.filter((track) => track.isFavourite);
  const isEmptySetup = !loading && !hasSources && visibleTracks.length === 0;

  return (
    <div
      className={'page page-enter library-page' + (isDropActive ? ' is-drop-active' : '')}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(event) => void handleDrop(event)}
      onTouchStart={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest('[data-swipe-song-row="true"]')) {
          touchStart.current = null;
          return;
        }
        touchStart.current = event.touches[0]?.clientY ?? null;
      }}
      onTouchEnd={(event) => {
        const end = event.changedTouches[0]?.clientY;
        if (touchStart.current !== null && end !== undefined && end - touchStart.current > 84 && window.scrollY <= 0 && !scanning) {
          void refreshLibrary();
        }
        touchStart.current = null;
      }}
    >
      <input ref={directoryInput} className="library-hidden-input" type="file" multiple onChange={(event) => void onDirectoryInput(event)} />
      <input ref={fileInput} className="library-hidden-input" type="file" multiple accept={SUPPORTED_AUDIO_ACCEPT} onChange={(event) => void onFileInput(event)} />

      {isSourceManagerOpen ? (
        <section className="library-source-panel" aria-label="Library sources">
          <div className="library-source-panel__heading">
            <div><span className="eyebrow">LOCAL SOURCES</span><h2>Music locations</h2></div>
            <button
              className="library-icon-button"
              type="button"
              aria-label="Close sources"
              onClick={() => {
                setSourceManagerOpen(false);
                if (sourcesParam) {
                  const next = new URLSearchParams(searchParams);
                  next.delete('sources');
                  setSearchParams(next, { replace: true });
                }
              }}
            ><X size={18} /></button>
          </div>
          <p className="library-source-panel__note">
            Removing a source only stops future scans. It never deletes your original audio files or imported library entries.
            {storageLabel ? ' · ' + storageLabel : ''}
          </p>
          <div className="library-source-actions library-source-actions--triple">
            <button type="button" onClick={() => void addFolder()}><FolderPlus size={16} /> Add folder</button>
            <button type="button" onClick={() => void importFiles()}><FileAudio size={16} /> Import files</button>
            <button type="button" disabled={scanning} onClick={() => void refreshLibrary()}><RefreshCw size={15} className={scanning ? 'is-spinning' : ''} /> Refresh</button>
          </div>
          {snapshot?.folders.length ? snapshot.folders.map((folder) => (
            <div className="library-folder-row" key={folder.id}>
              <Folder size={17} />
              <div><strong>{folder.name}</strong><span>{folder.accessMode === 'handle' || folder.accessMode === 'android' ? 'Saved folder access' : 'Reselect folder to refresh'}{folder.excluded ? ' · Excluded' : ''}</span></div>
              <button type="button" onClick={() => void toggleFolder(folder)}>{folder.excluded ? 'Include' : 'Exclude'}</button>
              {folder.accessMode === 'reselect' ? <button type="button" onClick={() => refreshReselectedFolder(folder)}>Reselect</button> : null}
              <button className="library-remove-source" type="button" aria-label={'Remove ' + folder.name} onClick={() => void deleteFolderSource(folder)}><X size={15} /></button>
            </div>
          )) : <p className="library-source-panel__empty">No folders configured. Imported individual files remain stored below this app&apos;s library.</p>}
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
          <p className="library-setup__compat">Folder access depends on your browser. When persistent folder access is unavailable, you&apos;ll be asked to reselect the folder when refreshing.</p>
        </section>
      ) : (
        <section className="library-panel">
          <div className="library-panel__topline">
            <span className="eyebrow">{activeSection.toUpperCase()}</span>
            <div className="library-panel__meta-actions">
              {activeSection === 'songs' && visibleTracks.length > 0 ? (
                <>
                  <button
                    type="button"
                    className="library-shuffle-pill library-shuffle-pill--subtle"
                    onClick={() => setSourceManagerOpen((open) => !open)}
                  >
                    <Plus size={13} /> Import
                  </button>
                  <button
                    type="button"
                    className="library-shuffle-pill"
                    onClick={() => shuffleTracks(visibleTracks)}
                  >
                    <Shuffle size={13} /> Shuffle play
                  </button>
                </>
              ) : null}
              {activeSection === 'favourites' && favouriteTracks.length > 0 ? (
                <button
                  type="button"
                  className="library-shuffle-pill"
                  onClick={() => shuffleTracks(favouriteTracks)}
                >
                  <Shuffle size={13} /> Shuffle saved
                </button>
              ) : null}
              {activeSection === 'playlists' ? (
                <button
                  type="button"
                  className="library-shuffle-pill"
                  onClick={() => setCreatingPlaylist((value) => !value)}
                >
                  <Plus size={13} /> New playlist
                </button>
              ) : null}
              <span className="library-panel__count">
                {activeSection === 'songs'
                  ? visibleTracks.length
                  : activeSection === 'albums'
                    ? snapshot?.albums.length ?? 0
                    : activeSection === 'artists'
                      ? snapshot?.artists.length ?? 0
                      : activeSection === 'playlists'
                        ? playlists.length
                        : 'SAVED'}
              </span>
            </div>
          </div>

          {activeSection === 'songs' ? (
            visibleTracks.length ? (
              <>
                <div className="library-track-list">
                  {visibleTracks.slice(0, listLimit).map((track) => renderTrack(track, visibleTracks, true))}
                </div>
                {visibleTracks.length > listLimit ? (
                  <button className="library-load-more" type="button" onClick={loadMore}>LOAD MORE TRACKS</button>
                ) : null}
              </>
            ) : (
              <EmptyState icon={Music2} title="No songs yet" description="Add a music folder or import audio files to build your local collection." />
            )
          ) : null}

          {activeSection === 'albums' ? (
            snapshot?.albums.length ? (
              <>
                <div className="library-collection-grid">{snapshot.albums.slice(0, listLimit).map(renderAlbum)}</div>
                {snapshot.albums.length > listLimit ? (
                  <button className="library-load-more" type="button" onClick={loadMore}>LOAD MORE ALBUMS</button>
                ) : null}
              </>
            ) : (
              <EmptyState icon={Disc3} title="No albums yet" description="Albums are grouped from the metadata in your imported music." variant="artwork" />
            )
          ) : null}

          {activeSection === 'artists' ? (
            snapshot?.artists.length ? (
              <>
                <div className="library-collection-grid">{snapshot.artists.slice(0, listLimit).map(renderArtist)}</div>
                {snapshot.artists.length > listLimit ? (
                  <button className="library-load-more" type="button" onClick={loadMore}>LOAD MORE ARTISTS</button>
                ) : null}
              </>
            ) : (
              <EmptyState icon={Mic2} title="No artists yet" description="Artists are gathered from the music stored in your library." variant="artwork" />
            )
          ) : null}

          {activeSection === 'playlists' ? (
            <div className="library-playlists-panel">
              {creatingPlaylist ? (
                <div className="library-playlist-create-inline">
                  <input
                    type="text"
                    placeholder="Playlist name…"
                    value={newPlaylistName}
                    autoFocus
                    aria-label="New playlist name"
                    onChange={(event) => setNewPlaylistName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void handleCreatePlaylist();
                      if (event.key === 'Escape') setCreatingPlaylist(false);
                    }}
                  />
                  <button type="button" disabled={!newPlaylistName.trim()} onClick={() => void handleCreatePlaylist()}>
                    Create
                  </button>
                </div>
              ) : null}

              {playlists.length ? (
                <div className="library-collection-grid">{playlists.map(renderPlaylistCard)}</div>
              ) : (
                <EmptyState
                  icon={ListMusic}
                  title="No playlists yet"
                  description="Create local playlists and add your songs in any order."
                />
              )}
            </div>
          ) : null}

          {activeSection === 'favourites' ? (
            (favouriteTracks.length > 0 || snapshot?.albums.some((album) => album.isFavourite) || snapshot?.artists.some((artist) => artist.isFavourite)) ? (
              <div className="library-favourites">
                {favouriteTracks.length > 0 ? (
                  <>
                    <h3>SONGS</h3>
                    <div className="library-track-list">
                      {favouriteTracks.slice(0, listLimit).map((track) => renderTrack(track, favouriteTracks, false))}
                    </div>
                  </>
                ) : null}
                {snapshot?.albums.some((album) => album.isFavourite) ? (
                  <>
                    <h3>ALBUMS</h3>
                    <div className="library-collection-grid">{snapshot.albums.filter((album) => album.isFavourite).slice(0, listLimit).map(renderAlbum)}</div>
                  </>
                ) : null}
                {snapshot?.artists.some((artist) => artist.isFavourite) ? (
                  <>
                    <h3>ARTISTS</h3>
                    <div className="library-collection-grid">{snapshot.artists.filter((artist) => artist.isFavourite).slice(0, listLimit).map(renderArtist)}</div>
                  </>
                ) : null}
              </div>
            ) : (
              <EmptyState icon={Heart} title="Nothing saved yet" description="Favourite songs, albums or artists to gather them here." />
            )
          ) : null}
        </section>
      )}

      {scanStats.failed > 0 && !scanning ? (
        <div className="library-scan-errors">
          <AlertCircle size={15} />
          <div>
            <strong>{scanStats.failed} file errors</strong>
            <details>
              <summary>View details</summary>
              {scanStats.errors.map((error) => <p key={error}>{error}</p>)}
            </details>
          </div>
        </div>
      ) : null}

      {selectedAlbum ? (
        <CollectionDetailSheet
          kind="album"
          album={selectedAlbum}
          artworkId={selectedAlbum.artworkId}
          tracks={sheetTracks}
          currentTrackId={playback.state.currentTrackId}
          onClose={closeCollectionSheet}
          onPlayTrack={playTracks}
          onShufflePlay={shuffleTracks}
          onToggleFavourite={() => void toggleAlbum(selectedAlbum)}
        />
      ) : selectedArtist ? (
        <CollectionDetailSheet
          kind="artist"
          artist={selectedArtist}
          artworkId={sheetTracks.find((track) => track.artworkId)?.artworkId}
          tracks={sheetTracks}
          currentTrackId={playback.state.currentTrackId}
          onClose={closeCollectionSheet}
          onPlayTrack={playTracks}
          onShufflePlay={shuffleTracks}
          onToggleFavourite={() => void toggleArtist(selectedArtist)}
        />
      ) : null}

      {activePlaylist ? (
        <PlaylistDetailSheet
          playlist={activePlaylist}
          allTracks={visibleTracks}
          currentTrackId={playback.state.currentTrackId}
          onClose={() => setSelectedPlaylistId(null)}
          onPlayTrack={playTracks}
          onShufflePlay={shuffleTracks}
          onRename={async (name) => {
            await renamePlaylist(activePlaylist.id, name);
            await refreshView();
          }}
          onDelete={async () => {
            await deletePlaylist(activePlaylist.id);
            setSelectedPlaylistId(null);
            await refreshView();
          }}
          onAddTrack={async (trackId) => {
            await addTrackToPlaylist(activePlaylist.id, trackId);
            await refreshView();
          }}
          onRemoveTrack={async (trackId) => {
            await removeTrackFromPlaylist(activePlaylist.id, trackId);
            await refreshView();
          }}
          onMoveTrack={async (trackId, direction) => {
            await moveTrackInPlaylist(activePlaylist.id, trackId, direction);
            await refreshView();
          }}
        />
      ) : null}

      {selectionActive ? (typeof document !== 'undefined' ? createPortal(
        <header className="library-selection-bar" role="toolbar" aria-label="Selected songs actions">
          <button
            type="button"
            className="library-selection-bar__close"
            aria-label="Clear selection"
            onClick={clearSelection}
          >
            <X size={18} />
          </button>
          <span className="library-selection-bar__count">
            {selectedTracks.length} selected
          </span>
          <div className="library-selection-bar__actions">
            <button
              type="button"
              aria-label="Play next"
              title="Play next"
              onClick={() => void handleSelectedPlayNext()}
            >
              <ListPlus size={17} />
            </button>
            <button
              type="button"
              aria-label="Add to queue"
              title="Add to queue"
              onClick={() => void handleSelectedAddToQueue()}
            >
              <ListMusic size={17} />
            </button>
            <button
              type="button"
              className={allSelectedFavourited ? 'is-favourite' : ''}
              aria-label={allSelectedFavourited ? 'Remove song from favourites' : 'Add song to favourites'}
              title={allSelectedFavourited ? 'Remove from favourites' : 'Add to favourites'}
              onClick={() => void handleSelectedToggleFavourite()}
            >
              <Heart size={17} fill={allSelectedFavourited ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              aria-label="Add to playlist"
              title="Add to playlist"
              onClick={() => setPlaylistPickerOpen(true)}
            >
              <Plus size={17} />
            </button>
            <button
              type="button"
              className="is-danger"
              aria-label="Exclude from library"
              title="Exclude from library"
              onClick={() => void handleSelectedExclude()}
            >
              <FolderMinus size={17} />
            </button>
          </div>
        </header>,
        document.body,
      ) : null) : null}

      {playlistPickerOpen && selectionActive ? (
        <PlaylistPickerSheet
          selectedCount={selectedTracks.length}
          playlists={playlists}
          onClose={() => setPlaylistPickerOpen(false)}
          onAddToPlaylist={async (playlistId) => {
            for (const item of selectedTracks) {
              await addTrackToPlaylist(playlistId, item.id);
            }
            await refreshView();
            setNotice('Added to playlist.');
            clearSelection();
          }}
          onCreatePlaylistWithTracks={async (name) => {
            await createPlaylist(name, selectedTracks.map((item) => item.id));
            await refreshView();
            setNotice('Created "' + name + '" and added songs.');
            clearSelection();
          }}
        />
      ) : null}
    </div>
  );
}

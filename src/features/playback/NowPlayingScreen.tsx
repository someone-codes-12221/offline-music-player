import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type TouchEvent } from 'react';
import {
  ArrowDown, AudioLines, Clock3, FileText, Heart, ListMusic, Minus, MoreVertical, Pause, Play, Repeat,
  RotateCcw, Shuffle, SkipBack, SkipForward, SlidersHorizontal, TimerReset, Upload,
  Volume2, VolumeX, X,
} from 'lucide-react';
import { Artwork } from '../../components/common/Artwork';
import { beginPendingArtworkMorph, closeNowPlayingWithMorph, SWIPE_MORPH_CURVE, type MorphCurve } from './artworkMorph';
import { ArtworkProgressCanvas } from './ArtworkProgressCanvas';
import { loadLibrarySnapshot, setTrackFavourite } from '../../services/library/database';
import { usePlayback } from './PlaybackContext';
import type { LibraryTrack } from '../../types/library';
import type { RepeatMode, ShuffleMode } from '../../types/music';
import { DEFAULT_ARTWORK_ACCENT, getArtworkAccent, type ArtworkAccent } from './artworkAccent';
import { clearCustomTrackLyrics, findActiveLyricIndex, loadTrackLyrics, saveCustomTrackLyrics, type ParsedLyrics } from './lyrics';
import { normalizePlaybackProgress } from './playbackProgress';

type PlayerView = 'album' | 'playing' | 'lyrics';

const VIEW_ORDER: Record<PlayerView, number> = {
  album: 0,
  playing: 1,
  lyrics: 2,
};

const ARTWORK_PROGRESS_MAX = 100;

function formatTime(valueMs: number): string {
  const seconds = Math.max(0, Math.floor((Number.isFinite(valueMs) ? valueMs : 0) / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function formatPlaybackTime(valueMs: number, durationMs: number): string {
  return durationMs > 0 ? formatTime(valueMs) : '--:--';
}

function cycleShuffle(mode: ShuffleMode): ShuffleMode {
  return mode === 'off' ? 'normal' : mode === 'normal' ? 'smart' : 'off';
}

function cycleRepeat(mode: RepeatMode): RepeatMode {
  return mode === 'off' ? 'all' : mode === 'all' ? 'one' : 'off';
}

function orderAlbumTracks(tracks: LibraryTrack[]): LibraryTrack[] {
  return [...tracks].sort((a, b) =>
    (a.discNumber ?? 1) - (b.discNumber ?? 1) ||
    (a.trackNumber ?? Number.MAX_SAFE_INTEGER) - (b.trackNumber ?? Number.MAX_SAFE_INTEGER) ||
    a.title.localeCompare(b.title),
  );
}

export function NowPlayingScreen() {
  const {
    service, state, currentTrack, queueTracks, options, nowPlayingOpen, closeNowPlaying,
  } = usePlayback();
  const artworkClipId = 'now-playing-artwork-clip-' + useId().replace(/:/g, '');
  const [view, setView] = useState<PlayerView>('playing');
  const [viewSlideDir, setViewSlideDir] = useState<'left' | 'right' | null>(null);
  const [showQueue, setShowQueue] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showSleep, setShowSleep] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [loadedLyrics, setLoadedLyrics] = useState<{ trackId: string; parsed: ParsedLyrics | null }>();
  const [userScrollingLyrics, setUserScrollingLyrics] = useState(false);
  const [prevNowPlayingOpen, setPrevNowPlayingOpen] = useState(nowPlayingOpen);
  const [prevTrackId, setPrevTrackId] = useState(currentTrack?.id);
  const [dismissY, setDismissY] = useState(0);
  const [isDismissDragging, setIsDismissDragging] = useState(false);
  const [artworkDragX, setArtworkDragX] = useState(0);
  const [isArtworkDragging, setIsArtworkDragging] = useState(false);
  const [trackSlideDir, setTrackSlideDir] = useState<'next' | 'prev' | null>(null);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const screenRef = useRef<HTMLElement | null>(null);
  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const lyricLineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);
  const userScrollTimerRef = useRef<number | null>(null);
  const artworkTouchRef = useRef<{
    x: number;
    y: number;
    startedAt: number;
    lockedAxis: 'x' | 'y' | null;
    lastDx: number;
  } | null>(null);
  const dismissTouchRef = useRef<{
    x: number;
    y: number;
    startedAt: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    lockedAxis: 'y' | 'ignore' | null;
    lastDy: number;
  } | null>(null);
  const [customMinutes, setCustomMinutes] = useState('30');
  const [fadeSeconds, setFadeSeconds] = useState('0');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [artworkPalettes, setArtworkPalettes] = useState<Record<string, ArtworkAccent>>({});
  const [favouriteOverrides, setFavouriteOverrides] = useState<Record<string, boolean>>({});
  const [libraryTracks, setLibraryTracks] = useState<LibraryTrack[]>([]);
  const favourite = currentTrack
    ? favouriteOverrides[currentTrack.id] ?? Boolean(currentTrack.isFavourite)
    : false;
  const activeArtworkId = currentTrack?.artworkId;
  const palette = activeArtworkId
    ? artworkPalettes[activeArtworkId] ?? DEFAULT_ARTWORK_ACCENT
    : DEFAULT_ARTWORK_ACCENT;

  if (nowPlayingOpen !== prevNowPlayingOpen) {
    setPrevNowPlayingOpen(nowPlayingOpen);
    if (!nowPlayingOpen) {
      setDismissY(0);
      setIsDismissDragging(false);
      setArtworkDragX(0);
      setIsArtworkDragging(false);
      setViewSlideDir(null);
      setTrackSlideDir(null);
    }
  }

  if (currentTrack?.id !== prevTrackId) {
    setPrevTrackId(currentTrack?.id);
    setUserScrollingLyrics(false);
  }

  const lyrics = currentTrack?.id && loadedLyrics?.trackId === currentTrack.id ? loadedLyrics.parsed : null;
  const lyricsLoading = Boolean(nowPlayingOpen && currentTrack?.id && loadedLyrics?.trackId !== currentTrack.id);

  useLayoutEffect(() => {
    if (nowPlayingOpen && currentTrack) beginPendingArtworkMorph(currentTrack.id);
  }, [nowPlayingOpen, currentTrack]);

  useEffect(() => {
    let cancelled = false;
    if (!activeArtworkId) return () => { cancelled = true; };

    // Artwork sampling is deliberately independent of the audio engine and never delays playback.
    void getArtworkAccent(activeArtworkId).then((accent) => {
      if (cancelled) return;
      setArtworkPalettes((previous) => (
        previous[activeArtworkId]
          ? previous
          : { ...previous, [activeArtworkId]: accent }
      ));
    }).catch(() => undefined);

    return () => { cancelled = true; };
  }, [activeArtworkId]);

  useEffect(() => {
    if (!nowPlayingOpen) return undefined;
    let active = true;
    void loadLibrarySnapshot().then((snapshot) => {
      if (active) setLibraryTracks(snapshot.tracks);
    }).catch(() => {
      if (active) setLibraryTracks([]);
    });
    return () => { active = false; };
  }, [nowPlayingOpen]);

  useEffect(() => {
    if (!trackSlideDir) return undefined;
    const timer = window.setTimeout(() => setTrackSlideDir(null), 320);
    return () => window.clearTimeout(timer);
  }, [trackSlideDir]);

  useEffect(() => {
    const trackId = currentTrack?.id;
    if (!nowPlayingOpen || !trackId) return undefined;
    let active = true;
    void loadTrackLyrics(trackId).then((parsed) => {
      if (active) setLoadedLyrics({ trackId, parsed });
    }).catch(() => {
      if (active) setLoadedLyrics({ trackId, parsed: null });
    });
    return () => { active = false; };
  }, [nowPlayingOpen, currentTrack?.id]);

  const queueIndex = state.currentTrackId ? state.queueTrackIds.indexOf(state.currentTrackId) : -1;
  const upcomingIds = useMemo(
    () => queueIndex >= 0 ? state.queueTrackIds.slice(queueIndex + 1) : state.queueTrackIds,
    [queueIndex, state.queueTrackIds],
  );
  const upcoming = upcomingIds
    .map((id) => queueTracks.find((track) => track.id === id))
    .filter((track): track is LibraryTrack => Boolean(track));

  const albumTracks = useMemo(() => {
    if (!currentTrack) return [];
    const source = libraryTracks.length ? libraryTracks : queueTracks;
    const matching = currentTrack.albumId
      ? source.filter((track) => track.albumId === currentTrack.albumId)
      : source.filter((track) =>
          track.album === currentTrack.album &&
          (track.albumArtist || track.artist) === (currentTrack.albumArtist || currentTrack.artist),
        );
    const available = matching.length ? matching : queueTracks.filter((track) => track.id === currentTrack.id);
    return orderAlbumTracks(available);
  }, [currentTrack, libraryTracks, queueTracks]);

  const timelineMatchesTrack = state.currentTrackId === currentTrack?.id && state.status !== 'loading';
  const timelineDurationMs = timelineMatchesTrack && Number.isFinite(state.durationMs)
    ? Math.max(0, state.durationMs)
    : 0;
  const timelinePositionMs = timelineMatchesTrack && timelineDurationMs > 0 && Number.isFinite(state.positionMs)
    ? Math.min(timelineDurationMs, Math.max(0, state.positionMs))
    : 0;
  const normalizedProgress = normalizePlaybackProgress(timelinePositionMs, timelineDurationMs);
  const progress = normalizedProgress * ARTWORK_PROGRESS_MAX;

  const activeLyricIndex = useMemo(
    () => (lyrics?.synced ? findActiveLyricIndex(lyrics.lines, timelinePositionMs) : -1),
    [lyrics, timelinePositionMs],
  );

  useEffect(() => {
    if (view !== 'lyrics' || activeLyricIndex < 0 || userScrollingLyrics) return;
    const container = lyricsScrollRef.current;
    const row = lyricLineRefs.current[activeLyricIndex];
    if (!container || !row) return;
    const targetTop = Math.max(0, row.offsetTop - container.clientHeight * 0.4 + row.offsetHeight / 2);
    container.scrollTo?.({ top: targetTop, behavior: 'smooth' });
  }, [view, activeLyricIndex, userScrollingLyrics]);

  useEffect(() => () => {
    if (userScrollTimerRef.current !== null) {
      window.clearTimeout(userScrollTimerRef.current);
    }
  }, []);

  useEffect(() => {
    if (!showMenu) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setShowMenu(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowMenu(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showMenu]);

  useEffect(() => {
    if (!showQueue && !showAdvanced) return;
    panelRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, [showQueue, showAdvanced, showSleep]);

  if (!nowPlayingOpen || !currentTrack) return null;

  const style = {
    '--player-artwork-accent-hue': palette.hue,
    '--player-artwork-accent-saturation': palette.saturation + '%',
    '--player-artwork-clip-path': 'url(#' + artworkClipId + ')',
    '--player-artwork-glow': 'hsl(' + palette.hue + ' ' + palette.saturation + '% 48% / 0.16)',
    '--timeline-progress': progress + '%',
  } as CSSProperties;
  const albumName = currentTrack.album || 'Unknown Album';
  const albumArtist = currentTrack.albumArtist || currentTrack.artist || 'Unknown Artist';

  const toggleFavourite = async () => {
    const next = !favourite;
    setFavouriteOverrides((previous) => ({ ...previous, [currentTrack.id]: next }));
    await setTrackFavourite(currentTrack.id, next);
    service.setLibraryTracks([{ ...currentTrack, isFavourite: next }]);
  };
  const startCountdown = () => {
    service.startSleepTimer({
      minutes: Number(customMinutes) || 30,
      fadeSeconds: Number(fadeSeconds) || 0,
    });
  };
  const timerLabel = state.sleepTimerMode === 'track-end'
    ? 'Ends after this track'
    : state.sleepTimerMode === 'countdown'
      ? 'Ends in ' + formatTime(state.sleepTimerRemainingMs)
      : 'Sleep timer';

  const switchView = (nextView: PlayerView) => {
    if (nextView !== view) {
      setViewSlideDir(VIEW_ORDER[nextView] > VIEW_ORDER[view] ? 'right' : 'left');
      setView(nextView);
    }
    setShowMenu(false);
    setShowAdvanced(false);
    setShowQueue(false);
  };

  const skipTrack = (direction: 'next' | 'prev', forcePrevious = false) => {
    setTrackSlideDir(direction);
    if (direction === 'next') void service.skipToNext();
    else void service.skipToPrevious(forcePrevious);
  };

  const dismissNowPlaying = (morphOptions?: { durationMs?: number; curve?: MorphCurve }) => {
    setShowMenu(false);
    closeNowPlayingWithMorph(
      currentTrack.id,
      () => {
        setDismissY(0);
        setIsDismissDragging(false);
        closeNowPlaying();
      },
      morphOptions,
    );
  };

  const handleLrcUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const text = await file.text();
    const saved = saveCustomTrackLyrics(currentTrack.id, text);
    if (saved) setLoadedLyrics({ trackId: currentTrack.id, parsed: saved });
  };

  const pauseLyricsAutoScroll = () => {
    setUserScrollingLyrics(true);
    if (userScrollTimerRef.current !== null) {
      window.clearTimeout(userScrollTimerRef.current);
    }
    userScrollTimerRef.current = window.setTimeout(() => {
      userScrollTimerRef.current = null;
      setUserScrollingLyrics(false);
    }, 3400);
  };

  const handleArtworkTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    if (!touch) return;
    artworkTouchRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      startedAt: performance.now(),
      lockedAxis: null,
      lastDx: 0,
    };
  };

  const handleArtworkTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    const swipe = artworkTouchRef.current;
    const touch = event.touches[0];
    if (!swipe || !touch) return;
    const dx = touch.clientX - swipe.x;
    const dy = touch.clientY - swipe.y;
    if (!swipe.lockedAxis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.25) {
        swipe.lockedAxis = 'x';
        setIsArtworkDragging(true);
      } else {
        swipe.lockedAxis = 'y';
        return;
      }
    }
    if (swipe.lockedAxis !== 'x') return;
    event.stopPropagation();
    swipe.lastDx = dx;
    setArtworkDragX(Math.max(-150, Math.min(150, dx * 0.8)));
  };

  const handleArtworkTouchEnd = () => {
    const swipe = artworkTouchRef.current;
    artworkTouchRef.current = null;
    if (!swipe || swipe.lockedAxis !== 'x') {
      setIsArtworkDragging(false);
      setArtworkDragX(0);
      return;
    }

    const dx = swipe.lastDx;
    const elapsedMs = Math.max(1, performance.now() - swipe.startedAt);
    const velocity = Math.abs(dx) / elapsedMs;
    const shouldSkip = Math.abs(dx) >= 54 || (Math.abs(dx) >= 26 && velocity > 0.35);

    setIsArtworkDragging(false);
    setArtworkDragX(0);

    if (shouldSkip) {
      skipTrack(dx < 0 ? 'next' : 'prev', dx > 0);
    }
  };

  const handleScreenTouchStart = (event: TouchEvent<HTMLElement>) => {
    if (event.touches.length !== 1) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, select, textarea, .np-lyrics-scroll, .playback-queue-list, [draggable="true"]')) {
      dismissTouchRef.current = null;
      return;
    }
    const screen = screenRef.current;
    if (!screen || screen.scrollTop > 2) {
      dismissTouchRef.current = null;
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;
    const now = performance.now();
    dismissTouchRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      startedAt: now,
      lastY: touch.clientY,
      lastTime: now,
      velocityY: 0,
      lockedAxis: null,
      lastDy: 0,
    };
  };

  const handleScreenTouchMove = (event: TouchEvent<HTMLElement>) => {
    const swipe = dismissTouchRef.current;
    const touch = event.touches[0];
    if (!swipe || !touch || isArtworkDragging) return;
    const dx = touch.clientX - swipe.x;
    const dy = touch.clientY - swipe.y;
    const now = performance.now();
    const dt = now - swipe.lastTime;
    if (dt > 0) {
      const instantVy = (touch.clientY - swipe.lastY) / dt;
      swipe.velocityY = swipe.velocityY * 0.35 + instantVy * 0.65;
      swipe.lastY = touch.clientY;
      swipe.lastTime = now;
    }

    if (!swipe.lockedAxis) {
      if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
      if (dy > 0 && dy > Math.abs(dx) * 1.3 && (screenRef.current?.scrollTop ?? 0) <= 2) {
        swipe.lockedAxis = 'y';
        setIsDismissDragging(true);
      } else {
        swipe.lockedAxis = 'ignore';
        return;
      }
    }
    if (swipe.lockedAxis !== 'y') return;
    const clampedDy = Math.max(0, Math.min(420, dy * 0.92));
    swipe.lastDy = dy;
    setDismissY(clampedDy);
  };

  const handleScreenTouchEnd = () => {
    const swipe = dismissTouchRef.current;
    dismissTouchRef.current = null;
    if (!swipe || swipe.lockedAxis !== 'y') {
      setIsDismissDragging(false);
      setDismissY(0);
      return;
    }

    const dy = swipe.lastDy;
    const elapsedMs = Math.max(1, performance.now() - swipe.startedAt);
    const overallVy = Math.max(0, dy / elapsedMs);
    const releaseVelocity = Math.max(0, Math.max(swipe.velocityY, overallVy * 0.9));
    const shouldDismiss = dy >= 88 || (dy >= 34 && releaseVelocity > 0.42);

    if (shouldDismiss) {
      const viewportHeight = typeof window !== 'undefined' ? (window.innerHeight || 800) : 800;
      const currentOffset = Math.max(0, Math.min(420, dy * 0.92));
      const remainingDistance = Math.max(200, viewportHeight * 0.72 - currentOffset);
      const speedPxPerMs = Math.max(0.42, Math.min(1.85, releaseVelocity * 1.15));
      const matchedDurationMs = Math.round(Math.max(250, Math.min(680, remainingDistance / speedPxPerMs)));
      dismissNowPlaying({ durationMs: matchedDurationMs, curve: SWIPE_MORPH_CURVE });
    } else {
      setIsDismissDragging(false);
      setDismissY(0);
    }
  };

  const overlayStyle: CSSProperties | undefined = isDismissDragging || dismissY > 0
    ? { background: `rgb(3 5 5 / ${Math.max(0.24, 0.88 - dismissY / 360).toFixed(3)})` }
    : undefined;
  const screenDragStyle: CSSProperties = isDismissDragging || dismissY > 0
    ? {
        ...style,
        transform: `translate3d(0, ${dismissY}px, 0) scale(${Math.max(0.94, 1 - dismissY / 2400).toFixed(4)})`,
      }
    : style;

  const toggleAdvanced = () => {
    setShowMenu(false);
    setShowQueue(false);
    setShowSleep(false);
    setShowAdvanced((value) => !value);
  };
  const toggleSleep = () => {
    setShowMenu(false);
    setShowQueue(false);
    if (showAdvanced && showSleep) {
      setShowSleep(false);
      setShowAdvanced(false);
    } else {
      setShowAdvanced(true);
      setShowSleep(true);
    }
  };
  const toggleQueue = () => {
    setShowMenu(false);
    setShowAdvanced(false);
    setShowSleep(false);
    setShowQueue((value) => !value);
  };
  const playAlbumTrack = (track: LibraryTrack) => {
    setShowMenu(false);
    setShowQueue(false);
    setShowAdvanced(false);
    void service.playContext(albumTracks, track.id);
  };

  return (
    <div className="now-playing-overlay" style={overlayStyle} role="presentation">
      <section
        ref={screenRef}
        className={'now-playing-screen' + (isDismissDragging ? ' is-dismiss-dragging' : '')}
        style={screenDragStyle}
        role="dialog"
        aria-modal="true"
        aria-label="Now playing"
        onTouchStart={handleScreenTouchStart}
        onTouchMove={handleScreenTouchMove}
        onTouchEnd={handleScreenTouchEnd}
        onTouchCancel={handleScreenTouchEnd}
      >
        <input
          ref={lrcInputRef}
          className="np-hidden-file-input"
          type="file"
          accept=".lrc,.txt,text/plain"
          aria-label="Load lyrics file"
          onChange={(event) => void handleLrcUpload(event)}
        />
        <div className="now-playing-screen__glow" aria-hidden="true" />
        <header className="now-playing-header">
          <button
            type="button"
            className="playback-icon-button"
            onClick={() => dismissNowPlaying()}
            aria-label="Close now playing"
          >
            <ArrowDown size={21} />
          </button>
          <div className="np-view-switch" data-view={view} role="group" aria-label="Player view">
            <span className="np-view-switch__indicator" aria-hidden="true" />
            <button
              type="button"
              aria-pressed={view === 'album'}
              className={view === 'album' ? 'is-active' : ''}
              onClick={() => switchView('album')}
            >
              Album
            </button>
            <button
              type="button"
              aria-pressed={view === 'playing'}
              className={view === 'playing' ? 'is-active' : ''}
              onClick={() => switchView('playing')}
            >
              Playing
            </button>
            <button
              type="button"
              aria-pressed={view === 'lyrics'}
              className={view === 'lyrics' ? 'is-active' : ''}
              onClick={() => switchView('lyrics')}
            >
              Lyrics
            </button>
          </div>
          <div className="now-playing-header__menu-wrap" ref={menuRef}>
            <button
              type="button"
              className={
                'playback-icon-button now-playing-header__menu-button' +
                (showMenu || showQueue || showAdvanced || state.sleepTimerMode !== 'off' ? ' is-active' : '')
              }
              onClick={() => setShowMenu((value) => !value)}
              aria-label="More playback options"
              aria-haspopup="menu"
              aria-expanded={showMenu}
            >
              <MoreVertical size={20} />
              {upcoming.length > 0 || state.sleepTimerMode !== 'off' ? <span className="now-playing-header__menu-dot" aria-hidden="true" /> : null}
            </button>
            {showMenu ? (
              <div className="now-playing-menu" role="menu" aria-label="Playback options">
                <button
                  type="button"
                  role="menuitem"
                  className={showQueue ? 'is-active' : ''}
                  onClick={toggleQueue}
                >
                  <ListMusic size={16} />
                  <span>Queue</span>
                  <small>{upcoming.length}</small>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={showAdvanced && !showSleep ? 'is-active' : ''}
                  onClick={toggleAdvanced}
                >
                  <SlidersHorizontal size={16} />
                  <span>More controls</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={(showAdvanced && showSleep) || state.sleepTimerMode !== 'off' ? 'is-active' : ''}
                  onClick={toggleSleep}
                >
                  <Clock3 size={16} />
                  <span>{state.sleepTimerMode !== 'off' ? timerLabel : 'Sleep timer'}</span>
                </button>
              </div>
            ) : null}
          </div>
        </header>

        <div
          className={
            'now-playing-content' +
            (view === 'album'
              ? ' now-playing-content--album'
              : view === 'lyrics'
                ? ' now-playing-content--lyrics'
                : ' now-playing-content--playing')
          }
        >
          {state.error ? <div className="playback-error" role="alert">{state.error}</div> : null}

          <div
            key={view}
            className={
              'np-view-stage' +
              (viewSlideDir === 'right'
                ? ' np-view-stage--from-right'
                : viewSlideDir === 'left'
                  ? ' np-view-stage--from-left'
                  : '')
            }
          >
          {view === 'album' ? (
            <section className="np-album-view" aria-label="Album and track list">
              <div className="np-album-hero">
                <Artwork
                  artworkId={currentTrack.artworkId}
                  alt={albumName + ' album artwork'}
                  className="np-album-artwork"
                />
                <div className="np-album-hero__shade" aria-hidden="true" />
                <div className="np-album-hero__copy">
                  <span>ALBUM</span>
                  <h1>{albumName}</h1>
                  <p>{albumArtist}</p>
                  <small>{currentTrack.year ? currentTrack.year + ' · ' : ''}{albumTracks.length} {albumTracks.length === 1 ? 'track' : 'tracks'}</small>
                </div>
              </div>

              <div className="np-tracklist-heading">
                <div><span className="eyebrow">YOUR COLLECTION</span><h2>Track list</h2></div>
                <span>{albumTracks.length} tracks</span>
              </div>
              <div className="np-tracklist" aria-label="Album tracks">
                {albumTracks.map((track, index) => {
                  const isCurrent = track.id === currentTrack.id;
                  return (
                    <button
                      type="button"
                      className={'np-track-row' + (isCurrent ? ' is-current' : '')}
                      key={track.id}
                      aria-label={'Play ' + track.title}
                      aria-current={isCurrent ? 'true' : undefined}
                      onClick={() => playAlbumTrack(track)}
                    >
                      <span className="np-track-row__number">
                        {isCurrent && state.status === 'playing' ? <AudioLines size={15} /> : String(track.trackNumber ?? index + 1).padStart(2, '0')}
                      </span>
                      <span className="np-track-row__copy">
                        <strong>{track.title}</strong>
                        <small>{track.artist || albumArtist}</small>
                      </span>
                      <span className="np-track-row__duration">{formatTime(track.durationMs ?? 0)}</span>
                    </button>
                  );
                })}
                {!albumTracks.length ? <p className="playback-queue-empty">No tracks from this album are available in the local library.</p> : null}
              </div>

              <div className="np-album-controls" aria-label="Compact playback controls">
                <button
                  type="button"
                  className={'playback-mode-button' + (state.shuffleMode !== 'off' ? ' is-active' : '')}
                  aria-label={'Shuffle ' + state.shuffleMode}
                  onClick={() => void service.setShuffleMode(cycleShuffle(state.shuffleMode))}
                >
                  <Shuffle size={18} />
                  <small>{state.shuffleMode === 'smart' ? 'SMART' : state.shuffleMode === 'normal' ? 'ON' : 'OFF'}</small>
                </button>
                <button type="button" className="playback-icon-button playback-skip" aria-label="Previous track" onClick={() => skipTrack('prev')}>
                  <SkipBack size={22} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className="playback-main-control np-album-controls__play"
                  aria-label={state.status === 'playing' ? 'Pause' : 'Play'}
                  onClick={() => void (state.status === 'playing' ? service.pause() : service.play())}
                >
                  {state.status === 'playing' ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
                </button>
                <button type="button" className="playback-icon-button playback-skip" aria-label="Next track" onClick={() => skipTrack('next')}>
                  <SkipForward size={22} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className={'playback-mode-button' + (state.repeatMode !== 'off' ? ' is-active' : '')}
                  aria-label={'Repeat ' + state.repeatMode}
                  onClick={() => service.setRepeatMode(cycleRepeat(state.repeatMode))}
                >
                  <Repeat size={18} />
                  <small>{state.repeatMode === 'one' ? '1' : state.repeatMode === 'all' ? 'ALL' : 'OFF'}</small>
                </button>
              </div>
              <div className="np-album-footer-actions">
                <button type="button" onClick={() => void toggleFavourite()} className={favourite ? 'is-active' : ''}>
                  <Heart size={16} fill={favourite ? 'currentColor' : 'none'} /> {favourite ? 'Saved album track' : 'Favourite current track'}
                </button>
              </div>
            </section>
          ) : view === 'lyrics' ? (
            <section className="np-lyrics-view" aria-label="Track lyrics">
              <div className="np-lyrics-header">
                <Artwork artworkId={currentTrack.artworkId} alt="" className="np-lyrics-header__art" />
                <div className="np-lyrics-header__copy">
                  <strong>{currentTrack.title}</strong>
                  <span>{currentTrack.artist || 'Unknown Artist'}</span>
                </div>
                <div className="np-lyrics-header__actions">
                  {lyrics?.source === 'custom' ? (
                    <button
                      type="button"
                      className="np-lyrics-pill"
                      onClick={() => {
                        clearCustomTrackLyrics(currentTrack.id);
                        setLoadedLyrics(undefined);
                        void loadTrackLyrics(currentTrack.id).then((parsed) => {
                          setLoadedLyrics({ trackId: currentTrack.id, parsed });
                        });
                      }}
                      title="Remove custom .lrc file"
                    >
                      <X size={13} /> Clear
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="np-lyrics-pill"
                    onClick={() => lrcInputRef.current?.click()}
                  >
                    <Upload size={13} /> {lyrics ? 'Replace .lrc' : 'Load .lrc'}
                  </button>
                </div>
              </div>

              {userScrollingLyrics && lyrics?.synced && activeLyricIndex >= 0 ? (
                <button
                  type="button"
                  className="np-lyrics-sync-pill"
                  onClick={() => setUserScrollingLyrics(false)}
                >
                  <RotateCcw size={12} /> Sync to playback
                </button>
              ) : null}

              <div
                ref={lyricsScrollRef}
                className="np-lyrics-scroll"
                onWheel={pauseLyricsAutoScroll}
                onTouchMove={pauseLyricsAutoScroll}
              >
                {lyricsLoading ? (
                  <div className="np-lyrics-empty">
                    <FileText size={24} strokeWidth={1.5} />
                    <p>Checking for lyrics…</p>
                  </div>
                ) : lyrics?.lines.length ? (
                  <div className={'np-lyrics-lines' + (lyrics.synced ? ' is-synced' : '')}>
                    {lyrics.lines.map((line, index) => {
                      const isActive = index === activeLyricIndex;
                      const isPast = lyrics.synced && activeLyricIndex > index;
                      if (lyrics.synced && typeof line.timeMs === 'number') {
                        const lineTimeMs = line.timeMs;
                        return (
                          <button
                            key={index + '-' + lineTimeMs}
                            ref={(el) => { lyricLineRefs.current[index] = el; }}
                            type="button"
                            className={'np-lyric-line' + (isActive ? ' is-active' : isPast ? ' is-past' : '')}
                            onClick={() => {
                              setUserScrollingLyrics(false);
                              void service.seek(lineTimeMs);
                            }}
                          >
                            {line.text}
                          </button>
                        );
                      }
                      return (
                        <p key={index} className="np-lyric-line np-lyric-line--plain">
                          {line.text}
                        </p>
                      );
                    })}
                  </div>
                ) : (
                  <div className="np-lyrics-empty">
                    <FileText size={28} strokeWidth={1.4} />
                    <h3>No lyrics found</h3>
                    <p>This track doesn’t have embedded or sibling `.lrc` lyrics yet. Load a local `.lrc` file anytime.</p>
                    <button type="button" className="np-lyrics-upload-btn" onClick={() => lrcInputRef.current?.click()}>
                      <Upload size={15} /> Choose .lrc or .txt file
                    </button>
                  </div>
                )}
              </div>

              <div className="np-lyrics-controls" aria-label="Compact playback controls">
                <div className="np-playing-timeline">
                  <input
                    type="range"
                    min="0"
                    max={Math.max(timelineDurationMs, 1)}
                    step="250"
                    value={timelinePositionMs}
                    aria-label="Track position"
                    disabled={timelineDurationMs <= 0 || state.status === 'loading'}
                    onChange={(event) => void service.seek(Number(event.target.value))}
                  />
                  <div><span>{formatPlaybackTime(timelinePositionMs, timelineDurationMs)}</span><span>{formatPlaybackTime(timelineDurationMs, timelineDurationMs)}</span></div>
                </div>
                <div className="np-lyrics-controls__buttons">
                  <button type="button" className="playback-icon-button playback-skip" aria-label="Previous track" onClick={() => skipTrack('prev')}>
                    <SkipBack size={22} fill="currentColor" />
                  </button>
                  <button
                    type="button"
                    className="playback-main-control np-album-controls__play"
                    data-playing={state.status === 'playing' ? 'true' : 'false'}
                    aria-label={state.status === 'playing' ? 'Pause' : 'Play'}
                    onClick={() => void (state.status === 'playing' ? service.pause() : service.play())}
                  >
                    <span key={state.status === 'playing' ? 'pause' : 'play'} className="playback-main-control__icon">
                      {state.status === 'playing' ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
                    </span>
                  </button>
                  <button type="button" className="playback-icon-button playback-skip" aria-label="Next track" onClick={() => skipTrack('next')}>
                    <SkipForward size={22} fill="currentColor" />
                  </button>
                </div>
              </div>
            </section>
          ) : (
            <section
              className={'np-playing-view' + (trackSlideDir ? ' np-playing-view--slide-' + trackSlideDir : '')}
              aria-label="Expanded now playing"
            >
              <div
                className={'np-playing-artwork-wrap' + (isArtworkDragging ? ' is-dragging' : '')}
                style={
                  isArtworkDragging || artworkDragX !== 0
                    ? {
                        transform: `translate3d(${artworkDragX}px, 0, 0) rotate(${(artworkDragX * 0.032).toFixed(2)}deg)`,
                        opacity: Math.max(0.55, 1 - Math.abs(artworkDragX) / 240),
                      }
                    : undefined
                }
                onTouchStart={handleArtworkTouchStart}
                onTouchMove={handleArtworkTouchMove}
                onTouchEnd={handleArtworkTouchEnd}
                onTouchCancel={handleArtworkTouchEnd}
              >
                <Artwork
                  artworkId={currentTrack.artworkId}
                  alt={currentTrack.title + ' album artwork'}
                  className="np-playing-artwork"
                />
                <div className="np-playing-artwork__shade" aria-hidden="true" />
                <svg
                  className="np-playing-artwork-defs"
                  viewBox="0 0 360 360"
                  width="0"
                  height="0"
                  aria-hidden="true"
                  focusable="false"
                >
                  <defs>
                    <clipPath id={artworkClipId} clipPathUnits="objectBoundingBox">
                      <path d="M 0.05556 0.05556 H 0.94444 V 0.69444 C 0.94444 0.82778 0.76111 0.94444 0.5 0.94444 C 0.23889 0.94444 0.05556 0.82778 0.05556 0.69444 Z" />
                    </clipPath>
                  </defs>
                </svg>
                <ArtworkProgressCanvas progress={normalizedProgress} />
                <span
                  className="np-playing-progress-accessible"
                  role="progressbar"
                  aria-label="Artwork playback progress"
                  aria-valuemin={0}
                  aria-valuemax={ARTWORK_PROGRESS_MAX}
                  aria-valuenow={progress}
                />
                {state.isBuffering || state.status === 'loading'
                  ? <span className="now-playing-buffering">LOADING</span>
                  : null}
              </div>

              <div className="np-playing-track">
                <div className="np-playing-track__copy">
                  <h1 title={currentTrack.title}>{currentTrack.title}</h1>
                  <p>{currentTrack.artist || 'Unknown Artist'}</p>
                  <button
                    type="button"
                    className="np-playing-track__album"
                    onClick={() => switchView('album')}
                    title={'View album ' + albumName}
                  >
                    {albumName}
                  </button>
                </div>
                <button
                  type="button"
                  className={'playback-icon-button playback-favourite' + (favourite ? ' is-active' : '')}
                  aria-label={favourite ? 'Remove from favourites' : 'Add to favourites'}
                  onClick={() => void toggleFavourite()}
                >
                  <Heart size={22} fill={favourite ? 'currentColor' : 'none'} />
                </button>
              </div>

              <div className="np-playing-timeline">
                <input
                  type="range"
                  min="0"
                  max={Math.max(timelineDurationMs, 1)}
                  step="250"
                  value={timelinePositionMs}
                  aria-label="Track position"
                  aria-valuetext={formatPlaybackTime(timelinePositionMs, timelineDurationMs) + ' of ' + formatPlaybackTime(timelineDurationMs, timelineDurationMs)}
                  disabled={timelineDurationMs <= 0 || state.status === 'loading'}
                  onChange={(event) => void service.seek(Number(event.target.value))}
                />
                <div><span>{formatPlaybackTime(timelinePositionMs, timelineDurationMs)}</span><span>{formatPlaybackTime(timelineDurationMs, timelineDurationMs)}</span></div>
              </div>

              <div className="np-playing-controls">
                <button
                  type="button"
                  className={'playback-mode-button playback-mode-button--shuffle' + (state.shuffleMode !== 'off' ? ' is-active' : '')}
                  aria-label={'Shuffle ' + state.shuffleMode}
                  title={'Shuffle ' + state.shuffleMode}
                  onClick={() => void service.setShuffleMode(cycleShuffle(state.shuffleMode))}
                >
                  <span key={state.shuffleMode} className="playback-mode-button__icon">
                    <Shuffle size={19} />
                  </span>
                  <small>{state.shuffleMode === 'smart' ? 'SMART' : state.shuffleMode === 'normal' ? 'ON' : 'OFF'}</small>
                </button>
                <button type="button" className="playback-icon-button playback-skip" aria-label="Previous track" onClick={() => skipTrack('prev')}>
                  <SkipBack size={24} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className="playback-main-control"
                  data-playing={state.status === 'playing' ? 'true' : 'false'}
                  aria-label={state.status === 'playing' ? 'Pause' : 'Play'}
                  onClick={() => void (state.status === 'playing' ? service.pause() : service.play())}
                >
                  <span key={state.status === 'playing' ? 'pause' : 'play'} className="playback-main-control__icon">
                    {state.status === 'playing' ? <Pause size={25} fill="currentColor" /> : <Play size={25} fill="currentColor" />}
                  </span>
                </button>
                <button type="button" className="playback-icon-button playback-skip" aria-label="Next track" onClick={() => skipTrack('next')}>
                  <SkipForward size={24} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className={'playback-mode-button playback-mode-button--repeat' + (state.repeatMode !== 'off' ? ' is-active' : '')}
                  aria-label={'Repeat ' + state.repeatMode}
                  title={'Repeat ' + state.repeatMode}
                  onClick={() => service.setRepeatMode(cycleRepeat(state.repeatMode))}
                >
                  <span key={state.repeatMode} className="playback-mode-button__icon">
                    <Repeat size={19} />
                  </span>
                  <small>{state.repeatMode === 'one' ? '1' : state.repeatMode === 'all' ? 'ALL' : 'OFF'}</small>
                </button>
              </div>
            </section>
          )}
          </div>

          {showAdvanced ? (
            <section ref={panelRef} className="playback-secondary-panel" id="now-playing-advanced" aria-label="More playback controls">
              <div className="playback-secondary-panel__heading">
                <strong>Playback settings</strong>
                <button type="button" aria-label="Close playback settings" onClick={() => setShowAdvanced(false)}>
                  <X size={17} />
                </button>
              </div>
              <div className="playback-tool-row">
                <label htmlFor="playback-speed">Speed</label>
                <select
                  id="playback-speed"
                  value={state.playbackRate}
                  onChange={(event) => service.setPlaybackRate(Number(event.target.value))}
                >
                  {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((rate) => (
                    <option value={rate} key={rate}>{rate === 1 ? '1× Normal' : rate + '×'}</option>
                  ))}
                </select>
              </div>
              <div className="playback-tool-row playback-volume">
                <label>{state.muted ? 'Muted' : 'Volume'}</label>
                <button
                  type="button"
                  className="playback-icon-button"
                  aria-label={state.muted ? 'Unmute' : 'Mute'}
                  onClick={() => service.setMuted(!state.muted)}
                >
                  {state.muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={state.volume}
                  aria-label="Volume"
                  onChange={(event) => service.setVolume(Number(event.target.value))}
                />
              </div>
              <div className="playback-tool-row playback-sleep-row">
                <span>{timerLabel}</span>
                <button type="button" onClick={() => setShowSleep((value) => !value)} aria-expanded={showSleep}>
                  <Clock3 size={15} /> {showSleep ? 'Hide timer' : 'Sleep timer'}
                </button>
              </div>

              {showSleep ? (
                <div className="sleep-timer-panel" aria-label="Sleep timer settings">
                  <div className="sleep-timer-presets">
                    {[15, 30, 45, 60].map((minutes) => (
                      <button
                        type="button"
                        key={minutes}
                        onClick={() => service.startSleepTimer({ minutes, fadeSeconds: Number(fadeSeconds) })}
                      >
                        {minutes} min
                      </button>
                    ))}
                    <button type="button" onClick={() => service.startSleepTimer({ stopAfterCurrentTrack: true })}>
                      End of track
                    </button>
                  </div>
                  <div className="sleep-timer-custom">
                    <label htmlFor="sleep-custom-minutes">Custom minutes</label>
                    <input
                      id="sleep-custom-minutes"
                      type="number"
                      min="1"
                      max="720"
                      value={customMinutes}
                      onChange={(event) => setCustomMinutes(event.target.value)}
                    />
                    <button type="button" onClick={startCountdown}>Start</button>
                  </div>
                  <div className="playback-tool-row">
                    <label htmlFor="sleep-fade">Fade out</label>
                    <select id="sleep-fade" value={fadeSeconds} onChange={(event) => setFadeSeconds(event.target.value)}>
                      <option value="0">Off</option>
                      <option value="5">5 seconds</option>
                      <option value="10">10 seconds</option>
                      <option value="15">15 seconds</option>
                      <option value="30">30 seconds</option>
                    </select>
                  </div>
                  {state.sleepTimerMode !== 'off' ? (
                    <button className="sleep-timer-cancel" type="button" onClick={() => service.cancelSleepTimer()}>
                      <TimerReset size={15} /> Cancel timer
                    </button>
                  ) : null}
                </div>
              ) : null}
              <label className="playback-resume-option">
                <input
                  type="checkbox"
                  checked={options.resumePositionEnabled}
                  onChange={(event) => void service.updateOptions({ resumePositionEnabled: event.target.checked })}
                />
                Remember position for each track
              </label>
              <p className="playback-limits-note">
                Crossfade is unavailable in the browser engine. Gapless playback cannot be guaranteed.
              </p>
            </section>
          ) : null}

          {showQueue ? (
            <section ref={panelRef} className="playback-queue-panel" id="now-playing-queue" aria-label="Playback queue">
              <div className="playback-queue-panel__heading">
                <div className="playback-queue-panel__title"><span className="eyebrow">UP NEXT</span><strong>Queue</strong></div>
                <div className="playback-queue-panel__actions">
                  <button type="button" onClick={() => service.clearUpcoming()} disabled={!upcoming.length}>Clear</button>
                  <button type="button" className="playback-queue-panel__close" aria-label="Close queue" onClick={() => setShowQueue(false)}>
                    <X size={16} />
                  </button>
                </div>
              </div>
              <div className="playback-queue-current">
                <Artwork artworkId={currentTrack.artworkId} alt="" className="playback-queue-item__art" />
                <span><small>NOW PLAYING</small><strong>{currentTrack.title}</strong><em>{currentTrack.artist || 'Unknown Artist'}</em></span>
              </div>
              {upcoming.length ? (
                <div className="playback-queue-list">
                  {upcoming.map((track) => (
                    <div
                      className="playback-queue-item"
                      key={track.id}
                      draggable
                      onDragStart={(event) => {
                        setDraggedId(track.id);
                        event.dataTransfer.setData('text/plain', track.id);
                      }}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={(event) => {
                        event.preventDefault();
                        const fromId = draggedId || event.dataTransfer.getData('text/plain');
                        if (fromId) service.reorderUpcoming(fromId, track.id);
                        setDraggedId(null);
                      }}
                      onDragEnd={() => setDraggedId(null)}
                    >
                      <button
                        type="button"
                        className="playback-queue-item__play"
                        onClick={() => void service.playQueuedTrack(track.id)}
                        aria-label={'Play ' + track.title + ' now'}
                      >
                        <Artwork artworkId={track.artworkId} alt="" className="playback-queue-item__art" />
                        <span><strong>{track.title}</strong><small>{track.artist || 'Unknown Artist'}</small></span>
                      </button>
                      <button
                        type="button"
                        className="playback-icon-button"
                        aria-label={'Remove ' + track.title + ' from queue'}
                        onClick={() => service.removeFromQueue(track.id)}
                      >
                        <Minus size={17} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="playback-queue-empty">There are no upcoming tracks.</p>
              )}
              <p className="playback-queue-hint">Drag tracks to change their order.</p>
            </section>
          ) : null}
        </div>
      </section>
    </div>
  );
}

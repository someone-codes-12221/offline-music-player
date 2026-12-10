import { useEffect, useRef, useState, type CSSProperties, type TouchEvent } from 'react';
import { Pause, Play } from 'lucide-react';
import { Artwork } from '../../components/common/Artwork';
import { DEFAULT_ARTWORK_ACCENT, getArtworkAccent, type ArtworkAccent } from './artworkAccent';
import { openNowPlayingWithMorph } from './artworkMorph';
import type { LibraryTrack } from '../../types/library';
import type { PlaybackState } from '../../types/music';
import type { PlaybackService } from '../../services/playback/PlaybackService';

interface MiniPlayerProps {
  track: LibraryTrack | null;
  state: PlaybackState;
  service: PlaybackService;
  onOpen: () => void;
}

export function MiniPlayer({ track, state, service, onOpen }: MiniPlayerProps) {
  const [artworkPalettes, setArtworkPalettes] = useState<Record<string, ArtworkAccent>>({});
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [slideDirection, setSlideDirection] = useState<'next' | 'prev' | 'fade' | null>(null);
  const [prevTrackId, setPrevTrackId] = useState<string | undefined>(track?.id);
  const suppressClickRef = useRef(false);
  const touchRef = useRef<{
    x: number;
    y: number;
    startedAt: number;
    lockedAxis: 'x' | 'y' | null;
    lastDx: number;
  } | null>(null);
  const artworkId = track?.artworkId;

  useEffect(() => {
    let cancelled = false;
    if (!artworkId) return () => { cancelled = true; };

    void getArtworkAccent(artworkId).then((accent) => {
      if (cancelled) return;
      setArtworkPalettes((previous) => (
        previous[artworkId] ? previous : { ...previous, [artworkId]: accent }
      ));
    }).catch(() => undefined);

    return () => { cancelled = true; };
  }, [artworkId]);

  if (track?.id !== prevTrackId) {
    setPrevTrackId(track?.id);
    if (prevTrackId && track?.id && slideDirection === null) {
      setSlideDirection('fade');
    }
  }

  useEffect(() => {
    if (!slideDirection) return undefined;
    const timer = window.setTimeout(() => setSlideDirection(null), 280);
    return () => window.clearTimeout(timer);
  }, [slideDirection]);

  if (!track) return null;
  const progress = state.durationMs > 0 ? Math.min(100, (state.positionMs / state.durationMs) * 100) : 0;
  const palette = artworkId
    ? artworkPalettes[artworkId] ?? DEFAULT_ARTWORK_ACCENT
    : DEFAULT_ARTWORK_ACCENT;
  const style = {
    '--player-artwork-accent-hue': palette.hue,
    '--player-artwork-accent-saturation': palette.saturation + '%',
  } as CSSProperties;

  const handleTouchStart = (event: TouchEvent<HTMLElement>) => {
    if (event.touches.length !== 1) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('.mini-player__toggle')) {
      touchRef.current = null;
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;
    touchRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      startedAt: performance.now(),
      lockedAxis: null,
      lastDx: 0,
    };
  };

  const handleTouchMove = (event: TouchEvent<HTMLElement>) => {
    const swipe = touchRef.current;
    const touch = event.touches[0];
    if (!swipe || !touch) return;

    const dx = touch.clientX - swipe.x;
    const dy = touch.clientY - swipe.y;
    if (!swipe.lockedAxis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.2) {
        swipe.lockedAxis = 'x';
        setIsDragging(true);
      } else {
        swipe.lockedAxis = 'y';
        return;
      }
    }
    if (swipe.lockedAxis !== 'x') return;

    swipe.lastDx = dx;
    setDragOffsetX(Math.max(-96, Math.min(96, dx * 0.68)));
  };

  const handleTouchEnd = () => {
    const swipe = touchRef.current;
    touchRef.current = null;
    if (!swipe || swipe.lockedAxis !== 'x') {
      setIsDragging(false);
      setDragOffsetX(0);
      return;
    }

    const dx = swipe.lastDx;
    const elapsedMs = Math.max(1, performance.now() - swipe.startedAt);
    const velocity = Math.abs(dx) / elapsedMs;
    const shouldSkip = Math.abs(dx) >= 44 || (Math.abs(dx) >= 22 && velocity > 0.34);

    suppressClickRef.current = true;
    window.setTimeout(() => { suppressClickRef.current = false; }, 140);

    setIsDragging(false);
    setDragOffsetX(0);

    if (shouldSkip) {
      if (dx < 0) {
        setSlideDirection('next');
        void service.skipToNext();
      } else {
        setSlideDirection('prev');
        void service.skipToPrevious(true);
      }
    }
  };

  const openClasses = [
    'mini-player__open',
    isDragging ? 'is-dragging' : '',
    slideDirection ? 'mini-player__open--' + slideDirection : '',
  ].filter(Boolean).join(' ');

  const openStyle: CSSProperties | undefined = isDragging || dragOffsetX !== 0
    ? {
        transform: `translate3d(${dragOffsetX}px, 0, 0)`,
        opacity: Math.max(0.55, 1 - Math.abs(dragOffsetX) / 170),
      }
    : undefined;

  return (
    <aside
      className="mini-player"
      style={style}
      aria-label="Now playing"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      <button
        className={openClasses}
        style={openStyle}
        type="button"
        data-track-id={track.id}
        onClick={() => {
          if (suppressClickRef.current) return;
          openNowPlayingWithMorph(track.id, onOpen);
        }}
        aria-label={'Open now playing: ' + track.title}
      >
        <Artwork artworkId={track.artworkId} alt="" className="mini-player__artwork" />
        <span className="mini-player__metadata">
          <strong className="mini-player__title">{track.title}</strong>
          <span className="mini-player__artist">{track.artist || 'Unknown Artist'}</span>
        </span>
      </button>
      <button
        className="mini-player__toggle"
        type="button"
        aria-label={state.status === 'playing' ? 'Pause' : 'Play'}
        onClick={() => void (state.status === 'playing' ? service.pause() : service.play())}
      >
        {state.status === 'playing' ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}
      </button>
      <span className="mini-player__progress" aria-hidden="true"><span style={{ width: progress + '%' }} /></span>
      {state.isBuffering ? <span className="mini-player__loading" aria-label="Buffering" /> : null}
    </aside>
  );
}

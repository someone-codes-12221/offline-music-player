import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowDown, AudioLines, Clock3, Heart, ListMusic, Minus, Pause, Play, Repeat,
  Shuffle, SkipBack, SkipForward, SlidersHorizontal, TimerReset,
  Volume2, VolumeX, X,
} from 'lucide-react';
import { Artwork } from '../../components/common/Artwork';
import { loadLibrarySnapshot, setTrackFavourite } from '../../services/library/database';
import { usePlayback } from './PlaybackContext';
import type { LibraryTrack } from '../../types/library';
import type { RepeatMode, ShuffleMode } from '../../types/music';
import { DEFAULT_ARTWORK_ACCENT, getArtworkAccent, type ArtworkAccent } from './artworkAccent';

type PlayerView = 'album' | 'playing';

const ARTWORK_PROGRESS_MAX = 100;
const ARTWORK_PROGRESS_PATH = 'M 20 20 V 250 C 20 298 86 340 180 340 C 274 340 340 298 340 250 V 20';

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
  const artworkProgressPathRef = useRef<SVGPathElement>(null);
  const artworkProgressPathLengthRef = useRef(0);
  const normalizedArtworkProgressRef = useRef(0);
  const [view, setView] = useState<PlayerView>('playing');
  const [showQueue, setShowQueue] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showSleep, setShowSleep] = useState(false);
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
  const hasCurrentTrack = Boolean(currentTrack);
  const palette = activeArtworkId
    ? artworkPalettes[activeArtworkId] ?? DEFAULT_ARTWORK_ACCENT
    : DEFAULT_ARTWORK_ACCENT;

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
    if (!nowPlayingOpen) return;
    let active = true;
    void loadLibrarySnapshot().then((snapshot) => {
      if (active) setLibraryTracks(snapshot.tracks);
    }).catch(() => {
      if (active) setLibraryTracks([]);
    });
    return () => { active = false; };
  }, [nowPlayingOpen]);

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
  const progress = timelineDurationMs > 0
    ? (timelinePositionMs / timelineDurationMs) * 100
    : 0;
  // One normalized timeline value drives both the seek bar and artwork outline.
  const normalizedProgress = progress / 100;

  useLayoutEffect(() => {
    normalizedArtworkProgressRef.current = normalizedProgress;
  }, [normalizedProgress]);

  useLayoutEffect(() => {
    const path = artworkProgressPathRef.current;
    const svg = path?.ownerSVGElement;

    if (!nowPlayingOpen || !hasCurrentTrack || view !== 'playing' || !path || !svg) {
      artworkProgressPathLengthRef.current = 0;
      return;
    }

    let active = true;
    const measurePath = () => {
      if (!active || !path.isConnected) return;

      let actualPathLength = 0;
      try {
        actualPathLength = path.getTotalLength();
      } catch {
        // Keep the outline hidden until the browser can measure the mounted SVG path.
      }

      if (!Number.isFinite(actualPathLength) || actualPathLength <= 0) {
        artworkProgressPathLengthRef.current = 0;
        path.removeAttribute('stroke-dasharray');
        path.removeAttribute('stroke-dashoffset');
        return;
      }

      artworkProgressPathLengthRef.current = actualPathLength;
      path.setAttribute('stroke-dasharray', String(actualPathLength));
      path.setAttribute(
        'stroke-dashoffset',
        String(actualPathLength * (1 - normalizedArtworkProgressRef.current)),
      );
    };

    // Measure the exact rendered value path instead of relying on SVG pathLength normalization.
    measurePath();

    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(measurePath)
      : null;
    resizeObserver?.observe(svg);
    if (svg.parentElement) resizeObserver?.observe(svg.parentElement);

    const mutationObserver = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(measurePath)
      : null;
    mutationObserver?.observe(path, { attributes: true, attributeFilter: ['d', 'transform'] });
    mutationObserver?.observe(svg, { attributes: true, attributeFilter: ['viewBox'] });
    window.addEventListener('resize', measurePath);

    return () => {
      active = false;
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      window.removeEventListener('resize', measurePath);
      artworkProgressPathLengthRef.current = 0;
      path.removeAttribute('stroke-dasharray');
      path.removeAttribute('stroke-dashoffset');
    };
  }, [nowPlayingOpen, hasCurrentTrack, currentTrack?.id, activeArtworkId, view]);

  useLayoutEffect(() => {
    const path = artworkProgressPathRef.current;
    const actualPathLength = artworkProgressPathLengthRef.current;
    if (!nowPlayingOpen || view !== 'playing' || !path || actualPathLength <= 0) return;

    path.setAttribute('stroke-dasharray', String(actualPathLength));
    path.setAttribute(
      'stroke-dashoffset',
      String(actualPathLength * (1 - normalizedProgress)),
    );
  }, [nowPlayingOpen, normalizedProgress, currentTrack?.id, view]);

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

  const toggleAdvanced = () => {
    setShowQueue(false);
    setShowAdvanced((value) => !value);
  };
  const toggleQueue = () => {
    setShowAdvanced(false);
    setShowSleep(false);
    setShowQueue((value) => !value);
  };
  const playAlbumTrack = (track: LibraryTrack) => {
    setShowQueue(false);
    setShowAdvanced(false);
    void service.playContext(albumTracks, track.id);
  };

  return (
    <div className="now-playing-overlay" role="presentation">
      <section className="now-playing-screen" style={style} role="dialog" aria-modal="true" aria-label="Now playing">
        <div className="now-playing-screen__glow" aria-hidden="true" />
        <header className="now-playing-header">
          <button
            type="button"
            className="playback-icon-button"
            onClick={closeNowPlaying}
            aria-label="Close now playing"
          >
            <ArrowDown size={21} />
          </button>
          <div className="np-view-switch" role="group" aria-label="Player view">
            <button
              type="button"
              aria-pressed={view === 'album'}
              className={view === 'album' ? 'is-active' : ''}
              onClick={() => { setView('album'); setShowAdvanced(false); setShowQueue(false); }}
            >
              Album
            </button>
            <button
              type="button"
              aria-pressed={view === 'playing'}
              className={view === 'playing' ? 'is-active' : ''}
              onClick={() => { setView('playing'); setShowAdvanced(false); setShowQueue(false); }}
            >
              Playing
            </button>
          </div>
          <button
            type="button"
            className="now-playing-header__queue"
            onClick={toggleQueue}
            aria-label={showQueue ? 'Close queue' : 'Open queue'}
            aria-expanded={showQueue}
            aria-controls="now-playing-queue"
          >
            <ListMusic size={19} />
            <span>Queue</span>
            <small>{upcoming.length}</small>
          </button>
        </header>

        <div className={'now-playing-content' + (view === 'album' ? ' now-playing-content--album' : ' now-playing-content--playing')}>
          {state.error ? <div className="playback-error" role="alert">{state.error}</div> : null}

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
                <button type="button" className="playback-icon-button playback-skip" aria-label="Previous track" onClick={() => void service.skipToPrevious()}>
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
                <button type="button" className="playback-icon-button playback-skip" aria-label="Next track" onClick={() => void service.skipToNext()}>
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
                <button type="button" onClick={toggleAdvanced} aria-expanded={showAdvanced}>
                  <SlidersHorizontal size={15} /> More controls
                </button>
              </div>
            </section>
          ) : (
            <section className="np-playing-view" aria-label="Expanded now playing">
              <div className="np-playing-artwork-wrap">
                <Artwork
                  artworkId={currentTrack.artworkId}
                  alt={currentTrack.title + ' album artwork'}
                  className="np-playing-artwork"
                />
                <div className="np-playing-artwork__shade" aria-hidden="true" />
                <svg className="np-playing-progress" viewBox="0 0 360 360" preserveAspectRatio="xMidYMid meet" role="progressbar" aria-label="Artwork playback progress" aria-valuemin={0} aria-valuemax={ARTWORK_PROGRESS_MAX} aria-valuenow={progress}>
                  <defs>
                    <clipPath id={artworkClipId} clipPathUnits="objectBoundingBox">
                      <path d="M 0.05556 0.05556 H 0.94444 V 0.69444 C 0.94444 0.82778 0.76111 0.94444 0.5 0.94444 C 0.23889 0.94444 0.05556 0.82778 0.05556 0.69444 Z" />
                    </clipPath>
                  </defs>
                  <path className="np-playing-progress__track" d={ARTWORK_PROGRESS_PATH} />
                  <path
                    ref={artworkProgressPathRef}
                    className="np-playing-progress__value"
                    d={ARTWORK_PROGRESS_PATH}
                  />
                </svg>
                {state.isBuffering || state.status === 'loading'
                  ? <span className="now-playing-buffering">LOADING</span>
                  : null}
              </div>

              <div className="np-playing-track">
                <div className="np-playing-track__copy">
                  <h1 title={currentTrack.title}>{currentTrack.title}</h1>
                  <p>{currentTrack.artist || 'Unknown Artist'}</p>
                  <span>{albumName}</span>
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
                  className={'playback-mode-button' + (state.shuffleMode !== 'off' ? ' is-active' : '')}
                  aria-label={'Shuffle ' + state.shuffleMode}
                  title={'Shuffle ' + state.shuffleMode}
                  onClick={() => void service.setShuffleMode(cycleShuffle(state.shuffleMode))}
                >
                  <Shuffle size={19} />
                  <small>{state.shuffleMode === 'smart' ? 'SMART' : state.shuffleMode === 'normal' ? 'ON' : 'OFF'}</small>
                </button>
                <button type="button" className="playback-icon-button playback-skip" aria-label="Previous track" onClick={() => void service.skipToPrevious()}>
                  <SkipBack size={24} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className="playback-main-control"
                  aria-label={state.status === 'playing' ? 'Pause' : 'Play'}
                  onClick={() => void (state.status === 'playing' ? service.pause() : service.play())}
                >
                  {state.status === 'playing' ? <Pause size={25} fill="currentColor" /> : <Play size={25} fill="currentColor" />}
                </button>
                <button type="button" className="playback-icon-button playback-skip" aria-label="Next track" onClick={() => void service.skipToNext()}>
                  <SkipForward size={24} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className={'playback-mode-button' + (state.repeatMode !== 'off' ? ' is-active' : '')}
                  aria-label={'Repeat ' + state.repeatMode}
                  title={'Repeat ' + state.repeatMode}
                  onClick={() => service.setRepeatMode(cycleRepeat(state.repeatMode))}
                >
                  <Repeat size={19} />
                  <small>{state.repeatMode === 'one' ? '1' : state.repeatMode === 'all' ? 'ALL' : 'OFF'}</small>
                </button>
              </div>

              <div className="now-playing-utility-actions">
                <button
                  type="button"
                  className={showAdvanced ? 'is-active' : ''}
                  onClick={toggleAdvanced}
                  aria-expanded={showAdvanced}
                  aria-controls="now-playing-advanced"
                >
                  <SlidersHorizontal size={16} />
                  <span>More controls</span>
                  {state.sleepTimerMode !== 'off' ? <small>{timerLabel}</small> : null}
                </button>
                <button
                  type="button"
                  className="np-favourite-inline"
                  onClick={() => void toggleFavourite()}
                  aria-label={favourite ? 'Remove from favourites' : 'Add to favourites'}
                >
                  <Heart size={16} fill={favourite ? 'currentColor' : 'none'} />
                  <span>{favourite ? 'Saved' : 'Favourite'}</span>
                </button>
              </div>
            </section>
          )}

          {showAdvanced ? (
            <section className="playback-secondary-panel" id="now-playing-advanced" aria-label="More playback controls">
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
            <section className="playback-queue-panel" id="now-playing-queue" aria-label="Playback queue">
              <div className="playback-queue-panel__heading">
                <div><span className="eyebrow">UP NEXT</span><strong>Queue</strong></div>
                <button type="button" onClick={() => service.clearUpcoming()} disabled={!upcoming.length}>Clear</button>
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

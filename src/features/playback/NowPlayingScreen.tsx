import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowDown, Heart, ListMusic, Minus, Pause, Play, Repeat, Shuffle,
  SkipBack, SkipForward, Volume2, VolumeX, X, Clock3, TimerReset,
} from 'lucide-react';
import { Artwork } from '../../components/common/Artwork';
import { getArtwork, setTrackFavourite } from '../../services/library/database';
import { usePlayback } from './PlaybackContext';
import type { LibraryTrack } from '../../types/library';
import type { RepeatMode, ShuffleMode } from '../../types/music';

function formatTime(valueMs: number): string {
  const seconds = Math.max(0, Math.floor((Number.isFinite(valueMs) ? valueMs : 0) / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function cycleShuffle(mode: ShuffleMode): ShuffleMode {
  return mode === 'off' ? 'normal' : mode === 'normal' ? 'smart' : 'off';
}

function cycleRepeat(mode: RepeatMode): RepeatMode {
  return mode === 'off' ? 'all' : mode === 'all' ? 'one' : 'off';
}

export function NowPlayingScreen() {
  const {
    service, state, currentTrack, queueTracks, options, nowPlayingOpen, closeNowPlaying,
  } = usePlayback();
  const [showQueue, setShowQueue] = useState(false);
  const [showSleep, setShowSleep] = useState(false);
  const [customMinutes, setCustomMinutes] = useState('30');
  const [fadeSeconds, setFadeSeconds] = useState('0');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [artworkPalettes, setArtworkPalettes] = useState<Record<string, string>>({});
  const [favouriteOverrides, setFavouriteOverrides] = useState<Record<string, boolean>>({});
  const palette = currentTrack ? artworkPalettes[currentTrack.id] ?? 'rgba(126, 143, 129, 0.20)' : 'rgba(126, 143, 129, 0.20)';
  const favourite = currentTrack ? favouriteOverrides[currentTrack.id] ?? Boolean(currentTrack.isFavourite) : false;
  const activeTrackId = currentTrack?.id;
  const activeArtworkId = currentTrack?.artworkId;

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | undefined;
    if (!activeTrackId || !activeArtworkId) return () => { cancelled = true; };
    void getArtwork(activeArtworkId).then((record) => {
      if (!record || cancelled) return;
      objectUrl = URL.createObjectURL(record.blob);
      const image = new Image();
      image.onload = () => {
        if (cancelled) return;
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 12;
          canvas.height = 12;
          const context = canvas.getContext('2d', { willReadFrequently: true });
          if (!context) return;
          context.drawImage(image, 0, 0, 12, 12);
          const pixels = context.getImageData(0, 0, 12, 12).data;
          let red = 0;
          let green = 0;
          let blue = 0;
          let count = 0;
          for (let index = 0; index < pixels.length; index += 4) {
            red += pixels[index] ?? 0;
            green += pixels[index + 1] ?? 0;
            blue += pixels[index + 2] ?? 0;
            count += 1;
          }
          const r = Math.round(red / count);
          const g = Math.round(green / count);
          const b = Math.round(blue / count);
          setArtworkPalettes((previous) => ({ ...previous, [activeTrackId]: 'rgba(' + r + ', ' + g + ', ' + b + ', 0.25)' }));
        } catch {
          setArtworkPalettes((previous) => ({ ...previous, [activeTrackId]: 'rgba(126, 143, 129, 0.20)' }));
        }
      };
      image.src = objectUrl;
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activeTrackId, activeArtworkId]);

  const queueIndex = state.currentTrackId ? state.queueTrackIds.indexOf(state.currentTrackId) : -1;
  const upcomingIds = useMemo(
    () => queueIndex >= 0 ? state.queueTrackIds.slice(queueIndex + 1) : state.queueTrackIds,
    [queueIndex, state.queueTrackIds],
  );
  const upcoming = upcomingIds
    .map((id) => queueTracks.find((track) => track.id === id))
    .filter((track): track is LibraryTrack => Boolean(track));

  if (!nowPlayingOpen || !currentTrack) return null;

  const style = { '--player-artwork-glow': palette } as CSSProperties;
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
    ? 'Stops after this track'
    : state.sleepTimerMode === 'countdown'
      ? 'Stops in ' + formatTime(state.sleepTimerRemainingMs)
      : 'Sleep timer off';

  return (
    <div className="now-playing-overlay" role="presentation">
      <section className="now-playing-screen" style={style} role="dialog" aria-modal="true" aria-label="Now playing">
        <div className="now-playing-screen__glow" aria-hidden="true" />
        <header className="now-playing-header">
          <button type="button" className="playback-icon-button" onClick={closeNowPlaying} aria-label="Close now playing"><ArrowDown size={21} /></button>
          <div><span className="eyebrow">NOW PLAYING</span><small>LOCAL LIBRARY</small></div>
          <button type="button" className="playback-icon-button" onClick={() => setShowQueue((value) => !value)} aria-label="Toggle queue" aria-expanded={showQueue}><ListMusic size={21} /></button>
        </header>

        <div className="now-playing-content">
          {state.error ? <div className="playback-error" role="alert">{state.error}</div> : null}
          <div className="now-playing-artwork-wrap">
            <Artwork artworkId={currentTrack.artworkId} alt={currentTrack.title + ' album artwork'} className="now-playing-artwork" />
            {state.isBuffering ? <span className="now-playing-buffering">LOADING AUDIO</span> : null}
          </div>

          <div className="now-playing-track">
            <div className="now-playing-track__copy">
              <span className="eyebrow">{currentTrack.album || 'LOCAL TRACK'}</span>
              <h1 title={currentTrack.title}>{currentTrack.title}</h1>
              <p>{currentTrack.artist || 'Unknown Artist'}</p>
            </div>
            <button type="button" className={'playback-icon-button playback-favourite' + (favourite ? ' is-active' : '')} aria-label={favourite ? 'Remove from favourites' : 'Add to favourites'} onClick={() => void toggleFavourite()}>
              <Heart size={22} fill={favourite ? 'currentColor' : 'none'} />
            </button>
          </div>

          <div className="now-playing-timeline">
            <input
              type="range"
              min="0"
              max={Math.max(state.durationMs, 1)}
              step="500"
              value={Math.min(state.positionMs, state.durationMs || state.positionMs)}
              aria-label="Track position"
              onChange={(event) => void service.seek(Number(event.target.value))}
            />
            <div><span>{formatTime(state.positionMs)}</span><span>{formatTime(state.durationMs)}</span></div>
          </div>

          <div className="now-playing-controls">
            <button type="button" className={'playback-mode-button' + (state.shuffleMode !== 'off' ? ' is-active' : '')} aria-label={'Shuffle ' + state.shuffleMode} title={'Shuffle ' + state.shuffleMode} onClick={() => void service.setShuffleMode(cycleShuffle(state.shuffleMode))}>
              <Shuffle size={19} /><small>{state.shuffleMode === 'smart' ? 'SMART' : state.shuffleMode === 'normal' ? 'ON' : 'OFF'}</small>
            </button>
            <button type="button" className="playback-icon-button" aria-label="Previous track" onClick={() => void service.skipToPrevious()}><SkipBack size={23} fill="currentColor" /></button>
            <button type="button" className="playback-main-control" aria-label={state.status === 'playing' ? 'Pause' : 'Play'} onClick={() => void (state.status === 'playing' ? service.pause() : service.play())}>
              {state.status === 'playing' ? <Pause size={25} fill="currentColor" /> : <Play size={25} fill="currentColor" />}
            </button>
            <button type="button" className="playback-icon-button" aria-label="Next track" onClick={() => void service.skipToNext()}><SkipForward size={23} fill="currentColor" /></button>
            <button type="button" className={'playback-mode-button' + (state.repeatMode !== 'off' ? ' is-active' : '')} aria-label={'Repeat ' + state.repeatMode} title={'Repeat ' + state.repeatMode} onClick={() => service.setRepeatMode(cycleRepeat(state.repeatMode))}>
              <Repeat size={19} /><small>{state.repeatMode === 'one' ? '1' : state.repeatMode === 'all' ? 'ALL' : 'OFF'}</small>
            </button>
          </div>

          <div className="now-playing-tools">
            <div className="playback-tool-row">
              <label htmlFor="playback-speed">Speed</label>
              <select id="playback-speed" value={state.playbackRate} onChange={(event) => service.setPlaybackRate(Number(event.target.value))}>
                {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((rate) => <option value={rate} key={rate}>{rate === 1 ? '1× Normal' : rate + '×'}</option>)}
              </select>
            </div>
            <div className="playback-tool-row playback-volume">
              <button type="button" className="playback-icon-button" aria-label={state.muted ? 'Unmute' : 'Mute'} onClick={() => service.setMuted(!state.muted)}>
                {state.muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
              </button>
              <input type="range" min="0" max="1" step="0.01" value={state.volume} aria-label="Volume" onChange={(event) => service.setVolume(Number(event.target.value))} />
            </div>
          </div>

          <div className="now-playing-secondary">
            <button type="button" onClick={() => setShowQueue((value) => !value)}><ListMusic size={16} /> Queue <span>{upcoming.length}</span></button>
            <button type="button" onClick={() => setShowSleep((value) => !value)}><Clock3 size={16} /> Sleep timer</button>
            <span>{timerLabel}</span>
          </div>

          {showSleep ? (
            <section className="sleep-timer-panel" aria-label="Sleep timer settings">
              <div className="sleep-timer-panel__heading"><strong>Sleep timer</strong><button type="button" aria-label="Close sleep timer" onClick={() => setShowSleep(false)}><X size={17} /></button></div>
              <div className="sleep-timer-presets">
                {[15, 30, 45, 60].map((minutes) => <button type="button" key={minutes} onClick={() => service.startSleepTimer({ minutes, fadeSeconds: Number(fadeSeconds) })}>{minutes} min</button>)}
                <button type="button" onClick={() => service.startSleepTimer({ stopAfterCurrentTrack: true })}>End of track</button>
              </div>
              <div className="sleep-timer-custom">
                <label htmlFor="sleep-custom-minutes">Custom minutes</label>
                <input id="sleep-custom-minutes" type="number" min="1" max="720" value={customMinutes} onChange={(event) => setCustomMinutes(event.target.value)} />
                <button type="button" onClick={startCountdown}>Start</button>
              </div>
              <div className="playback-tool-row"><label htmlFor="sleep-fade">Fade out</label><select id="sleep-fade" value={fadeSeconds} onChange={(event) => setFadeSeconds(event.target.value)}><option value="0">Off</option><option value="5">5 seconds</option><option value="10">10 seconds</option><option value="15">15 seconds</option><option value="30">30 seconds</option></select></div>
              {state.sleepTimerMode !== 'off' ? <button className="sleep-timer-cancel" type="button" onClick={() => service.cancelSleepTimer()}><TimerReset size={15} /> Cancel timer</button> : null}
            </section>
          ) : null}

          {showQueue ? (
            <section className="playback-queue-panel" aria-label="Upcoming queue">
              <div className="playback-queue-panel__heading"><div><span className="eyebrow">UP NEXT</span><strong>Queue</strong></div><button type="button" onClick={() => service.clearUpcoming()} disabled={!upcoming.length}>Clear</button></div>
              {upcoming.length ? (
                <div className="playback-queue-list">
                  {upcoming.map((track) => (
                    <div
                      className="playback-queue-item"
                      key={track.id}
                      draggable
                      onDragStart={(event) => { setDraggedId(track.id); event.dataTransfer.setData('text/plain', track.id); }}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={(event) => {
                        event.preventDefault();
                        const fromId = draggedId || event.dataTransfer.getData('text/plain');
                        if (fromId) service.reorderUpcoming(fromId, track.id);
                        setDraggedId(null);
                      }}
                      onDragEnd={() => setDraggedId(null)}
                    >
                      <button type="button" className="playback-queue-item__play" onClick={() => void service.playQueuedTrack(track.id)} aria-label={'Play ' + track.title + ' now'}>
                        <Artwork artworkId={track.artworkId} alt="" className="playback-queue-item__art" />
                        <span><strong>{track.title}</strong><small>{track.artist || 'Unknown Artist'}</small></span>
                      </button>
                      <button type="button" className="playback-icon-button" aria-label={'Remove ' + track.title + ' from queue'} onClick={() => service.removeFromQueue(track.id)}><Minus size={17} /></button>
                    </div>
                  ))}
                </div>
              ) : <p className="playback-queue-empty">There are no upcoming tracks in this queue.</p>}
              <p className="playback-queue-hint">Drag tracks to change their order.</p>
            </section>
          ) : null}

          <div className="now-playing-capabilities">
            <span>Crossfade is not available in this browser engine.</span>
            <span>Gapless playback cannot be guaranteed by browser audio.</span>
            <label><input type="checkbox" checked={options.resumePositionEnabled} onChange={(event) => void service.updateOptions({ resumePositionEnabled: event.target.checked })} /> Remember position for each track</label>
          </div>
        </div>
      </section>
    </div>
  );
}
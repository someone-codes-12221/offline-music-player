import { useEffect, useMemo, useState, type CSSProperties, type DragEvent, type ChangeEvent } from 'react';
import {
  ArrowDown, ArrowLeft, ArrowUp, AudioLines, Clock3, Heart, ListMusic,
  Maximize2, Minus, Pause, Play, Repeat, Repeat1, Shuffle,
  SkipBack, SkipForward, Volume1, Volume2, VolumeX, X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Artwork } from '../../components/common/Artwork';
import { getArtwork, replaceAudioSourceWithBlob, setTrackFavourite } from '../../services/library/database';
import { validateReselectedFile } from '../../services/playback/localAudioSource';
import { usePlayback } from './PlaybackContext';
import type { LibraryTrack } from '../../types/library';
import './playback.css';

function formatTime(valueMs: number): string {
  if (!Number.isFinite(valueMs) || valueMs < 0) return '0:00';
  const totalSeconds = Math.floor(valueMs / 1000);
  return Math.floor(totalSeconds / 60) + ':' + String(totalSeconds % 60).padStart(2, '0');
}

function formatRemaining(valueMs: number): string {
  const seconds = Math.max(0, Math.ceil(valueMs / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function formatSleepTimer(valueMs: number | null): string {
  return valueMs === null ? 'After this track' : formatRemaining(valueMs);
}

async function extractArtworkColour(track: LibraryTrack | null): Promise<string | null> {
  if (!track?.artworkId || typeof createImageBitmap !== 'function') return null;
  let bitmap: ImageBitmap | undefined;
  try {
    const artwork = await getArtwork(track.artworkId);
    if (!artwork) return null;
    bitmap = await createImageBitmap(artwork.blob);
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, 1, 1);
    const pixel = context.getImageData(0, 0, 1, 1).data;
    const red = Math.round((pixel[0] ?? 0) * 0.68);
    const green = Math.round((pixel[1] ?? 0) * 0.68);
    const blue = Math.round((pixel[2] ?? 0) * 0.68);
    return 'rgb(' + red + ' ' + green + ' ' + blue + ')';
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export function NowPlayingPage() {
  const { snapshot, service } = usePlayback();
  const track = snapshot.currentTrack;
  const [queueOpen, setQueueOpen] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [fadeOut, setFadeOut] = useState(false);
  const [customMinutes, setCustomMinutes] = useState('20');
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const [artColourResult, setArtColourResult] = useState<{ trackId: string; colour: string | null } | null>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [localError, setLocalError] = useState('');
  const [favouriteBusy, setFavouriteBusy] = useState(false);

  useEffect(() => {
    if (!track) return;
    let active = true;
    void extractArtworkColour(track).then((colour) => {
      if (active) setArtColourResult({ trackId: track.id, colour });
    });
    return () => { active = false; };
  }, [track]);

  useEffect(() => {
    const update = () => setRemainingMs(service.getSleepRemainingMs());
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [service, snapshot.sleepTimer?.endsAt, snapshot.sleepTimer?.stopAfterTrack]);

  const upcoming = useMemo(
    () => snapshot.queue.slice(Math.max(0, snapshot.queueIndex + 1)),
    [snapshot.queue, snapshot.queueIndex],
  );
  const progress = snapshot.durationMs > 0
    ? Math.min(100, snapshot.positionMs / snapshot.durationMs * 100)
    : 0;
  const playing = snapshot.status === 'playing' || snapshot.status === 'buffering';
  const artColour = artColourResult && track && artColourResult.trackId === track.id
    ? artColourResult.colour
    : null;
  const playerStyle = { '--now-playing-art-colour': artColour ?? 'var(--color-accent)' } as CSSProperties;

  const onReselectFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || !track) return;
    setLocalError('');
    try {
      validateReselectedFile(track, file);
      await replaceAudioSourceWithBlob(track.id, file, file.name);
      await service.playQueueTrack(track.id);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'The selected file could not be used.');
    }
  };

  const toggleFavourite = async () => {
    if (!track || favouriteBusy) return;
    setFavouriteBusy(true);
    try {
      await setTrackFavourite(track.id, !track.isFavourite);
      await service.refreshCurrentTrack();
    } catch {
      setLocalError('The favourite could not be saved to local storage.');
    } finally {
      setFavouriteBusy(false);
    }
  };

  const moveQueueItem = (trackId: string, targetIndex: number) => {
    void service.moveQueueTrack(trackId, targetIndex);
  };

  const handleDrop = (event: DragEvent<HTMLLIElement>, targetIndex: number) => {
    event.preventDefault();
    if (draggedIndex === null) return;
    const draggedTrack = snapshot.queue[draggedIndex];
    if (draggedTrack) moveQueueItem(draggedTrack.id, targetIndex);
    setDraggedIndex(null);
  };

  if (!track) {
    return (
      <div className="page page-enter now-playing-empty">
        <div className="now-playing-empty__symbol"><AudioLines size={32} /></div>
        <p className="eyebrow">NOW PLAYING</p>
        <h1>Nothing playing yet.</h1>
        <p>Choose a track from your local library to start listening.</p>
        <Link className="now-playing-back-link" to="/library"><ArrowLeft size={16} /> Go to your library</Link>
      </div>
    );
  }

  const artist = track.artist || 'Unknown artist';
  const album = track.album || 'Unknown album';

  return (
    <div className="page page-enter now-playing-page" style={playerStyle}>
      <header className="now-playing-header">
        <Link className="now-playing-back" to="/library" aria-label="Back to library"><ArrowLeft size={19} /></Link>
        <div>
          <span className="eyebrow">NOW PLAYING</span>
          <strong>LOCAL PLAYER</strong>
        </div>
        <button
          className="now-playing-header__queue"
          type="button"
          aria-label="Open queue"
          aria-expanded={queueOpen}
          onClick={() => setQueueOpen((open) => !open)}
        >
          <ListMusic size={20} />
          <span>{upcoming.length}</span>
        </button>
      </header>

      <div className="now-playing-atmosphere" aria-hidden="true" />
      <section className="now-playing-main" aria-label="Current track">
        <div className="now-playing-artwork-wrap">
          <Artwork artworkId={track.artworkId} alt={track.album + ' artwork'} className="now-playing-artwork" />
          <span className="now-playing-artwork__edge" aria-hidden="true" />
        </div>

        <div className="now-playing-metadata">
          <div className="now-playing-metadata__copy">
            <h1>{track.title}</h1>
            <p>{artist}<span> · </span>{album}</p>
          </div>
          <button
            className={'now-playing-favourite' + (track.isFavourite ? ' is-active' : '')}
            type="button"
            aria-label={track.isFavourite ? 'Remove from favourites' : 'Add to favourites'}
            aria-pressed={track.isFavourite}
            onClick={() => void toggleFavourite()}
            disabled={favouriteBusy}
          >
            <Heart size={21} fill={track.isFavourite ? 'currentColor' : 'none'} />
          </button>
        </div>

        <div className="now-playing-progress">
          <input
            className="now-playing-seek"
            type="range"
            min="0"
            max={Math.max(snapshot.durationMs, 1)}
            step="500"
            value={Math.min(snapshot.positionMs, snapshot.durationMs || snapshot.positionMs)}
            aria-label="Playback position"
            onChange={(event) => void service.seek(Number(event.currentTarget.value))}
            style={{ '--playback-progress': progress + '%' } as CSSProperties}
          />
          <div className="now-playing-time">
            <span>{formatTime(snapshot.positionMs)}</span>
            <span>{formatTime(snapshot.durationMs)}</span>
          </div>
        </div>

        <div className="now-playing-controls">
          <button
            className={'now-playing-mode' + (snapshot.shuffleMode !== 'off' ? ' is-active' : '')}
            type="button"
            aria-label={'Shuffle mode: ' + snapshot.shuffleMode}
            title={'Shuffle: ' + snapshot.shuffleMode}
            onClick={() => {
              const next = snapshot.shuffleMode === 'off' ? 'normal' : snapshot.shuffleMode === 'normal' ? 'smart' : 'off';
              void service.setShuffleMode(next);
            }}
          >
            <Shuffle size={19} />
            {snapshot.shuffleMode === 'smart' ? <small>SMART</small> : null}
          </button>
          <button className="now-playing-skip" type="button" aria-label="Previous track" onClick={() => void service.skipToPrevious()}>
            <SkipBack size={24} fill="currentColor" />
          </button>
          <button
            className="now-playing-play"
            type="button"
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={() => void service.togglePlayPause()}
          >
            {playing ? <Pause size={25} fill="currentColor" /> : <Play size={25} fill="currentColor" />}
          </button>
          <button className="now-playing-skip" type="button" aria-label="Next track" onClick={() => void service.skipToNext()}>
            <SkipForward size={24} fill="currentColor" />
          </button>
          <button
            className={'now-playing-mode' + (snapshot.repeatMode !== 'off' ? ' is-active' : '')}
            type="button"
            aria-label={'Repeat mode: ' + snapshot.repeatMode}
            title={'Repeat: ' + snapshot.repeatMode}
            onClick={() => {
              const next = snapshot.repeatMode === 'off' ? 'all' : snapshot.repeatMode === 'all' ? 'one' : 'off';
              void service.setRepeatMode(next);
            }}
          >
            {snapshot.repeatMode === 'one' ? <Repeat1 size={19} /> : <Repeat size={19} />}
          </button>
        </div>

        <div className="now-playing-status" aria-live="polite">
          {snapshot.status === 'resolving' ? 'LOCATING ORIGINAL FILE…' : null}
          {snapshot.status === 'loading' ? 'LOADING AUDIO…' : null}
          {snapshot.status === 'buffering' ? 'BUFFERING…' : null}
          {snapshot.status === 'error' ? 'PLAYBACK NEEDS ATTENTION' : null}
          {snapshot.status === 'playing' ? 'PLAYING FROM YOUR DEVICE' : null}
          {snapshot.status === 'paused' ? 'PAUSED' : null}
          {snapshot.status === 'idle' ? 'READY' : null}
        </div>
        {snapshot.error || localError ? (
          <div className="now-playing-error" role="alert">
            <p>{localError || snapshot.error}</p>
            {(snapshot.error?.toLowerCase().includes('access') || snapshot.error?.toLowerCase().includes('source is missing') || snapshot.error?.toLowerCase().includes('locally stored audio copy') || snapshot.error?.toLowerCase().includes('file reference') || snapshot.error?.toLowerCase().includes('reopen this file')) ? (
              <label className="now-playing-reselect">
                Reselect original file
                <input type="file" accept="audio/*,.mp3,.flac,.wav,.m4a,.aac,.ogg,.opus" onChange={onReselectFile} />
              </label>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="now-playing-tools" aria-label="Playback options">
        <div className="now-playing-tool-row">
          <div className="now-playing-tool-row__label"><Clock3 size={16} /><span>Sleep timer</span></div>
          <button type="button" onClick={() => setTimerOpen((open) => !open)}>
            {snapshot.sleepTimer ? formatSleepTimer(remainingMs) : 'Off'}
          </button>
        </div>
        {timerOpen ? (
          <div className="now-playing-tool-panel">
            <div className="now-playing-presets">
              {[15, 30, 45, 60].map((minutes) => (
                <button type="button" key={minutes} onClick={() => service.setSleepTimer(minutes, fadeOut)}>{minutes} min</button>
              ))}
            </div>
            <div className="now-playing-custom-timer">
              <label htmlFor="custom-sleep-minutes">Custom minutes</label>
              <input id="custom-sleep-minutes" type="number" min="1" max="240" value={customMinutes} onChange={(event) => setCustomMinutes(event.currentTarget.value)} />
              <button type="button" onClick={() => service.setSleepTimer(Number(customMinutes), fadeOut)}>Start</button>
            </div>
            <label className="now-playing-checkbox">
              <input type="checkbox" checked={fadeOut} onChange={(event) => setFadeOut(event.currentTarget.checked)} />
              Fade volume out over the final 10 seconds
            </label>
            <button className="now-playing-cancel-timer" type="button" onClick={() => service.setStopAfterTrack(fadeOut)}>Stop after this track</button>
            {snapshot.sleepTimer ? <button className="now-playing-cancel-timer" type="button" onClick={() => service.cancelSleepTimer()}>Cancel active timer</button> : null}
          </div>
        ) : null}

        <div className="now-playing-tool-row">
          <div className="now-playing-tool-row__label"><AudioLines size={16} /><span>Playback speed</span></div>
          <select aria-label="Playback speed" value={snapshot.playbackRate} onChange={(event) => service.setPlaybackRate(Number(event.currentTarget.value))}>
            {SPEED_OPTIONS.map((speed) => <option key={speed} value={speed}>{speed.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}×</option>)}
          </select>
        </div>

        <div className="now-playing-volume">
          <button type="button" aria-label={snapshot.muted || snapshot.volume === 0 ? 'Unmute' : 'Mute'} onClick={() => service.setMuted(!snapshot.muted)}>
            {snapshot.muted || snapshot.volume === 0 ? <VolumeX size={17} /> : snapshot.volume < 0.5 ? <Volume1 size={17} /> : <Volume2 size={17} />}
          </button>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={snapshot.volume}
            aria-label="Volume"
            onChange={(event) => service.setVolume(Number(event.currentTarget.value))}
          />
          <span>{Math.round(snapshot.volume * 100)}%</span>
        </div>

        <button className="now-playing-advanced-toggle" type="button" aria-expanded={advancedOpen} onClick={() => setAdvancedOpen((open) => !open)}>
          Playback details {advancedOpen ? <Minus size={15} /> : <Maximize2 size={15} />}
        </button>
        {advancedOpen ? (
          <div className="now-playing-compatibility">
            <p><strong>Crossfade:</strong> Not offered by this single-deck browser engine. A reliable overlapping transition needs a separate, platform-tested audio path.</p>
            <p><strong>Gapless:</strong> The next track is not guaranteed to start without a gap. Browser decoders and file formats can introduce delays.</p>
            <p><strong>Background playback:</strong> Media Session controls are registered where supported, but Android lock-screen, notification and headset behaviour needs native integration.</p>
            <label className="now-playing-checkbox">
              <input type="checkbox" checked={snapshot.rememberPosition} onChange={(event) => service.setRememberPosition(event.currentTarget.checked)} />
              Remember position for each track
            </label>
          </div>
        ) : null}
      </section>

      <section className="now-playing-queue-section">
        <button className="now-playing-queue-heading" type="button" onClick={() => setQueueOpen((open) => !open)} aria-expanded={queueOpen}>
          <span><ListMusic size={17} /> Up next <small>{upcoming.length} tracks</small></span>
          {queueOpen ? <X size={17} /> : <Maximize2 size={16} />}
        </button>
        {queueOpen ? (
          <div className="now-playing-queue">
            <div className="now-playing-queue__actions">
              <span>QUEUE ORDER</span>
              <button type="button" onClick={() => void service.clearUpcoming()} disabled={!upcoming.length}>Clear upcoming</button>
            </div>
            <ol>
              {snapshot.queue.map((item, index) => (
                <li
                  key={item.id}
                  className={index === snapshot.queueIndex ? 'is-current' : ''}
                  draggable={index > snapshot.queueIndex}
                  onDragStart={() => setDraggedIndex(index)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => handleDrop(event, index)}
                  onDragEnd={() => setDraggedIndex(null)}
                >
                  <button className="now-playing-queue__play" type="button" onClick={() => void service.playQueueTrack(item.id)} aria-label={'Play ' + item.title}>
                    {index === snapshot.queueIndex ? <AudioLines size={16} /> : <Play size={15} />}
                  </button>
                  <span className="now-playing-queue__copy">
                    <strong>{item.title}</strong>
                    <small>{item.artist || 'Unknown artist'}{index === snapshot.queueIndex ? ' · NOW PLAYING' : ''}</small>
                  </span>
                  {index > snapshot.queueIndex ? (
                    <span className="now-playing-queue__reorder">
                      <button type="button" aria-label={'Move ' + item.title + ' up'} disabled={index === snapshot.queueIndex + 1} onClick={() => moveQueueItem(item.id, index - 1)}><ArrowUp size={14} /></button>
                      <button type="button" aria-label={'Move ' + item.title + ' down'} disabled={index === snapshot.queue.length - 1} onClick={() => moveQueueItem(item.id, index + 1)}><ArrowDown size={14} /></button>
                      <button type="button" aria-label={'Remove ' + item.title + ' from queue'} onClick={() => void service.removeFromQueue(item.id)}><X size={14} /></button>
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
            {!upcoming.length ? <p className="now-playing-queue__empty">No upcoming tracks.</p> : null}
            <p className="now-playing-queue__hint">Drag tracks to reorder, or use the arrow controls.</p>
          </div>
        ) : null}
      </section>
    </div>
  );
}

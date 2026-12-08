import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown, Clock3, Heart, ListMusic, Minus, Pause, Play, Repeat,
  Shuffle, SkipBack, SkipForward, SlidersHorizontal, TimerReset,
  Volume2, VolumeX, X, AudioLines, Sparkles,
} from 'lucide-react';
import { Artwork } from '../../components/common/Artwork';
import { getArtwork, setTrackFavourite } from '../../services/library/database';
import { getExperienceSettings } from '../../services/experience/experienceStore';
import type { ExperienceSettings } from '../../types/experience';
import { VisualizerCanvas } from '../experience/VisualizerCanvas';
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
  const navigate = useNavigate();
  const [experienceSettings, setExperienceSettings] = useState<ExperienceSettings | null>(null);
  const [compactAnalyser, setCompactAnalyser] = useState<AnalyserNode | null>(null);
  const [compactVisualizerOpen, setCompactVisualizerOpen] = useState(false);
  const [experienceMessage, setExperienceMessage] = useState('');
  const [showQueue, setShowQueue] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showSleep, setShowSleep] = useState(false);
  const [customMinutes, setCustomMinutes] = useState('30');
  const [fadeSeconds, setFadeSeconds] = useState('0');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [artworkPalettes, setArtworkPalettes] = useState<Record<string, string>>({});
  const [favouriteOverrides, setFavouriteOverrides] = useState<Record<string, boolean>>({});
  const palette = currentTrack
    ? artworkPalettes[currentTrack.id] ?? 'rgba(126, 143, 129, 0.20)'
    : 'rgba(126, 143, 129, 0.20)';
  const favourite = currentTrack
    ? favouriteOverrides[currentTrack.id] ?? Boolean(currentTrack.isFavourite)
    : false;
  const activeTrackId = currentTrack?.id;
  const activeArtworkId = currentTrack?.artworkId;

  useEffect(() => {
    let active = true;
    if (!nowPlayingOpen) return () => { active = false; };
    void getExperienceSettings().then((settings) => {
      if (active) setExperienceSettings(settings);
    }).catch(() => {
      if (active) setExperienceMessage('Visual experience settings could not be loaded.');
    });
    return () => { active = false; };
  }, [nowPlayingOpen]);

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
          setArtworkPalettes((previous) => ({
            ...previous,
            [activeTrackId]: 'rgba(' + r + ', ' + g + ', ' + b + ', 0.25)',
          }));
        } catch {
          setArtworkPalettes((previous) => ({
            ...previous,
            [activeTrackId]: 'rgba(126, 143, 129, 0.20)',
          }));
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
  const openExperience = (path: '/visualizer' | '/lyrics' | '/visualizer?view=settings') => {
    closeNowPlaying();
    navigate(path);
  };
  const toggleCompactVisualizer = async () => {
    if (compactVisualizerOpen) {
      setCompactVisualizerOpen(false);
      return;
    }
    const analyser = await service.resumeAudioAnalysis().catch(() => null);
    setCompactAnalyser(analyser);
    setCompactVisualizerOpen(true);
    setExperienceMessage(analyser
      ? ''
      : 'This browser cannot provide live audio analysis. Playback is not affected.');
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
          <span className="now-playing-header__label">NOW PLAYING</span>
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

        <div className="now-playing-content">
          {state.error ? <div className="playback-error" role="alert">{state.error}</div> : null}

          <div className="now-playing-artwork-wrap">
            <Artwork
              artworkId={currentTrack.artworkId}
              alt={currentTrack.title + ' album artwork'}
              className="now-playing-artwork"
            />
            {state.isBuffering || state.status === 'loading'
              ? <span className="now-playing-buffering">LOADING</span>
              : null}
          </div>

          <div className="now-playing-track">
            <div className="now-playing-track__copy">
              <h1 title={currentTrack.title}>{currentTrack.title}</h1>
              <p>{currentTrack.artist || 'Unknown Artist'}</p>
              <span>{currentTrack.album || 'Unknown Album'}</span>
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

          <div className="now-playing-timeline">
            <input
              type="range"
              min="0"
              max={Math.max(state.durationMs, 1)}
              step="250"
              value={Math.min(state.positionMs, state.durationMs)}
              aria-label="Track position"
              aria-valuetext={formatTime(state.positionMs) + ' of ' + formatTime(state.durationMs)}
              disabled={state.durationMs <= 0 || state.status === 'loading'}
              onChange={(event) => void service.seek(Number(event.target.value))}
            />
            <div>
              <span>{formatTime(state.positionMs)}</span>
              <span>{formatTime(state.durationMs)}</span>
            </div>
          </div>

          <div className="now-playing-controls">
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
            <button
              type="button"
              className="playback-icon-button playback-skip"
              aria-label="Previous track"
              onClick={() => void service.skipToPrevious()}
            >
              <SkipBack size={24} fill="currentColor" />
            </button>
            <button
              type="button"
              className="playback-main-control"
              aria-label={state.status === 'playing' ? 'Pause' : 'Play'}
              onClick={() => void (state.status === 'playing' ? service.pause() : service.play())}
            >
              {state.status === 'playing'
                ? <Pause size={25} fill="currentColor" />
                : <Play size={25} fill="currentColor" />}
            </button>
            <button
              type="button"
              className="playback-icon-button playback-skip"
              aria-label="Next track"
              onClick={() => void service.skipToNext()}
            >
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
              className={showQueue ? 'is-active' : ''}
              onClick={toggleQueue}
              aria-expanded={showQueue}
              aria-controls="now-playing-queue"
            >
              <ListMusic size={16} />
              <span>Queue</span>
              <small>{upcoming.length}</small>
            </button>
          </div>

          {showAdvanced ? (
            <section className="playback-secondary-panel" id="now-playing-advanced" aria-label="More playback controls">
              <div className="playback-secondary-panel__heading">
                <strong>Playback settings</strong>
                <button type="button" aria-label="Close playback settings" onClick={() => setShowAdvanced(false)}>
                  <X size={17} />
                </button>
              </div>
              <div className="playback-experience-entry" aria-label="Music experiences">
                <button type="button" onClick={() => openExperience('/visualizer')}>
                  <AudioLines size={15} /><span>Visualizer Studio</span>
                </button>
                <button type="button" onClick={() => openExperience('/lyrics')}>
                  <Sparkles size={15} /><span>Animated Lyrics</span>
                </button>
                <button type="button" onClick={() => openExperience('/visualizer?view=settings')}>
                  <SlidersHorizontal size={15} /><span>Visual settings</span>
                </button>
              </div>
              {experienceSettings?.visualizer.showInNowPlaying && experienceSettings.visualEffectsEnabled ? (
                <div className="playback-compact-visualizer">
                  <button type="button" className="playback-compact-visualizer__toggle" onClick={() => void toggleCompactVisualizer()} aria-expanded={compactVisualizerOpen}>
                    <AudioLines size={15} /> {compactVisualizerOpen ? 'Hide compact visualizer' : 'Show compact visualizer'}
                  </button>
                  {compactVisualizerOpen ? (
                    compactAnalyser ? (
                      <VisualizerCanvas
                        analyser={compactAnalyser}
                        style={experienceSettings.visualizer.style}
                        settings={experienceSettings.visualizer}
                        playing={state.status === 'playing'}
                        artworkId={currentTrack.artworkId}
                        compact
                      />
                    ) : <p className="experience-status">Live audio analysis is not available in this browser.</p>
                  ) : null}
                </div>
              ) : null}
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
              {experienceMessage ? <p className="experience-status" role="status">{experienceMessage}</p> : null}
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

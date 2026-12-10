import type { LibraryTrack, StoredAudioSource } from '../../types/library';
import type {
  PlaybackHistoryEntry,
  PlaybackOptions,
  PlaybackState,
  RepeatMode,
  ShuffleMode,
  Track,
} from '../../types/music';
import {
  DEFAULT_PLAYBACK_OPTIONS,
  getArtwork,
  getPlaybackOptions,
  getPlaybackState,
  getTrackPlaybackStats,
  getTrackRecord,
  getAllTrackResumePositions,
  getStoredAudioSource,
  loadLibrarySnapshot,
  savePlaybackOptions,
  savePlaybackState,
  saveTrackResumePosition,
  recordQualifiedListeningHistory,
  updateListeningHistory,
} from '../library/database';
import { WebAudioPipeline } from './audioPipeline';
import { moveQueueItem, smartShuffle, shuffleUpcoming } from './queue';
import {
  getContinuousListenedDeltaMs,
  getVerifiedDurationMs,
  hasReachedListeningThreshold,
} from './listeningHistory';
import type { PlaybackService, SleepTimerRequest } from './PlaybackService';

interface AudioPermissionHandle {
  queryPermission?: (options: { mode: 'read' }) => Promise<PermissionState>;
  requestPermission?: (options: { mode: 'read' }) => Promise<PermissionState>;
  getFile: () => Promise<File>;
}

interface ActiveListeningSession {
  id: string;
  trackId: string;
  startedAt: string;
  totalDurationMs: number;
  listenedMs: number;
  title: string;
  artist?: string;
  album?: string;
  artistIds?: string[];
  artworkId?: string;
  genre?: string;
  year?: number;
  qualifiedAt?: string;
  persisted: boolean;
  persistencePromise?: Promise<void>;
}

interface ListeningProgressSample {
  positionMs: number;
  atMs: number;
}

interface AudioDeck {
  index: 0 | 1;
  element: HTMLAudioElement;
  objectUrl?: string;
  activeSourceUrl?: string;
  loadedTrackId?: string;
  loadedGeneration: number;
  mediaMetadataReady: boolean;
  listeners: {
    timeupdate: () => void;
    loadedmetadata: () => void;
    durationchange: () => void;
    playing: () => void;
    pause: () => void;
    waiting: () => void;
    canplay: () => void;
    ended: () => void;
    error: () => void;
    seeking: () => void;
    seeked: () => void;
  };
}

interface CrossfadeRun {
  outgoingIndex: 0 | 1;
  incomingIndex: 0 | 1;
  startedAt: number;
  durationMs: number;
  ticker: ReturnType<typeof setInterval>;
}

const PAUSE_FADE_MS = 160;
const RESUME_FADE_SECONDS = 0.18;

function monotonicNow(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function createListeningSessionId(): string {
  return globalThis.crypto?.randomUUID?.() ??
    'play-' + Date.now() + '-' + Math.random().toString(36).slice(2);
}

const INITIAL_STATE: PlaybackState = {
  status: 'idle',
  currentTrackId: null,
  queueTrackIds: [],
  positionMs: 0,
  durationMs: 0,
  shuffleMode: 'off',
  repeatMode: 'off',
  playbackRate: 1,
  volume: 0.8,
  muted: false,
  isBuffering: false,
  error: null,
  sleepTimerMode: 'off',
  sleepTimerEndsAt: null,
  sleepTimerRemainingMs: 0,
};

function uniqueTracks(tracks: LibraryTrack[]): LibraryTrack[] {
  const seen = new Set<string>();
  return tracks.filter((track) => {
    if (seen.has(track.id)) return false;
    seen.add(track.id);
    return true;
  });
}

function audioErrorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    return 'Playback was blocked by the browser. Tap Play to start the track.';
  }
  if (error instanceof DOMException && error.name === 'NotSupportedError') {
    return 'This audio format or codec cannot be played by this browser.';
  }
  if (error instanceof Error && /permission|denied|revoked/i.test(error.message)) {
    return 'Access to the original file has expired. Re-select the music file or folder, then try again.';
  }
  if (error instanceof Error && /not found|unavailable/i.test(error.message)) {
    return 'The original audio file is unavailable. Re-import or re-select this file to restore access.';
  }
  return error instanceof Error ? error.message : 'The audio file could not be opened.';
}

export class WebPlaybackService implements PlaybackService {
  private readonly decks: [AudioDeck, AudioDeck];
  private activeDeckIndex: 0 | 1 = 0;
  private webAudio?: WebAudioPipeline | null;
  private readonly listeners = new Set<(state: PlaybackState) => void>();
  private readonly tracks = new Map<string, LibraryTrack>();
  private state: PlaybackState = { ...INITIAL_STATE };
  private options: PlaybackOptions = { ...DEFAULT_PLAYBACK_OPTIONS };
  private initializePromise?: Promise<void>;
  private mediaArtworkUrl?: string;
  private mediaSessionTrackId?: string;
  private sourceOrder: string[] = [];
  private loadGeneration = 0;
  private playbackRequestId = 0;
  private crossfadeGeneration = 0;
  private crossfadePreparingId?: string;
  private crossfadeRun?: CrossfadeRun;
  private preloadGeneration = 0;
  private preloadingTrackId?: string;
  private readonly resumePositions = new Map<string, number>();
  private listeningSession?: ActiveListeningSession;
  private historySample?: ListeningProgressSample;
  private lastHistoryWrite = 0;
  private lastResumeWrite = 0;
  private pendingResumeMs = 0;
  private sleepTimeout?: ReturnType<typeof setTimeout>;
  private sleepTicker?: ReturnType<typeof setInterval>;
  private fadeTicker?: ReturnType<typeof setInterval>;
  private pauseFadeTimer?: ReturnType<typeof setTimeout>;
  private sleepStopAfterTrack = false;
  private sleepFadeSeconds = 0;

  constructor(
    audio: HTMLAudioElement = new Audio(),
    secondaryAudio: HTMLAudioElement = new Audio(),
  ) {
    this.decks = [
      this.createDeck(0, audio),
      this.createDeck(1, secondaryAudio),
    ];
    this.decks[0].element.volume = this.state.volume;
    this.decks[1].element.volume = this.state.volume;
    this.installMediaSessionHandlers();
  }

  private get activeDeck(): AudioDeck {
    return this.decks[this.activeDeckIndex];
  }

  private get standbyDeck(): AudioDeck {
    return this.decks[this.activeDeckIndex === 0 ? 1 : 0];
  }

  private get audio(): HTMLAudioElement {
    return this.activeDeck.element;
  }

  private createDeck(index: 0 | 1, element: HTMLAudioElement): AudioDeck {
    element.preload = 'auto';
    element.setAttribute('playsinline', 'true');
    const deck: AudioDeck = {
      index,
      element,
      loadedGeneration: 0,
      mediaMetadataReady: false,
      listeners: {
        timeupdate: () => this.onTimeUpdate(deck),
        loadedmetadata: () => this.onLoadedMetadata(deck),
        durationchange: () => this.onLoadedMetadata(deck),
        playing: () => this.onPlaying(deck),
        pause: () => this.onPause(deck),
        waiting: () => this.onWaiting(deck),
        canplay: () => this.onCanPlay(deck),
        ended: () => this.onEnded(deck),
        error: () => this.onError(deck),
        seeking: () => this.onSeeking(deck),
        seeked: () => this.onSeeked(deck),
      },
    };
    element.addEventListener('timeupdate', deck.listeners.timeupdate);
    element.addEventListener('loadedmetadata', deck.listeners.loadedmetadata);
    element.addEventListener('durationchange', deck.listeners.durationchange);
    element.addEventListener('playing', deck.listeners.playing);
    element.addEventListener('pause', deck.listeners.pause);
    element.addEventListener('waiting', deck.listeners.waiting);
    element.addEventListener('canplay', deck.listeners.canplay);
    element.addEventListener('ended', deck.listeners.ended);
    element.addEventListener('error', deck.listeners.error);
    element.addEventListener('seeking', deck.listeners.seeking);
    element.addEventListener('seeked', deck.listeners.seeked);
    return deck;
  }

  private destroyDeck(deck: AudioDeck): void {
    const { element, listeners } = deck;
    element.pause();
    element.removeEventListener('timeupdate', listeners.timeupdate);
    element.removeEventListener('loadedmetadata', listeners.loadedmetadata);
    element.removeEventListener('durationchange', listeners.durationchange);
    element.removeEventListener('playing', listeners.playing);
    element.removeEventListener('pause', listeners.pause);
    element.removeEventListener('waiting', listeners.waiting);
    element.removeEventListener('canplay', listeners.canplay);
    element.removeEventListener('ended', listeners.ended);
    element.removeEventListener('error', listeners.error);
    element.removeEventListener('seeking', listeners.seeking);
    element.removeEventListener('seeked', listeners.seeked);
    element.removeAttribute('src');
    element.load();
    this.releaseDeckObjectUrl(deck);
  }

  private ensureWebAudio(): WebAudioPipeline | null {
    if (this.webAudio === null) return null;
    if (!this.webAudio) {
      this.webAudio = WebAudioPipeline.tryCreate([
        this.decks[0].element,
        this.decks[1].element,
      ]);
      if (this.webAudio) {
        this.webAudio.setDeckGain(this.activeDeckIndex, 1);
        this.webAudio.setDeckGain(this.activeDeckIndex === 0 ? 1 : 0, 0);
        this.webAudio.setMasterVolume(this.state.muted ? 0 : this.state.volume);
        this.webAudio.applyEqualizer(
          Boolean(this.options.equalizerEnabled),
          this.options.equalizerBands ?? [0, 0, 0, 0, 0],
        );
      }
    }
    if (this.webAudio) this.webAudio.resume();
    return this.webAudio;
  }

  private setMasterAudioLevel(level: number, rampSeconds = 0, startFrom?: number): void {
    const safeLevel = Math.max(0, Math.min(1, level));
    if (this.webAudio) {
      this.webAudio.setMasterVolume(safeLevel, rampSeconds, startFrom);
      return;
    }
    this.decks.forEach((deck) => {
      if (!this.crossfadeRun || deck.index === this.activeDeckIndex) {
        deck.element.volume = safeLevel;
      }
    });
  }

  private setDeckBlend(deckIndex: 0 | 1, level: number): void {
    const safeLevel = Math.max(0, Math.min(1, level));
    if (this.webAudio) {
      this.webAudio.setDeckGain(deckIndex, safeLevel);
      return;
    }
    this.decks[deckIndex].element.volume = (this.state.muted ? 0 : this.state.volume) * safeLevel;
  }

  getState = (): PlaybackState => ({ ...this.state, queueTrackIds: [...this.state.queueTrackIds] });

  getAudioEnergy = (): number => {
    if (this.state.status !== 'playing' || !this.webAudio) return 0;
    return this.webAudio.getAudioEnergy();
  };

  getPlaybackProgress = (): number => {
    if (!this.isActiveMediaReady()) return 0;

    const duration = this.getActiveAudioDurationSeconds();
    const currentTime = this.audio.currentTime;
    if (!duration || !Number.isFinite(currentTime) || currentTime < 0) return 0;

    return Math.min(1, Math.max(0, currentTime / duration));
  };

  getCurrentTrack(): LibraryTrack | null {
    return this.state.currentTrackId ? this.tracks.get(this.state.currentTrackId) ?? null : null;
  }

  getQueueTracks(): LibraryTrack[] {
    return this.state.queueTrackIds
      .map((id) => this.tracks.get(id))
      .filter((track): track is LibraryTrack => Boolean(track));
  }

  getOptions(): PlaybackOptions {
    return {
      ...this.options,
      equalizerBands: this.options.equalizerBands ? [...this.options.equalizerBands] as [number, number, number, number, number] : [0, 0, 0, 0, 0],
    };
  }

  subscribe = (listener: (state: PlaybackState) => void): (() => void) => {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  };

  async initialize(): Promise<void> {
    if (!this.initializePromise) this.initializePromise = this.restore();
    return this.initializePromise;
  }

  private async restore(): Promise<void> {
    const [snapshot, saved, options, resumePositions] = await Promise.all([
      loadLibrarySnapshot(),
      getPlaybackState(),
      getPlaybackOptions(),
      getAllTrackResumePositions(),
    ]);
    this.setLibraryTracks(snapshot.tracks);
    this.options = options;
    this.resumePositions.clear();
    for (const savedPosition of resumePositions) {
      if (Number.isFinite(savedPosition.positionMs) && savedPosition.positionMs >= 0) {
        this.resumePositions.set(savedPosition.trackId, savedPosition.positionMs);
      }
    }
    const queueTrackIds = (saved?.queueTrackIds ?? []).filter((id) => this.tracks.has(id));
    const currentTrackId = saved?.currentTrackId && this.tracks.has(saved.currentTrackId)
      ? saved.currentTrackId
      : null;
    const restoredQueueTrackIds = currentTrackId && !queueTrackIds.includes(currentTrackId)
      ? [currentTrackId, ...queueTrackIds]
      : queueTrackIds;
    this.sourceOrder = (saved?.sourceOrderTrackIds ?? queueTrackIds)
      .filter((id) => this.tracks.has(id) && restoredQueueTrackIds.includes(id));
    for (const id of restoredQueueTrackIds) {
      if (!this.sourceOrder.includes(id)) this.sourceOrder.push(id);
    }
    const volume = saved?.volume ?? 0.8;
    const muted = saved?.muted ?? false;
    const playbackRate = saved?.playbackRate ?? 1;
    this.decks.forEach((deck) => {
      deck.element.volume = volume;
      deck.element.muted = muted;
      deck.element.playbackRate = playbackRate;
    });
    this.state = {
      ...INITIAL_STATE,
      currentTrackId,
      queueTrackIds: restoredQueueTrackIds,
      shuffleMode: saved?.shuffleMode ?? 'off',
      repeatMode: saved?.repeatMode ?? 'off',
      playbackRate,
      volume,
      muted,
      status: currentTrackId ? 'paused' : 'idle',
      durationMs: 0,
    };
    this.emit();
    this.updateMediaSession();
  }

  setLibraryTracks(tracks: LibraryTrack[]): void {
    for (const track of uniqueTracks(tracks)) this.tracks.set(track.id, track);
  }

  async load(track: Track): Promise<void> {
    const libraryTrack = track as LibraryTrack;
    this.tracks.set(track.id, libraryTrack);
    this.sourceOrder = [track.id];
    this.state = { ...this.state, queueTrackIds: [track.id] };
    await this.activateTrack(track.id, false, true);
  }

  async playContext(context: LibraryTrack[], startTrackId: string): Promise<void> {
    const available = uniqueTracks(context);
    if (!available.some((track) => track.id === startTrackId)) {
      throw new Error('This track is no longer available in the current library view.');
    }
    this.setLibraryTracks(available);
    const ids = available.map((track) => track.id);
    const startIndex = ids.indexOf(startTrackId);
    const before = ids.slice(0, startIndex);
    const upcoming = ids.slice(startIndex + 1);
    this.sourceOrder = [...ids];
    let queue = ids;
    if (this.state.shuffleMode === 'normal') {
      queue = [...before, startTrackId, ...shuffleUpcoming(upcoming, Math.random, this.state.currentTrackId ?? undefined)];
    }
    if (this.state.shuffleMode === 'smart') {
      const stats = await getTrackPlaybackStats();
      queue = [...before, startTrackId, ...smartShuffle(upcoming, stats)];
    }
    this.state = { ...this.state, queueTrackIds: queue };
    this.persist();
    this.emit();
    await this.activateTrack(startTrackId, true, true);
  }

  async playShuffled(context: LibraryTrack[]): Promise<void> {
    const available = uniqueTracks(context);
    if (!available.length) return;
    this.setLibraryTracks(available);
    const ids = available.map((track) => track.id);
    const pickedIndex = Math.floor(Math.random() * available.length);
    const startTrack = available[pickedIndex]!;
    const remainingIds = ids.filter((id) => id !== startTrack.id);
    this.sourceOrder = [...ids];
    const queue = [startTrack.id, ...shuffleUpcoming(remainingIds, Math.random, this.state.currentTrackId ?? undefined)];
    this.state = {
      ...this.state,
      shuffleMode: 'normal',
      queueTrackIds: queue,
    };
    this.persist();
    this.emit();
    await this.activateTrack(startTrack.id, true, true);
  }

  async playTrack(track: LibraryTrack, context: LibraryTrack[] = [track]): Promise<void> {
    this.setLibraryTracks(context);
    await this.playContext(context, track.id);
  }

  async addToQueue(track: LibraryTrack): Promise<void> {
    this.setLibraryTracks([track]);
    if (this.state.queueTrackIds.includes(track.id)) return;
    this.sourceOrder = [...this.sourceOrder.filter((id) => id !== track.id), track.id];
    this.state = { ...this.state, queueTrackIds: [...this.state.queueTrackIds, track.id] };
    this.persist();
    this.emit();
  }

  async playNext(track: LibraryTrack): Promise<void> {
    this.setLibraryTracks([track]);
    const currentId = this.state.currentTrackId;
    const queue = this.state.queueTrackIds.filter((id) => id !== track.id);
    const currentIndex = currentId ? queue.indexOf(currentId) : -1;
    queue.splice(currentIndex + 1, 0, track.id);
    this.sourceOrder = [...queue];
    this.state = { ...this.state, queueTrackIds: queue };
    this.persist();
    this.emit();
  }

  async playQueuedTrack(trackId: string): Promise<void> {
    const index = this.state.queueTrackIds.indexOf(trackId);
    if (index < 0) return;
    this.state = { ...this.state, queueTrackIds: this.state.queueTrackIds.slice(index) };
    this.sourceOrder = [...this.state.queueTrackIds];
    this.persist();
    this.emit();
    await this.activateTrack(trackId, true, true);
  }

  removeFromQueue(trackId: string): void {
    if (trackId === this.state.currentTrackId) return;
    this.state = { ...this.state, queueTrackIds: this.state.queueTrackIds.filter((id) => id !== trackId) };
    this.sourceOrder = this.sourceOrder.filter((id) => id !== trackId);
    this.persist();
    this.emit();
  }

  clearUpcoming(): void {
    const currentId = this.state.currentTrackId;
    this.state = { ...this.state, queueTrackIds: currentId ? [currentId] : [] };
    this.sourceOrder = currentId ? [currentId] : [];
    this.persist();
    this.emit();
  }

  reorderUpcoming(fromId: string, toId: string): void {
    const currentId = this.state.currentTrackId;
    const currentIndex = currentId ? this.state.queueTrackIds.indexOf(currentId) : -1;
    const before = currentIndex >= 0 ? this.state.queueTrackIds.slice(0, currentIndex + 1) : [];
    const upcoming = currentIndex >= 0 ? this.state.queueTrackIds.slice(currentIndex + 1) : this.state.queueTrackIds;
    this.state = { ...this.state, queueTrackIds: [...before, ...moveQueueItem(upcoming, fromId, toId)] };
    this.sourceOrder = [...this.state.queueTrackIds];
    this.persist();
    this.emit();
  }

  private clearPauseFade(): void {
    if (this.pauseFadeTimer !== undefined) {
      clearTimeout(this.pauseFadeTimer);
      this.pauseFadeTimer = undefined;
    }
  }

  async play(): Promise<void> {
    this.clearPauseFade();
    const id = this.state.currentTrackId ?? this.state.queueTrackIds[0];
    if (!id) return;
    if (!this.activeDeck.loadedTrackId || this.activeDeck.loadedTrackId !== id || !this.audio.src) {
      await this.activateTrack(id, true, true);
      return;
    }
    await this.startPlayback(this.loadGeneration, true);
  }

  async pause(): Promise<void> {
    this.playbackRequestId += 1;
    this.cancelCrossfade();
    this.clearPauseFade();

    const pipeline = this.webAudio;
    if (pipeline && this.state.status === 'playing' && !this.state.muted && !this.audio.paused) {
      this.historySample = undefined;
      this.update({ status: 'paused', isBuffering: false });
      this.persist();
      pipeline.setMasterVolume(0.0001, PAUSE_FADE_MS / 1000);
      const targetAudio = this.audio;
      const reqId = this.playbackRequestId;
      this.pauseFadeTimer = setTimeout(() => {
        this.pauseFadeTimer = undefined;
        if (this.playbackRequestId !== reqId) return;
        targetAudio.pause();
        pipeline.setMasterVolume(this.state.muted ? 0 : this.state.volume, 0);
      }, PAUSE_FADE_MS);
      await Promise.all([this.persistResumePosition(), this.persistHistory(false)]);
      return;
    }

    this.audio.pause();
    this.update({ status: 'paused', isBuffering: false });
    this.persist();
    await Promise.all([this.persistResumePosition(), this.persistHistory(false)]);
  }

  async seek(positionMs: number): Promise<void> {
    if (!this.state.currentTrackId || !Number.isFinite(positionMs) || !this.isActiveMediaReady()) return;
    const maximum = this.getActiveAudioDurationSeconds();
    if (!maximum) return;
    this.cancelCrossfade();
    const seconds = Math.max(0, Math.min(positionMs / 1000, maximum));
    try {
      // A seek changes the media position, not the amount actually listened to.
      this.historySample = undefined;
      this.audio.currentTime = seconds;
      this.update({ positionMs: seconds * 1000 });
      if (this.state.status === 'playing' && !this.audio.paused) {
        this.historySample = { positionMs: seconds * 1000, atMs: monotonicNow() };
      }
      void this.persistResumePosition();
    } catch {
      this.update({ error: 'This track is not ready to seek yet.' });
    }
  }

  async skipToNext(): Promise<void> {
    await this.advance(true);
  }

  async skipToPrevious(force = false): Promise<void> {
    if (!this.state.currentTrackId) return;
    if (!force && this.audio.currentTime > 3) {
      // The previous-track action at the start of a song is an intentional
      // replay, not a continuation of the earlier listening session.
      const pendingHistoryFlush = this.persistHistory(false, true);
      await this.seek(0);
      if (this.state.status === 'playing' && !this.audio.paused) {
        this.beginListeningSession();
        this.historySample = { positionMs: this.audio.currentTime * 1000, atMs: monotonicNow() };
      }
      await pendingHistoryFlush;
      return;
    }
    const index = this.state.queueTrackIds.indexOf(this.state.currentTrackId);
    const previousIndex = index - 1;
    if (previousIndex < 0) {
      await this.seek(0);
      return;
    }
    const previousTrackId = this.state.queueTrackIds[previousIndex];
    if (previousTrackId) await this.activateTrack(previousTrackId, true, true);
  }

  async setShuffleMode(mode: ShuffleMode): Promise<void> {
    if (mode === this.state.shuffleMode) return;
    const currentId = this.state.currentTrackId;
    const index = currentId ? this.state.queueTrackIds.indexOf(currentId) : -1;
    const upcoming = index >= 0 ? this.state.queueTrackIds.slice(index + 1) : this.state.queueTrackIds;
    let reordered = upcoming;
    if (mode === 'off') {
      const present = new Set(this.state.queueTrackIds);
      reordered = [
        ...this.sourceOrder.filter((id) => present.has(id) && id !== currentId),
        ...this.state.queueTrackIds.filter((id) => !this.sourceOrder.includes(id) && id !== currentId),
      ];
      const before = index >= 0 ? this.state.queueTrackIds.slice(0, index) : [];
      this.state = {
        ...this.state,
        shuffleMode: mode,
        queueTrackIds: [...before, ...(currentId ? [currentId] : []), ...reordered.filter((id) => !before.includes(id))],
      };
      this.persist();
      this.emit();
      return;
    }
    if (mode === 'normal') reordered = shuffleUpcoming(upcoming, Math.random, currentId ?? undefined);
    if (mode === 'smart') {
      const stats = await getTrackPlaybackStats();
      reordered = smartShuffle(upcoming, stats);
    }
    this.state = {
      ...this.state,
      shuffleMode: mode,
      queueTrackIds: index >= 0
        ? [...this.state.queueTrackIds.slice(0, index), currentId as string, ...reordered]
        : reordered,
    };
    this.persist();
    this.emit();
  }

  setRepeatMode(mode: RepeatMode): void {
    this.update({ repeatMode: mode });
    this.persist();
  }

  setPlaybackRate(rate: number): void {
    const allowed = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
    const safeRate = allowed.includes(rate) ? rate : 1;
    this.decks.forEach((deck) => {
      deck.element.playbackRate = safeRate;
    });
    this.update({ playbackRate: safeRate });
    this.persist();
  }

  setVolume(volume: number): void {
    const safeVolume = Math.max(0, Math.min(1, volume));
    this.decks.forEach((deck) => {
      deck.element.muted = false;
    });
    this.update({ volume: safeVolume, muted: false });
    this.setMasterAudioLevel(safeVolume);
    this.persist();
  }

  setMuted(muted: boolean): void {
    this.decks.forEach((deck) => {
      deck.element.muted = muted;
    });
    this.update({ muted });
    this.setMasterAudioLevel(muted ? 0 : this.state.volume);
    this.persist();
  }

  async updateOptions(patch: Partial<PlaybackOptions>): Promise<void> {
    const rawBands = patch.equalizerBands ?? this.options.equalizerBands ?? [0, 0, 0, 0, 0];
    const equalizerBands = rawBands.map((gain) => Math.max(-12, Math.min(12, Number.isFinite(gain) ? gain : 0))) as [number, number, number, number, number];
    this.options = {
      ...this.options,
      ...patch,
      id: 'playback-options',
      crossfadeEnabled: patch.crossfadeEnabled ?? this.options.crossfadeEnabled,
      crossfadeDurationSeconds: Math.max(1, Math.min(12, patch.crossfadeDurationSeconds ?? this.options.crossfadeDurationSeconds)),
      equalizerEnabled: patch.equalizerEnabled ?? this.options.equalizerEnabled,
      equalizerPreset: patch.equalizerPreset ?? this.options.equalizerPreset,
      equalizerBands,
    };
    if (this.options.equalizerEnabled) this.ensureWebAudio();
    this.webAudio?.applyEqualizer(Boolean(this.options.equalizerEnabled), equalizerBands);
    await savePlaybackOptions(this.options);
    this.emit();
  }

  startSleepTimer(request: SleepTimerRequest): void {
    this.cancelSleepTimer();
    const fadeSeconds = Math.max(0, Math.min(30, request.fadeSeconds ?? 0));
    if (request.stopAfterCurrentTrack) {
      this.sleepStopAfterTrack = true;
      this.sleepFadeSeconds = 0;
      this.update({
        sleepTimerMode: 'track-end',
        sleepTimerEndsAt: null,
        sleepTimerRemainingMs: 0,
      });
      return;
    }
    const minutes = Math.max(1, Math.min(720, request.minutes ?? 30));
    const durationMs = minutes * 60_000;
    const endsAt = Date.now() + durationMs;
    this.sleepStopAfterTrack = false;
    this.sleepFadeSeconds = fadeSeconds;
    this.update({
      sleepTimerMode: 'countdown',
      sleepTimerEndsAt: endsAt,
      sleepTimerRemainingMs: durationMs,
    });
    this.sleepTicker = setInterval(() => {
      const remaining = Math.max(0, endsAt - Date.now());
      this.update({ sleepTimerRemainingMs: remaining });
    }, 1000);
    const fadeDelay = Math.max(0, durationMs - fadeSeconds * 1000);
    this.sleepTimeout = setTimeout(() => {
      if (this.sleepFadeSeconds > 0) void this.fadeAndStop(this.sleepFadeSeconds);
      else void this.stopForSleepTimer();
    }, fadeDelay);
  }

  cancelSleepTimer(): void {
    const wasFading = Boolean(this.fadeTicker);
    if (this.sleepTimeout) clearTimeout(this.sleepTimeout);
    if (this.sleepTicker) clearInterval(this.sleepTicker);
    if (this.fadeTicker) clearInterval(this.fadeTicker);
    this.sleepTimeout = undefined;
    this.sleepTicker = undefined;
    this.fadeTicker = undefined;
    if (wasFading) this.setMasterAudioLevel(this.state.muted ? 0 : this.state.volume);
    this.sleepStopAfterTrack = false;
    this.sleepFadeSeconds = 0;
    this.update({
      sleepTimerMode: 'off',
      sleepTimerEndsAt: null,
      sleepTimerRemainingMs: 0,
    });
  }

  async destroy(): Promise<void> {
    await this.persistResumePosition();
    await this.persistHistory(false, true);
    this.cancelSleepTimer();
    this.cancelCrossfade();
    this.clearPauseFade();
    this.playbackRequestId += 1;
    this.destroyDeck(this.decks[0]);
    this.destroyDeck(this.decks[1]);
    this.webAudio?.destroy();
    this.webAudio = undefined;
    if (this.mediaArtworkUrl) URL.revokeObjectURL(this.mediaArtworkUrl);
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        const session = navigator.mediaSession;
        (['play', 'pause', 'nexttrack', 'previoustrack', 'seekbackward', 'seekforward', 'seekto'] as MediaSessionAction[])
          .forEach((action) => session.setActionHandler(action, null));
        session.metadata = null;
        session.playbackState = 'none';
      } catch { /* Media Session can be unavailable in embedded browsers. */ }
    }
    this.listeners.clear();
  }

  private update(patch: Partial<PlaybackState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    const snapshot = this.getState();
    this.listeners.forEach((listener) => {
      try { listener(snapshot); } catch { /* One subscriber must not break the audio engine. */ }
    });
    this.updateMediaSession();
  }

  private persist(): void {
    const state = this.state;
    void savePlaybackState({
      currentTrackId: state.currentTrackId,
      queueTrackIds: state.queueTrackIds,
      sourceOrderTrackIds: this.sourceOrder,
      shuffleMode: state.shuffleMode,
      repeatMode: state.repeatMode,
      playbackRate: state.playbackRate,
      volume: state.volume,
      muted: state.muted,
    }).catch(() => undefined);
  }

  private async persistHistory(completed = false, resetSession = false): Promise<void> {
    const session = this.listeningSession;
    if (resetSession) {
      if (this.listeningSession === session) this.listeningSession = undefined;
      this.historySample = undefined;
      this.lastHistoryWrite = 0;
    }
    if (!session?.qualifiedAt) return;

    try {
      await this.persistQualifiedSession(session);
      if (session.persisted) {
        await updateListeningHistory(session.id, session.listenedMs, completed);
      }
    } catch {
      // Storage failures must never interrupt playback or queue transitions.
    }
  }

  private async persistQualifiedSession(session: ActiveListeningSession): Promise<void> {
    if (!session.qualifiedAt || session.persisted) return;
    if (session.persistencePromise) return session.persistencePromise;

    const entry: PlaybackHistoryEntry = {
      id: session.id,
      trackId: session.trackId,
      startedAt: session.startedAt,
      qualifiedAt: session.qualifiedAt,
      listenedMs: session.listenedMs,
      totalDurationMs: session.totalDurationMs,
      completed: false,
      title: session.title,
      artist: session.artist,
      album: session.album,
      artistIds: session.artistIds,
      artworkId: session.artworkId,
      genre: session.genre,
      year: session.year,
    };

    const pending = recordQualifiedListeningHistory(entry).then(async () => {
      session.persisted = true;
      this.lastHistoryWrite = Date.now();
      // The session may have continued while IndexedDB was committing.
      if (session.listenedMs > entry.listenedMs) {
        await updateListeningHistory(session.id, session.listenedMs, false);
      }
    });
    session.persistencePromise = pending;
    try {
      await pending;
    } finally {
      if (session.persistencePromise === pending) session.persistencePromise = undefined;
    }
  }

  private sampleListeningProgress(allowEnded = false): void {
    const session = this.listeningSession;
    if (
      !session ||
      session.trackId !== this.state.currentTrackId ||
      this.state.status !== 'playing' ||
      (this.audio.paused && !allowEnded) ||
      this.audio.seeking
    ) {
      this.historySample = undefined;
      return;
    }

    const positionMs = this.audio.currentTime * 1000;
    const atMs = monotonicNow();
    if (!Number.isFinite(positionMs) || positionMs < 0) {
      this.historySample = undefined;
      return;
    }

    const previous = this.historySample;
    if (previous) {
      const deltaMs = getContinuousListenedDeltaMs(
        previous.positionMs,
        positionMs,
        atMs - previous.atMs,
        this.audio.playbackRate || 1,
      );
      session.listenedMs += deltaMs;
    }
    this.historySample = { positionMs, atMs };

    if (!session.qualifiedAt && hasReachedListeningThreshold(session.listenedMs, session.totalDurationMs)) {
      session.qualifiedAt = new Date().toISOString();
      void this.persistQualifiedSession(session).catch(() => undefined);
    } else if (session.qualifiedAt && !session.persisted) {
      void this.persistQualifiedSession(session).catch(() => undefined);
    }

    if (session.qualifiedAt && session.persisted && Date.now() - this.lastHistoryWrite > 15_000) {
      this.lastHistoryWrite = Date.now();
      void updateListeningHistory(session.id, session.listenedMs, false).catch(() => undefined);
    }
  }

  private clearStandbyPreload(): void {
    this.preloadGeneration += 1;
    this.preloadingTrackId = undefined;
    if (this.crossfadeRun) return;
    const standby = this.standbyDeck;
    if (standby.loadedTrackId || standby.objectUrl) {
      standby.element.pause();
      standby.element.removeAttribute('src');
      standby.element.load();
      this.releaseDeckObjectUrl(standby);
      this.resetDeckMetadata(standby);
      this.setDeckBlend(standby.index, 0);
    }
  }

  private async preloadNextTrack(nextTrackId: string): Promise<void> {
    const standby = this.standbyDeck;
    if (
      this.crossfadeRun ||
      this.crossfadePreparingId ||
      this.preloadingTrackId === nextTrackId ||
      standby.loadedTrackId === nextTrackId
    ) return;

    this.clearStandbyPreload();
    const generation = ++this.preloadGeneration;
    this.preloadingTrackId = nextTrackId;

    try {
      const track = this.tracks.get(nextTrackId) ?? await getTrackRecord(nextTrackId);
      if (!track || generation !== this.preloadGeneration) {
        if (this.preloadingTrackId === nextTrackId) this.preloadingTrackId = undefined;
        return;
      }
      this.tracks.set(nextTrackId, track);

      const url = await this.resolveTrackSource(track, false);
      if (generation !== this.preloadGeneration || this.crossfadeRun) {
        URL.revokeObjectURL(url);
        if (this.preloadingTrackId === nextTrackId) this.preloadingTrackId = undefined;
        return;
      }

      this.releaseDeckObjectUrl(standby);
      this.resetDeckMetadata(standby);
      standby.objectUrl = url;
      standby.activeSourceUrl = url;
      standby.loadedTrackId = nextTrackId;
      standby.loadedGeneration = generation;
      standby.element.src = url;
      standby.element.playbackRate = this.state.playbackRate;
      standby.element.muted = this.state.muted;
      this.setDeckBlend(standby.index, 0);
      standby.element.load();
      if (this.preloadingTrackId === nextTrackId) this.preloadingTrackId = undefined;
    } catch {
      if (this.preloadingTrackId === nextTrackId) this.preloadingTrackId = undefined;
    }
  }

  private async activateGaplessStandby(nextTrackId: string): Promise<boolean> {
    const incomingDeck = this.standbyDeck;
    if (incomingDeck.loadedTrackId !== nextTrackId || !incomingDeck.activeSourceUrl) {
      return false;
    }

    const outgoingDeck = this.activeDeck;
    const loadGen = ++this.loadGeneration;
    this.playbackRequestId += 1;
    const reqId = this.playbackRequestId;

    this.activeDeckIndex = incomingDeck.index;
    incomingDeck.loadedGeneration = loadGen;
    this.pendingResumeMs = 0;

    this.setDeckBlend(incomingDeck.index, 1);
    this.setDeckBlend(outgoingDeck.index, 0);
    this.setMasterAudioLevel(this.state.muted ? 0 : this.state.volume);

    const durationMs = incomingDeck.mediaMetadataReady && Number.isFinite(incomingDeck.element.duration) && incomingDeck.element.duration > 0
      ? incomingDeck.element.duration * 1000
      : 0;

    this.update({
      currentTrackId: nextTrackId,
      status: 'playing',
      isBuffering: !incomingDeck.mediaMetadataReady,
      error: null,
      positionMs: 0,
      durationMs,
    });
    this.persist();

    // Tear down outgoing deck cleanly without delaying incoming playback.
    outgoingDeck.element.pause();
    outgoingDeck.element.removeAttribute('src');
    outgoingDeck.element.load();
    this.releaseDeckObjectUrl(outgoingDeck);
    this.resetDeckMetadata(outgoingDeck);

    try {
      await incomingDeck.element.play();
      if (reqId === this.playbackRequestId && this.isCurrentTrackLoad(loadGen)) {
        this.update({ status: incomingDeck.element.paused ? 'paused' : 'playing', isBuffering: false, error: null });
      }
      return true;
    } catch (error) {
      if (reqId === this.playbackRequestId && this.isCurrentTrackLoad(loadGen)) {
        this.update({
          status: error instanceof DOMException && error.name === 'NotAllowedError' ? 'paused' : 'error',
          isBuffering: false,
          error: audioErrorMessage(error),
        });
      }
      return true;
    }
  }

  private cancelCrossfade(): void {
    this.clearStandbyPreload();
    this.crossfadeGeneration += 1;
    this.crossfadePreparingId = undefined;
    const run = this.crossfadeRun;
    if (run) {
      clearInterval(run.ticker);
      this.crossfadeRun = undefined;
      const outgoing = this.decks[run.outgoingIndex];
      outgoing.element.pause();
      outgoing.element.removeAttribute('src');
      outgoing.element.load();
      this.releaseDeckObjectUrl(outgoing);
      this.resetDeckMetadata(outgoing);
      this.setDeckBlend(run.outgoingIndex, 0);
      this.setDeckBlend(run.incomingIndex, 1);
    }
  }

  private resetDeckMetadata(deck: AudioDeck): void {
    deck.activeSourceUrl = undefined;
    deck.loadedTrackId = undefined;
    deck.loadedGeneration = 0;
    deck.mediaMetadataReady = false;
  }

  private releaseDeckObjectUrl(deck: AudioDeck): void {
    if (deck.objectUrl && deck.objectUrl.startsWith('blob:')) URL.revokeObjectURL(deck.objectUrl);
    deck.objectUrl = undefined;
  }

  private async activateTrack(trackId: string, userInitiated: boolean, autoplay: boolean): Promise<void> {
    this.cancelCrossfade();
    this.clearPauseFade();

    const deck = this.activeDeck;
    const previousTrackId = deck.loadedTrackId === this.state.currentTrackId
      ? this.state.currentTrackId
      : null;
    const previousPositionMs = previousTrackId
      ? Math.max(0, deck.element.currentTime * 1000)
      : 0;
    const generation = ++this.loadGeneration;
    this.playbackRequestId += 1;

    this.resetDeckMetadata(deck);
    this.pendingResumeMs = this.options.resumePositionEnabled
      ? this.resumePositions.get(trackId) ?? 0
      : 0;
    this.update({
      currentTrackId: trackId,
      status: 'loading',
      isBuffering: true,
      error: null,
      positionMs: 0,
      durationMs: 0,
    });

    void Promise.all([
      this.persistTrackResumePosition(previousTrackId, previousPositionMs),
      this.persistHistory(false, true),
    ]).catch(() => undefined);

    deck.element.pause();
    deck.element.removeAttribute('src');
    deck.element.load();
    this.releaseDeckObjectUrl(deck);
    this.lastResumeWrite = 0;

    try {
      const track = this.tracks.get(trackId) ?? await getTrackRecord(trackId);
      if (generation !== this.loadGeneration) return;
      if (!track) {
        this.update({
          status: 'error',
          error: 'This track is no longer in the local library.',
          isBuffering: false,
          positionMs: 0,
          durationMs: 0,
        });
        return;
      }
      this.tracks.set(trackId, track);

      const url = await this.resolveTrackSource(track, userInitiated);
      if (generation !== this.loadGeneration) {
        URL.revokeObjectURL(url);
        return;
      }

      deck.objectUrl = url;
      deck.activeSourceUrl = url;
      deck.loadedTrackId = trackId;
      deck.loadedGeneration = generation;
      deck.element.src = url;
      deck.element.playbackRate = this.state.playbackRate;
      deck.element.muted = this.state.muted;
      this.setDeckBlend(deck.index, 1);
      this.setDeckBlend(deck.index === 0 ? 1 : 0, 0);
      this.setMasterAudioLevel(this.state.muted ? 0 : this.state.volume);
      deck.element.load();

      if (this.pendingResumeMs > 0 && this.isActiveMediaReady(generation)) {
        this.applyPendingResume();
      }

      this.persist();
      if (autoplay) {
        await this.startPlayback(generation, false);
      } else {
        this.update({ status: 'paused', isBuffering: !deck.mediaMetadataReady });
      }
    } catch (error) {
      if (generation !== this.loadGeneration) return;
      this.releaseDeckObjectUrl(deck);
      this.resetDeckMetadata(deck);
      this.update({
        status: 'error',
        isBuffering: false,
        error: audioErrorMessage(error),
        positionMs: 0,
        durationMs: 0,
      });
    }
  }

  private getNextQueueTrackId(): string | null {
    if (!this.state.currentTrackId) return null;
    const currentIndex = this.state.queueTrackIds.indexOf(this.state.currentTrackId);
    const nextIndex = currentIndex + 1;
    if (nextIndex < this.state.queueTrackIds.length) {
      return this.state.queueTrackIds[nextIndex] ?? null;
    }
    if (this.state.repeatMode === 'all' && this.state.queueTrackIds.length > 0) {
      return this.state.queueTrackIds[0] ?? null;
    }
    return null;
  }

  private async beginCrossfade(nextTrackId: string, remainingSeconds: number): Promise<void> {
    if (this.crossfadePreparingId || this.crossfadeRun) return;
    const generation = ++this.crossfadeGeneration;
    this.crossfadePreparingId = nextTrackId;

    const outgoingDeck = this.activeDeck;
    const incomingDeck = this.standbyDeck;
    const outgoingTrackId = this.state.currentTrackId;
    const alreadyPreloaded = incomingDeck.loadedTrackId === nextTrackId && Boolean(incomingDeck.activeSourceUrl);

    try {
      let url = incomingDeck.activeSourceUrl;
      if (!alreadyPreloaded) {
        const track = this.tracks.get(nextTrackId) ?? await getTrackRecord(nextTrackId);
        if (!track || generation !== this.crossfadeGeneration) {
          if (this.crossfadePreparingId === nextTrackId) this.crossfadePreparingId = undefined;
          return;
        }
        this.tracks.set(nextTrackId, track);

        url = await this.resolveTrackSource(track, false);
        if (generation !== this.crossfadeGeneration || this.state.status !== 'playing') {
          URL.revokeObjectURL(url);
          if (this.crossfadePreparingId === nextTrackId) this.crossfadePreparingId = undefined;
          return;
        }
      }

      // Close out the outgoing track's listening session cleanly before switching active deck.
      this.sampleListeningProgress(true);
      void Promise.all([
        this.persistTrackResumePosition(outgoingTrackId, 0),
        this.persistHistory(true, true),
      ]).catch(() => undefined);

      const loadGen = ++this.loadGeneration;
      this.playbackRequestId += 1;
      const reqId = this.playbackRequestId;

      if (!alreadyPreloaded) {
        this.releaseDeckObjectUrl(incomingDeck);
        this.resetDeckMetadata(incomingDeck);
        incomingDeck.objectUrl = url;
        incomingDeck.activeSourceUrl = url;
        incomingDeck.loadedTrackId = nextTrackId;
        incomingDeck.element.src = url!;
        incomingDeck.element.playbackRate = this.state.playbackRate;
        incomingDeck.element.muted = this.state.muted;
        incomingDeck.element.load();
      }
      incomingDeck.loadedGeneration = loadGen;

      // Switch logical active deck to incoming
      this.activeDeckIndex = incomingDeck.index;
      this.pendingResumeMs = 0;
      this.setDeckBlend(incomingDeck.index, 0.01);
      this.setDeckBlend(outgoingDeck.index, 1);

      this.update({
        currentTrackId: nextTrackId,
        status: 'playing',
        isBuffering: !incomingDeck.mediaMetadataReady,
        error: null,
        positionMs: 0,
        durationMs: 0,
      });
      this.persist();

      await incomingDeck.element.play();
      if (generation !== this.crossfadeGeneration || reqId !== this.playbackRequestId) return;
      this.crossfadePreparingId = undefined;

      const fadeDurationMs = Math.max(400, Math.min(this.options.crossfadeDurationSeconds, remainingSeconds) * 1000);
      const startedAt = monotonicNow();
      const run: CrossfadeRun = {
        outgoingIndex: outgoingDeck.index,
        incomingIndex: incomingDeck.index,
        startedAt,
        durationMs: fadeDurationMs,
        ticker: setInterval(() => {
          const progress = Math.min(1, (monotonicNow() - startedAt) / fadeDurationMs);
          // Equal-power fade curve prevents a dip in perceived loudness mid-transition.
          const outGain = Math.cos(progress * (Math.PI / 2));
          const inGain = Math.sin(progress * (Math.PI / 2));
          this.setDeckBlend(run.outgoingIndex, outGain);
          this.setDeckBlend(run.incomingIndex, inGain);

          if (progress >= 1) {
            clearInterval(run.ticker);
            if (this.crossfadeRun === run) this.crossfadeRun = undefined;
            const outDeck = this.decks[run.outgoingIndex];
            outDeck.element.pause();
            outDeck.element.removeAttribute('src');
            outDeck.element.load();
            this.releaseDeckObjectUrl(outDeck);
            this.resetDeckMetadata(outDeck);
            this.setDeckBlend(run.outgoingIndex, 0);
            this.setDeckBlend(run.incomingIndex, 1);
          }
        }, 40),
      };
      this.crossfadeRun = run;
    } catch {
      if (this.crossfadePreparingId === nextTrackId) this.crossfadePreparingId = undefined;
    }
  }

  private async startPlayback(generation: number, fadeIn: boolean): Promise<void> {
    const requestId = ++this.playbackRequestId;
    const deck = this.activeDeck;
    const pipeline = this.ensureWebAudio();
    if (pipeline) {
      if (fadeIn && !this.state.muted && !this.crossfadeRun) {
        pipeline.setMasterVolume(this.state.volume, RESUME_FADE_SECONDS, 0.01);
      } else {
        pipeline.setMasterVolume(this.state.muted ? 0 : this.state.volume, 0);
      }
    }

    try {
      const playPromise = deck.element.play();
      await playPromise;
      if (requestId !== this.playbackRequestId || !this.isCurrentTrackLoad(generation)) return;
      if (!this.isActiveMediaSource(generation)) {
        this.update({
          status: 'error',
          isBuffering: false,
          error: 'The selected audio source could not be started. Tap Play to try again.',
        });
        return;
      }
      if (deck.element.paused) {
        this.update({ status: 'paused', isBuffering: false, error: null });
        return;
      }
      this.update({ status: 'playing', isBuffering: false, error: null });
    } catch (error) {
      if (requestId !== this.playbackRequestId || !this.isCurrentTrackLoad(generation)) return;
      if (error instanceof DOMException && error.name === 'AbortError') {
        this.update({
          status: deck.element.paused ? 'paused' : 'loading',
          isBuffering: deck.element.paused ? false : this.state.isBuffering,
          error: null,
        });
        return;
      }
      const blocked = error instanceof DOMException && error.name === 'NotAllowedError';
      this.update({
        status: blocked ? 'paused' : 'error',
        isBuffering: false,
        error: audioErrorMessage(error),
      });
    }
  }

  private isCurrentTrackLoad(generation: number, deck = this.activeDeck): boolean {
    return deck === this.activeDeck &&
      generation === this.loadGeneration &&
      deck.loadedGeneration === generation &&
      Boolean(deck.loadedTrackId) &&
      deck.loadedTrackId === this.state.currentTrackId;
  }

  private isActiveMediaSource(generation = this.loadGeneration, deck = this.activeDeck): boolean {
    if (!this.isCurrentTrackLoad(generation, deck) || !deck.activeSourceUrl) return false;

    const elementSource = deck.element.src;
    const currentSource = deck.element.currentSrc;
    return elementSource === deck.activeSourceUrl &&
      (!currentSource || currentSource === deck.activeSourceUrl);
  }

  private isActiveMediaReady(generation = this.loadGeneration, deck = this.activeDeck): boolean {
    return this.isActiveMediaSource(generation, deck) &&
      deck.mediaMetadataReady &&
      deck.element.readyState >= 1;
  }

  private getActiveAudioDurationSeconds(): number {
    if (!this.isActiveMediaSource() || this.audio.readyState < 1) return 0;
    const duration = this.audio.duration;
    return Number.isFinite(duration) && duration > 0 ? duration : 0;
  }

  private async resolveTrackSource(track: LibraryTrack, userInitiated: boolean): Promise<string> {
    const source: StoredAudioSource | undefined = await getStoredAudioSource(track.id);
    if (!source) throw new Error('Audio source not found in this browser library.');
    if (source.kind === 'native') {
      if (!source.nativeUrl) throw new Error('Native audio path is unavailable.');
      return source.nativeUrl;
    }
    if (source.kind === 'blob') {
      if (!source.blob) throw new Error('The locally imported audio file is unavailable.');
      return URL.createObjectURL(source.blob);
    }
    if (!source.handle) throw new Error('The original file handle is unavailable. Re-select the file or folder.');
    const handle = source.handle as unknown as AudioPermissionHandle;
    if (handle.queryPermission) {
      let permission = await handle.queryPermission({ mode: 'read' });
      if (permission !== 'granted' && userInitiated && handle.requestPermission) {
        permission = await handle.requestPermission({ mode: 'read' });
      }
      if (permission !== 'granted') {
        throw new Error('Permission to read the original file was denied or expired. Tap Play to request access again.');
      }
    }
    const file = await handle.getFile();
    if (!file || file.size === 0) throw new Error('The original audio file is unavailable or empty.');
    return URL.createObjectURL(file);
  }

  private async advance(userInitiated: boolean): Promise<void> {
    if (!this.state.currentTrackId) return;
    const currentIndex = this.state.queueTrackIds.indexOf(this.state.currentTrackId);
    const nextIndex = currentIndex + 1;
    if (nextIndex < this.state.queueTrackIds.length) {
      const nextTrackId = this.state.queueTrackIds[nextIndex];
      if (nextTrackId) await this.activateTrack(nextTrackId, userInitiated, true);
      return;
    }
    if (this.state.repeatMode === 'all' && this.state.queueTrackIds.length > 0) {
      const firstTrackId = this.state.queueTrackIds[0];
      if (firstTrackId) await this.activateTrack(firstTrackId, userInitiated, true);
      return;
    }
    this.playbackRequestId += 1;
    this.audio.pause();
    this.update({
      status: 'paused',
      positionMs: this.state.durationMs,
      isBuffering: false,
    });
    this.persist();
  }

  private async stopForSleepTimer(): Promise<void> {
    this.playbackRequestId += 1;
    this.cancelCrossfade();
    this.audio.pause();
    this.update({ status: 'paused', isBuffering: false });
    this.cancelSleepTimer();
    this.persist();
  }

  private async fadeAndStop(seconds: number): Promise<void> {
    const startVolume = this.state.muted ? 0 : this.state.volume;
    const startedAt = Date.now();
    const duration = Math.max(1, seconds * 1000);
    if (this.sleepTimeout) clearTimeout(this.sleepTimeout);
    this.sleepTimeout = undefined;
    this.fadeTicker = setInterval(() => {
      const progress = Math.min(1, (Date.now() - startedAt) / duration);
      this.setMasterAudioLevel(startVolume * (1 - progress));
      if (progress >= 1) {
        if (this.fadeTicker) clearInterval(this.fadeTicker);
        this.fadeTicker = undefined;
        this.playbackRequestId += 1;
        this.audio.pause();
        this.setMasterAudioLevel(this.state.muted ? 0 : this.state.volume);
        void this.stopForSleepTimer();
      }
    }, 50);
  }

  private onTimeUpdate(deck: AudioDeck): void {
    if (deck !== this.activeDeck || !this.isActiveMediaReady(this.loadGeneration, deck)) return;
    const currentTime = deck.element.currentTime;
    const durationSec = this.getActiveAudioDurationSeconds();
    const durationMs = durationSec * 1000;

    if (!durationMs || !Number.isFinite(currentTime) || currentTime < 0) {
      this.update({ positionMs: 0, durationMs: 0, isBuffering: false });
      return;
    }

    const positionMs = Math.min(durationMs, currentTime * 1000);
    this.update({ positionMs, durationMs, isBuffering: false });
    this.sampleListeningProgress();
    if (this.options.resumePositionEnabled && Date.now() - this.lastResumeWrite > 10_000) {
      this.lastResumeWrite = Date.now();
      void this.persistResumePosition();
    }

    const remainingSeconds = durationSec - currentTime;
    const nextTrackId = !this.sleepStopAfterTrack && this.state.repeatMode !== 'one' && this.state.status === 'playing' && !deck.element.paused
      ? this.getNextQueueTrackId()
      : null;

    if (nextTrackId && nextTrackId !== this.state.currentTrackId) {
      const preloadLeadSeconds = this.options.crossfadeEnabled
        ? this.options.crossfadeDurationSeconds + 6
        : 6;
      if ((this.options.gaplessEnabled || this.options.crossfadeEnabled) && remainingSeconds <= preloadLeadSeconds) {
        void this.preloadNextTrack(nextTrackId);
      }

      if (
        this.options.crossfadeEnabled &&
        this.options.crossfadeDurationSeconds > 0 &&
        !this.crossfadeRun &&
        !this.crossfadePreparingId
      ) {
        const fadeSeconds = this.options.crossfadeDurationSeconds;
        if (durationSec > fadeSeconds + 3 && remainingSeconds <= fadeSeconds && remainingSeconds > 0.25) {
          void this.beginCrossfade(nextTrackId, remainingSeconds);
        }
      } else if (
        this.options.gaplessEnabled &&
        !this.options.crossfadeEnabled &&
        remainingSeconds <= 0.08 &&
        this.standbyDeck.loadedTrackId === nextTrackId &&
        this.standbyDeck.mediaMetadataReady
      ) {
        this.sampleListeningProgress(true);
        void Promise.all([
          this.persistTrackResumePosition(this.state.currentTrackId, 0),
          this.persistHistory(true, true),
        ]).catch(() => undefined);
        void this.activateGaplessStandby(nextTrackId);
      }
    }
  }

  private persistResumePosition(): Promise<void> {
    const id = this.state.currentTrackId;
    if (
      !id ||
      !this.options.resumePositionEnabled ||
      this.activeDeck.loadedTrackId !== id ||
      !this.audio.src
    ) return Promise.resolve();
    return this.persistTrackResumePosition(id, this.audio.currentTime * 1000);
  }

  private persistTrackResumePosition(trackId: string | null, positionMs: number): Promise<void> {
    if (
      !trackId ||
      !this.options.resumePositionEnabled ||
      !Number.isFinite(positionMs) ||
      positionMs < 0
    ) return Promise.resolve();
    this.resumePositions.set(trackId, positionMs);
    return saveTrackResumePosition(trackId, positionMs).catch(() => undefined);
  }

  private onLoadedMetadata(deck: AudioDeck): void {
    if (deck === this.standbyDeck && deck.loadedTrackId && deck.element.readyState >= 1) {
      deck.mediaMetadataReady = true;
      return;
    }
    if (deck !== this.activeDeck || !this.isActiveMediaSource(this.loadGeneration, deck) || deck.element.readyState < 1) return;
    deck.mediaMetadataReady = true;

    const durationMs = this.getActiveAudioDurationSeconds() * 1000;
    const currentTime = deck.element.currentTime;
    const positionMs = durationMs > 0 && Number.isFinite(currentTime) && currentTime >= 0
      ? Math.min(durationMs, currentTime * 1000)
      : 0;

    this.update({
      positionMs,
      durationMs,
      isBuffering: deck.element.readyState < 3,
    });

    if (durationMs > 0 && this.pendingResumeMs > 0) this.applyPendingResume();
    this.updateMediaSessionPosition();
  }

  private applyPendingResume(): void {
    if (!this.isActiveMediaReady()) return;
    const duration = this.getActiveAudioDurationSeconds();
    if (!duration) return;

    const position = this.pendingResumeMs;
    this.pendingResumeMs = 0;
    try {
      const safePosition = Math.min(position, Math.max(0, duration * 1000 - 3000));
      this.audio.currentTime = safePosition / 1000;
      this.update({ positionMs: safePosition });
      this.historySample = undefined;
    } catch {
      this.update({ error: 'The saved playback position could not be restored.' });
    }
  }

  private beginListeningSession(): void {
    const trackId = this.state.currentTrackId;
    const track = trackId ? this.tracks.get(trackId) : undefined;
    if (!trackId || !track || this.listeningSession?.trackId === trackId) return;

    const totalDurationMs = getVerifiedDurationMs(this.audio.duration);
    this.listeningSession = totalDurationMs
      ? {
          id: createListeningSessionId(),
          trackId,
          startedAt: new Date().toISOString(),
          totalDurationMs,
          listenedMs: 0,
          title: track.title,
          artist: track.artist || undefined,
          album: track.album || undefined,
          artistIds: [...(track.artistIds ?? [])],
          artworkId: track.artworkId,
          genre: track.genre,
          year: track.year,
          persisted: false,
        }
      : undefined;
  }

  private onPlaying(deck: AudioDeck): void {
    if (deck !== this.activeDeck || deck.element.paused || !this.isActiveMediaReady(this.loadGeneration, deck)) return;
    this.update({ status: 'playing', isBuffering: false, error: null });
    if (this.state.currentTrackId && this.listeningSession?.trackId !== this.state.currentTrackId) {
      this.beginListeningSession();
    }
    const positionMs = deck.element.currentTime * 1000;
    this.historySample = Number.isFinite(positionMs) && positionMs >= 0
      ? { positionMs, atMs: monotonicNow() }
      : undefined;
  }

  private onPause(deck: AudioDeck): void {
    if (deck !== this.activeDeck || !deck.element.paused || deck.element.ended) return;
    if (this.state.status === 'loading') return;
    this.historySample = undefined;
    void this.persistResumePosition();
    void this.persistHistory(false);
    this.update({ status: this.state.currentTrackId ? 'paused' : 'idle', isBuffering: false });
  }

  private onWaiting(deck: AudioDeck): void {
    if (deck !== this.activeDeck) return;
    this.historySample = undefined;
    if (this.isActiveMediaSource(this.loadGeneration, deck)) this.update({ isBuffering: true });
  }

  private onCanPlay(deck: AudioDeck): void {
    if (deck !== this.activeDeck || !this.isActiveMediaReady(this.loadGeneration, deck)) return;
    this.update({
      status: this.state.status === 'loading'
        ? (deck.element.paused ? 'paused' : 'playing')
        : this.state.status,
      isBuffering: false,
    });
    if (!deck.element.paused && this.state.status === 'playing') {
      this.historySample = { positionMs: deck.element.currentTime * 1000, atMs: monotonicNow() };
    }
  }

  private onSeeking(deck: AudioDeck): void {
    if (deck !== this.activeDeck) return;
    this.historySample = undefined;
  }

  private onSeeked(deck: AudioDeck): void {
    if (deck !== this.activeDeck) return;
    if (
      this.state.status === 'playing' &&
      !deck.element.paused &&
      !deck.element.seeking &&
      Number.isFinite(deck.element.currentTime)
    ) {
      if (this.state.currentTrackId && this.listeningSession?.trackId !== this.state.currentTrackId) {
        this.beginListeningSession();
      }
      this.historySample = { positionMs: deck.element.currentTime * 1000, atMs: monotonicNow() };
    }
  }

  private onEnded(deck: AudioDeck): void {
    if (deck !== this.activeDeck || !deck.element.ended || !this.isActiveMediaReady(this.loadGeneration, deck)) return;
    this.sampleListeningProgress(true);
    const endedTrackId = this.state.currentTrackId;
    const generation = this.loadGeneration;
    if (this.sleepStopAfterTrack) {
      this.sleepStopAfterTrack = false;
      void this.persistHistory(true, true).then(() => {
        if (this.state.currentTrackId === endedTrackId && this.loadGeneration === generation) {
          return this.stopForSleepTimer();
        }
      });
      return;
    }
    if (this.state.repeatMode === 'one' && endedTrackId) {
      void this.persistHistory(true, true);
      deck.element.currentTime = 0;
      void this.startPlayback(generation, false);
      return;
    }
    const nextTrackId = this.getNextQueueTrackId();
    if (this.options.gaplessEnabled && nextTrackId && this.standbyDeck.loadedTrackId === nextTrackId) {
      void this.persistHistory(true, true);
      void this.activateGaplessStandby(nextTrackId);
      return;
    }
    void this.persistHistory(true, true).then(() => {
      if (this.state.currentTrackId === endedTrackId && this.loadGeneration === generation) {
        return this.advance(false);
      }
    });
  }

  private onError(deck: AudioDeck): void {
    if (deck !== this.activeDeck || !this.isActiveMediaSource(this.loadGeneration, deck)) return;
    this.historySample = undefined;
    void this.persistResumePosition();
    void this.persistHistory(false, true);
    const mediaError = deck.element.error;
    if (mediaError?.code === 1) return;
    const message = mediaError?.code === 4
      ? 'This browser cannot decode this audio format or codec.'
      : mediaError?.code === 3
        ? 'The audio file could not be decoded. The file may be damaged or use an unsupported codec.'
        : 'Audio playback failed. Check that the original file is still available.';
    this.update({ status: 'error', isBuffering: false, error: message });
  }

  private installMediaSessionHandlers(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => { void this.play(); }],
      ['pause', () => { void this.pause(); }],
      ['nexttrack', () => { void this.skipToNext(); }],
      ['previoustrack', () => { void this.skipToPrevious(); }],
      ['seekbackward', (details) => { void this.seek(this.state.positionMs - (details.seekOffset ?? 10) * 1000); }],
      ['seekforward', (details) => { void this.seek(this.state.positionMs + (details.seekOffset ?? 10) * 1000); }],
      ['seekto', (details) => { if (details.seekTime !== undefined) void this.seek(details.seekTime * 1000); }],
    ];
    handlers.forEach(([action, handler]) => {
      try { session.setActionHandler(action, handler); } catch { /* Individual actions are optional across browsers. */ }
    });
  }

  private updateMediaSession(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const track = this.getCurrentTrack();
    if (!track) {
      try {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = 'none';
        this.mediaSessionTrackId = undefined;
        if (this.mediaArtworkUrl) URL.revokeObjectURL(this.mediaArtworkUrl);
        this.mediaArtworkUrl = undefined;
      } catch { /* The API can be partially implemented. */ }
      return;
    }
    try {
      if (this.mediaSessionTrackId !== track.id) {
        this.mediaSessionTrackId = track.id;
        if (this.mediaArtworkUrl) URL.revokeObjectURL(this.mediaArtworkUrl);
        this.mediaArtworkUrl = undefined;
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist || 'Unknown Artist',
          album: track.album || 'Unknown Album',
        });
        this.updateMediaSessionArtwork(track);
      }
      navigator.mediaSession.playbackState = this.state.status === 'playing' ? 'playing' : 'paused';
      this.updateMediaSessionPosition();
    } catch { /* Media metadata is a progressive enhancement. */ }
  }

  private async updateMediaSessionArtwork(track: LibraryTrack): Promise<void> {
    if (!track.artworkId || typeof navigator === 'undefined' || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const requestedId = track.id;
    const record = await getArtwork(track.artworkId).catch(() => undefined);
    if (!record || this.state.currentTrackId !== requestedId) return;
    const url = URL.createObjectURL(record.blob);
    if (this.mediaArtworkUrl) URL.revokeObjectURL(this.mediaArtworkUrl);
    this.mediaArtworkUrl = url;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist || 'Unknown Artist',
        album: track.album || 'Unknown Album',
        artwork: [{ src: url, sizes: '512x512', type: record.mimeType }],
      });
    } catch { /* Artwork is optional when a browser cannot decode the cached image. */ }
  }

  private updateMediaSessionPosition(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (typeof navigator.mediaSession.setPositionState !== 'function') return;
    try {
      if (this.state.durationMs > 0) {
        navigator.mediaSession.setPositionState({
          duration: this.state.durationMs / 1000,
          playbackRate: this.state.playbackRate,
          position: this.state.positionMs / 1000,
        });
      }
    } catch { /* Position state is not supported by every Media Session implementation. */ }
  }
}

let sharedService: WebPlaybackService | undefined;

export function getWebPlaybackService(): WebPlaybackService {
  if (!sharedService) sharedService = new WebPlaybackService();
  return sharedService;
}

export async function resetWebPlaybackServiceForTests(): Promise<void> {
  const current = sharedService;
  sharedService = undefined;
  if (current) await current.destroy();
}

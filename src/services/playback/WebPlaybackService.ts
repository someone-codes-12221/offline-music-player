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
  private readonly audio: HTMLAudioElement;
  private readonly listeners = new Set<(state: PlaybackState) => void>();
  private readonly tracks = new Map<string, LibraryTrack>();
  private state: PlaybackState = { ...INITIAL_STATE };
  private options: PlaybackOptions = { ...DEFAULT_PLAYBACK_OPTIONS };
  private initializePromise?: Promise<void>;
  private objectUrl?: string;
  private mediaArtworkUrl?: string;
  private mediaSessionTrackId?: string;
  private loadedTrackId?: string;
  private activeSourceUrl?: string;
  private loadedTrackGeneration = 0;
  private mediaMetadataReady = false;
  private sourceOrder: string[] = [];
  private loadGeneration = 0;
  private playbackRequestId = 0;
  private readonly resumePositions = new Map<string, number>();
  private listeningSession?: ActiveListeningSession;
  private historySample?: ListeningProgressSample;
  private lastHistoryWrite = 0;
  private lastResumeWrite = 0;
  private pendingResumeMs = 0;
  private sleepTimeout?: ReturnType<typeof setTimeout>;
  private sleepTicker?: ReturnType<typeof setInterval>;
  private fadeTicker?: ReturnType<typeof setInterval>;
  private sleepStopAfterTrack = false;
  private sleepFadeSeconds = 0;

  constructor(audio: HTMLAudioElement = new Audio()) {
    this.audio = audio;
    this.audio.preload = 'auto';
    this.audio.setAttribute('playsinline', 'true');
    this.audio.addEventListener('timeupdate', this.onTimeUpdate);
    this.audio.addEventListener('loadedmetadata', this.onLoadedMetadata);
    this.audio.addEventListener('durationchange', this.onLoadedMetadata);
    this.audio.addEventListener('playing', this.onPlaying);
    this.audio.addEventListener('pause', this.onPause);
    this.audio.addEventListener('waiting', this.onWaiting);
    this.audio.addEventListener('canplay', this.onCanPlay);
    this.audio.addEventListener('ended', this.onEnded);
    this.audio.addEventListener('error', this.onError);
    this.audio.addEventListener('seeking', this.onSeeking);
    this.audio.addEventListener('seeked', this.onSeeked);
    this.audio.volume = this.state.volume;
    this.installMediaSessionHandlers();
  }

  getState = (): PlaybackState => ({ ...this.state, queueTrackIds: [...this.state.queueTrackIds] });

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
    return { ...this.options };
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
    this.audio.volume = saved?.volume ?? 0.8;
    this.audio.muted = saved?.muted ?? false;
    this.audio.playbackRate = saved?.playbackRate ?? 1;
    this.state = {
      ...INITIAL_STATE,
      currentTrackId,
      queueTrackIds: restoredQueueTrackIds,
      shuffleMode: saved?.shuffleMode ?? 'off',
      repeatMode: saved?.repeatMode ?? 'off',
      playbackRate: saved?.playbackRate ?? 1,
      volume: saved?.volume ?? 0.8,
      muted: saved?.muted ?? false,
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

  async play(): Promise<void> {
    const id = this.state.currentTrackId ?? this.state.queueTrackIds[0];
    if (!id) return;
    if (!this.loadedTrackId || this.loadedTrackId !== id || !this.audio.src) {
      await this.activateTrack(id, true, true);
      return;
    }
    await this.startPlayback(this.loadGeneration);
  }

  async pause(): Promise<void> {
    this.playbackRequestId += 1;
    this.audio.pause();
    this.update({ status: 'paused', isBuffering: false });
    this.persist();
    await Promise.all([this.persistResumePosition(), this.persistHistory(false)]);
  }

  async seek(positionMs: number): Promise<void> {
    if (!this.state.currentTrackId || !Number.isFinite(positionMs) || !this.isActiveMediaReady()) return;
    const maximum = this.getActiveAudioDurationSeconds();
    if (!maximum) return;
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
    this.audio.playbackRate = safeRate;
    this.update({ playbackRate: safeRate });
    this.persist();
  }

  setVolume(volume: number): void {
    const safeVolume = Math.max(0, Math.min(1, volume));
    this.audio.volume = safeVolume;
    this.audio.muted = false;
    this.update({ volume: safeVolume, muted: false });
    this.persist();
  }

  setMuted(muted: boolean): void {
    this.audio.muted = muted;
    this.update({ muted });
    this.persist();
  }

  async updateOptions(patch: Partial<PlaybackOptions>): Promise<void> {
    this.options = {
      ...this.options,
      ...patch,
      id: 'playback-options',
      crossfadeEnabled: false,
    };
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
    if (wasFading) this.audio.volume = this.state.volume;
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
    this.playbackRequestId += 1;
    this.audio.pause();
    this.audio.removeEventListener('timeupdate', this.onTimeUpdate);
    this.audio.removeEventListener('loadedmetadata', this.onLoadedMetadata);
    this.audio.removeEventListener('durationchange', this.onLoadedMetadata);
    this.audio.removeEventListener('playing', this.onPlaying);
    this.audio.removeEventListener('pause', this.onPause);
    this.audio.removeEventListener('waiting', this.onWaiting);
    this.audio.removeEventListener('canplay', this.onCanPlay);
    this.audio.removeEventListener('ended', this.onEnded);
    this.audio.removeEventListener('error', this.onError);
    this.audio.removeEventListener('seeking', this.onSeeking);
    this.audio.removeEventListener('seeked', this.onSeeked);
    this.audio.removeAttribute('src');
    this.audio.load();
    this.releaseObjectUrl();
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

  private async activateTrack(trackId: string, userInitiated: boolean, autoplay: boolean): Promise<void> {
    const previousTrackId = this.loadedTrackId === this.state.currentTrackId
      ? this.state.currentTrackId
      : null;
    const previousPositionMs = previousTrackId
      ? Math.max(0, this.audio.currentTime * 1000)
      : 0;
    const generation = ++this.loadGeneration;
    this.playbackRequestId += 1;

    // Publish the new track identity and clear the old timeline synchronously,
    // before any persistence or source-resolution work.
    this.mediaMetadataReady = false;
    this.activeSourceUrl = undefined;
    this.loadedTrackId = undefined;
    this.loadedTrackGeneration = 0;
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

    // These writes belong to the outgoing track. They must not delay starting
    // the incoming one, especially on mobile browsers with short-lived gestures.
    void Promise.all([
      this.persistTrackResumePosition(previousTrackId, previousPositionMs),
      this.persistHistory(false, true),
    ]).catch(() => undefined);

    // Detach the previous resource before resolving the next one.
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.releaseObjectUrl();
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

      this.objectUrl = url;
      this.activeSourceUrl = url;
      this.loadedTrackId = trackId;
      this.loadedTrackGeneration = generation;
      this.audio.src = url;
      this.audio.playbackRate = this.state.playbackRate;
      this.audio.volume = this.state.volume;
      this.audio.muted = this.state.muted;
      this.audio.load();

      if (this.pendingResumeMs > 0 && this.isActiveMediaReady(generation)) {
        this.applyPendingResume();
      }

      // Persist the selected queue cursor immediately, then request playback
      // in the same turn as source assignment. The browser's play() promise
      // remains pending until it can actually start or rejects with a reason.
      this.persist();
      if (autoplay) {
        await this.startPlayback(generation);
      } else {
        this.update({ status: 'paused', isBuffering: !this.mediaMetadataReady });
      }
    } catch (error) {
      if (generation !== this.loadGeneration) return;
      this.releaseObjectUrl();
      this.activeSourceUrl = undefined;
      this.loadedTrackId = undefined;
      this.loadedTrackGeneration = 0;
      this.mediaMetadataReady = false;
      this.update({
        status: 'error',
        isBuffering: false,
        error: audioErrorMessage(error),
        positionMs: 0,
        durationMs: 0,
      });
    }
  }

  private async startPlayback(generation: number): Promise<void> {
    const requestId = ++this.playbackRequestId;
    try {
      // Call play() immediately after source assignment. The browser keeps
      // this request pending until media can start or rejects it with a reason.
      const playPromise = this.audio.play();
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
      if (this.audio.paused) {
        this.update({ status: 'paused', isBuffering: false, error: null });
        return;
      }
      this.update({ status: 'playing', isBuffering: false, error: null });
    } catch (error) {
      if (requestId !== this.playbackRequestId || !this.isCurrentTrackLoad(generation)) return;
      if (error instanceof DOMException && error.name === 'AbortError') {
        this.update({
          status: this.audio.paused ? 'paused' : 'loading',
          isBuffering: this.audio.paused ? false : this.state.isBuffering,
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

  private isCurrentTrackLoad(generation: number): boolean {
    return generation === this.loadGeneration &&
      this.loadedTrackGeneration === generation &&
      Boolean(this.loadedTrackId) &&
      this.loadedTrackId === this.state.currentTrackId;
  }

  private isActiveMediaSource(generation = this.loadGeneration): boolean {
    if (!this.isCurrentTrackLoad(generation) || !this.activeSourceUrl) return false;

    const elementSource = this.audio.src;
    const currentSource = this.audio.currentSrc;
    return elementSource === this.activeSourceUrl &&
      (!currentSource || currentSource === this.activeSourceUrl);
  }

  private isActiveMediaReady(generation = this.loadGeneration): boolean {
    return this.isActiveMediaSource(generation) &&
      this.mediaMetadataReady &&
      this.audio.readyState >= 1;
  }

  /**
   * Returns duration from the currently attached audio resource only.
   * Library/tag duration is deliberately never used for the playback timeline.
   */
  private getActiveAudioDurationSeconds(): number {
    if (!this.isActiveMediaSource() || this.audio.readyState < 1) return 0;
    const duration = this.audio.duration;
    return Number.isFinite(duration) && duration > 0 ? duration : 0;
  }

  private async resolveTrackSource(track: LibraryTrack, userInitiated: boolean): Promise<string> {
    const source: StoredAudioSource | undefined = await getStoredAudioSource(track.id);
    if (!source) throw new Error('Audio source not found in this browser library.');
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

  private releaseObjectUrl(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = undefined;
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
    this.audio.pause();
    this.update({ status: 'paused', isBuffering: false });
    this.cancelSleepTimer();
    this.persist();
  }

  private async fadeAndStop(seconds: number): Promise<void> {
    const startVolume = this.audio.volume;
    const startedAt = Date.now();
    const duration = Math.max(1, seconds * 1000);
    if (this.sleepTimeout) clearTimeout(this.sleepTimeout);
    this.sleepTimeout = undefined;
    this.fadeTicker = setInterval(() => {
      const progress = Math.min(1, (Date.now() - startedAt) / duration);
      this.audio.volume = startVolume * (1 - progress);
      if (progress >= 1) {
        if (this.fadeTicker) clearInterval(this.fadeTicker);
        this.fadeTicker = undefined;
        this.playbackRequestId += 1;
        this.audio.pause();
        this.audio.volume = this.state.volume;
        void this.stopForSleepTimer();
      }
    }, 50);
  }

  private onTimeUpdate = (): void => {
    if (!this.isActiveMediaReady()) return;
    const currentTime = this.audio.currentTime;
    const durationMs = this.getActiveAudioDurationSeconds() * 1000;

    // Never calculate playback progress from track tags or a previous timeline.
    // Until the active audio resource reports a valid duration, expose no progress.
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
  };

  private persistResumePosition(): Promise<void> {
    const id = this.state.currentTrackId;
    if (
      !id ||
      !this.options.resumePositionEnabled ||
      this.loadedTrackId !== id ||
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

  private onLoadedMetadata = (): void => {
    if (!this.isActiveMediaSource() || this.audio.readyState < 1) return;
    this.mediaMetadataReady = true;

    const durationMs = this.getActiveAudioDurationSeconds() * 1000;
    const currentTime = this.audio.currentTime;
    const positionMs = durationMs > 0 && Number.isFinite(currentTime) && currentTime >= 0
      ? Math.min(durationMs, currentTime * 1000)
      : 0;

    this.update({
      positionMs,
      durationMs,
      isBuffering: this.audio.readyState < 3,
    });

    // A saved position is only clamped/applied once the active resource has a
    // finite, positive duration. durationchange will retry when it becomes valid.
    if (durationMs > 0 && this.pendingResumeMs > 0) this.applyPendingResume();
    this.updateMediaSessionPosition();
  };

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

  private onPlaying = (): void => {
    if (this.audio.paused || !this.isActiveMediaReady()) return;
    this.update({ status: 'playing', isBuffering: false, error: null });
    if (this.state.currentTrackId && this.listeningSession?.trackId !== this.state.currentTrackId) {
      this.beginListeningSession();
    }
    const positionMs = this.audio.currentTime * 1000;
    this.historySample = Number.isFinite(positionMs) && positionMs >= 0
      ? { positionMs, atMs: monotonicNow() }
      : undefined;
  };

  private onPause = (): void => {
    if (!this.audio.paused || this.audio.ended) return;
    if (this.state.status === 'loading') return;
    this.historySample = undefined;
    void this.persistResumePosition();
    void this.persistHistory(false);
    this.update({ status: this.state.currentTrackId ? 'paused' : 'idle', isBuffering: false });
  };

  private onWaiting = (): void => {
    this.historySample = undefined;
    if (this.isActiveMediaSource()) this.update({ isBuffering: true });
  };
  private onCanPlay = (): void => {
    if (!this.isActiveMediaReady()) return;
    this.update({
      status: this.state.status === 'loading'
        ? (this.audio.paused ? 'paused' : 'playing')
        : this.state.status,
      isBuffering: false,
    });
    if (!this.audio.paused && this.state.status === 'playing') {
      this.historySample = { positionMs: this.audio.currentTime * 1000, atMs: monotonicNow() };
    }
  };

  private onSeeking = (): void => {
    this.historySample = undefined;
  };

  private onSeeked = (): void => {
    if (
      this.state.status === 'playing' &&
      !this.audio.paused &&
      !this.audio.seeking &&
      Number.isFinite(this.audio.currentTime)
    ) {
      if (this.state.currentTrackId && this.listeningSession?.trackId !== this.state.currentTrackId) {
        this.beginListeningSession();
      }
      this.historySample = { positionMs: this.audio.currentTime * 1000, atMs: monotonicNow() };
    }
  };

  private onEnded = (): void => {
    if (!this.audio.ended || !this.isActiveMediaReady()) return;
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
      this.audio.currentTime = 0;
      void this.startPlayback(generation);
      return;
    }
    void this.persistHistory(true, true).then(() => {
      if (this.state.currentTrackId === endedTrackId && this.loadGeneration === generation) {
        return this.advance(false);
      }
    });
  };

  private onError = (): void => {
    if (!this.isActiveMediaSource()) return;
    this.historySample = undefined;
    void this.persistResumePosition();
    void this.persistHistory(false, true);
    const mediaError = this.audio.error;
    if (mediaError?.code === 1) return;
    const message = mediaError?.code === 4
      ? 'This browser cannot decode this audio format or codec.'
      : mediaError?.code === 3
        ? 'The audio file could not be decoded. The file may be damaged or use an unsupported codec.'
        : 'Audio playback failed. Check that the original file is still available.';
    this.update({ status: 'error', isBuffering: false, error: message });
  };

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
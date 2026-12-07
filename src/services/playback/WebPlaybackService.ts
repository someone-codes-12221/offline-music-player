import type { PlaybackService } from './PlaybackService';
import type { PlaybackState, Track, RepeatMode } from '../../types/music';
import type { LibraryTrack, PlaybackHistoryEntry, PlaybackSessionRecord, PlaybackShuffleMode } from '../../types/library';
import {
  getPlaybackSession,
  getTrackRecord,
  savePlaybackHistoryEntry,
  savePlaybackSession,
  updateTrackPlaybackStats,
} from '../library/database';
import { resolveLocalAudioSource } from './localAudioSource';
import type { AudioSourceResolver, PlaybackSnapshot, ResolvedAudioSource } from './playbackTypes';
import { DEFAULT_PLAYBACK_SNAPSHOT } from './playbackTypes';

interface AudioFactory {
  (): HTMLAudioElement;
}

interface ActiveHistorySession {
  id: string;
  trackId: string;
  startedAt: string;
  listenedMs: number;
  lastTick: number | null;
  lastSavedAt: number;
}

export function smartShuffleTracks(
  tracks: readonly LibraryTrack[],
  random: () => number = Math.random,
  now = Date.now(),
): LibraryTrack[] {
  const remaining = [...tracks];
  const result: LibraryTrack[] = [];

  while (remaining.length > 0) {
    const weights = remaining.map((track) => {
      const plays = Math.max(0, track.playCount ?? 0);
      const lastPlayed = track.lastPlayedAt ? Date.parse(track.lastPlayedAt) : Number.NaN;
      const daysSince = Number.isFinite(lastPlayed)
        ? Math.max(0, (now - lastPlayed) / 86_400_000)
        : 30;
      const recencyWeight = 0.2 + Math.min(daysSince, 30) / 30;
      return (1 / (1 + plays)) * recencyWeight;
    });
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let target = Math.max(0, Math.min(0.999999, random())) * total;
    let selected = 0;
    for (let index = 0; index < weights.length; index += 1) {
      target -= weights[index] ?? 0;
      if (target <= 0) {
        selected = index;
        break;
      }
    }
    result.push(remaining.splice(selected, 1)[0] as LibraryTrack);
  }

  return result;
}

function shuffledTracks(tracks: readonly LibraryTrack[], random: () => number = Math.random): LibraryTrack[] {
  const result = [...tracks];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [result[index], result[target]] = [result[target] as LibraryTrack, result[index] as LibraryTrack];
  }
  return result;
}

function makeId(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? 'play-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

function getArtistName(track: LibraryTrack): string {
  return track.artist || 'Unknown artist';
}

function getMediaSession(): MediaSession | undefined {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator
    ? navigator.mediaSession
    : undefined;
}

export class WebPlaybackService implements PlaybackService {
  private readonly audio: HTMLAudioElement;
  private readonly resolveSource: AudioSourceResolver;
  private snapshot: PlaybackSnapshot = { ...DEFAULT_PLAYBACK_SNAPSHOT };
  private listeners = new Set<(snapshot: PlaybackSnapshot) => void>();
  private loadedTrackId: string | null = null;
  private activeSource: ResolvedAudioSource | null = null;
  private positionsByTrack: Record<string, number> = {};
  private originalQueueIds: string[] = [];
  private sourceRequestId = 0;
  private originalQueueIds: string[] = [];
  private historySession: ActiveHistorySession | null = null;
  private pendingResumeMs = 0;
  private lastPersistAt = 0;
  private sleepInterval: number | undefined;
  private mediaArtworkUrl: string | undefined;
  private mediaArtworkGeneration = 0;
  private restored = false;

  constructor(
    audioFactory: AudioFactory = () => new Audio(),
    resolveSource: AudioSourceResolver = resolveLocalAudioSource,
  ) {
    this.audio = audioFactory();
    this.resolveSource = resolveSource;
    this.audio.preload = 'auto';
    this.audio.addEventListener('playing', this.onPlaying);
    this.audio.addEventListener('pause', this.onPause);
    this.audio.addEventListener('timeupdate', this.onTimeUpdate);
    this.audio.addEventListener('loadedmetadata', this.onLoadedMetadata);
    this.audio.addEventListener('durationchange', this.onLoadedMetadata);
    this.audio.addEventListener('waiting', this.onWaiting);
    this.audio.addEventListener('stalled', this.onWaiting);
    this.audio.addEventListener('canplay', this.onCanPlay);
    this.audio.addEventListener('ended', this.onEnded);
    this.audio.addEventListener('error', this.onAudioError);
    this.audio.addEventListener('volumechange', this.onVolumeChange);
    this.audio.addEventListener('ratechange', this.onRateChange);
    this.installMediaSessionActions();
    this.applyAudioPreferences();
  }

  getSnapshot = (): PlaybackSnapshot => this.snapshot;

  subscribeSnapshot = (listener: (snapshot: PlaybackSnapshot) => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState(): PlaybackState {
    return {
      status: this.snapshot.status === 'resolving' || this.snapshot.status === 'buffering'
        ? 'loading'
        : this.snapshot.status,
      currentTrackId: this.snapshot.currentTrack?.id ?? null,
      queueTrackIds: this.snapshot.queue.map((track) => track.id),
      positionMs: this.snapshot.positionMs,
      durationMs: this.snapshot.durationMs,
      shuffleEnabled: this.snapshot.shuffleMode !== 'off',
      repeatMode: this.snapshot.repeatMode,
    };
  }

  subscribe(listener: (state: PlaybackState) => void): () => void {
    return this.subscribeSnapshot(() => listener(this.getState()));
  }

  async restore(): Promise<void> {
    if (this.restored) return;
    this.restored = true;
    try {
      const saved = await getPlaybackSession();
      if (!saved) return;
      const records = await Promise.all(saved.queueTrackIds.map((id) => getTrackRecord(id)));
      const queue = records.filter((track): track is LibraryTrack => Boolean(track));
      const currentIndex = saved.currentTrackId
        ? queue.findIndex((track) => track.id === saved.currentTrackId)
        : -1;
      this.positionsByTrack = saved.positionsByTrack ?? {};
      this.originalQueueIds = saved.originalQueueTrackIds ?? saved.queueTrackIds;
      this.snapshot = {
        ...this.snapshot,
        queue,
        queueIndex: currentIndex >= 0 ? currentIndex : queue.length ? 0 : -1,
        currentTrack: currentIndex >= 0 ? queue[currentIndex] ?? null : queue[0] ?? null,
        status: currentIndex >= 0 || queue.length ? 'paused' : 'idle',
        positionMs: saved.currentTrackId ? this.positionsByTrack[saved.currentTrackId] ?? 0 : 0,
        volume: saved.volume,
        muted: saved.muted,
        playbackRate: saved.playbackRate,
        shuffleMode: saved.shuffleMode,
        repeatMode: saved.repeatMode,
        rememberPosition: saved.rememberPosition,
      };
      this.applyAudioPreferences();
      this.emit();
      this.updateMediaSession();
    } catch {
      // A damaged or unavailable optional playback record must not block the library.
    }
  }

  async load(track: Track): Promise<void> {
    const fullTrack = await getTrackRecord(track.id);
    if (!fullTrack) throw new Error('This track is no longer in the local library.');
    await this.playTracks([fullTrack], fullTrack.id);
  }

  async playTracks(tracks: readonly LibraryTrack[], startTrackId?: string): Promise<void> {
    const uniqueTracks = [...new Map(tracks.map((track) => [track.id, track])).values()];
    if (!uniqueTracks.length) return;
    const startIndex = Math.max(0, uniqueTracks.findIndex((track) => track.id === startTrackId));
    this.positionsByTrack = { ...this.positionsByTrack };
    this.originalQueueIds = uniqueTracks.slice(startIndex).map((track) => track.id);
    this.snapshot = {
      ...this.snapshot,
      queue: uniqueTracks,
      queueIndex: startIndex,
      currentTrack: uniqueTracks[startIndex] ?? uniqueTracks[0] ?? null,
      positionMs: 0,
      durationMs: uniqueTracks[startIndex]?.durationMs ?? 0,
      bufferedMs: 0,
      error: null,
    };
    this.emit();
    await this.startTrackAt(startIndex, true, true);
  }

  async play(): Promise<void> {
    const track = this.snapshot.currentTrack;
    if (!track) {
      const first = this.snapshot.queue[0];
      if (first) await this.startTrackAt(0, true, true);
      return;
    }

    if (this.loadedTrackId !== track.id || !this.audio.src) {
      await this.startTrackAt(this.snapshot.queueIndex, true, true);
      return;
    }

    try {
      await this.audio.play();
      this.setSnapshot({ error: null });
    } catch {
      this.setSnapshot({
        status: 'error',
        error: 'Playback was blocked by the browser. Tap Play again to continue.',
      });
    }
  }

  async pause(): Promise<void> {
    this.audio.pause();
    this.accumulateHistoryTime();
    const positionMs = Number.isFinite(this.audio.currentTime) ? this.audio.currentTime * 1000 : this.snapshot.positionMs;
    if (this.snapshot.rememberPosition && this.snapshot.currentTrack) {
      this.positionsByTrack[this.snapshot.currentTrack.id] = positionMs;
    }
    await this.persistHistory(false);
    this.setSnapshot({ status: 'paused', positionMs });
    await this.persistSession(true);
  }

  async togglePlayPause(): Promise<void> {
    if (this.snapshot.status === 'playing' || this.snapshot.status === 'buffering') {
      await this.pause();
    } else {
      await this.play();
    }
  }

  async seek(positionMs: number): Promise<void> {
    if (!Number.isFinite(positionMs) || !this.snapshot.currentTrack) return;
    const limit = this.snapshot.durationMs || this.audio.duration * 1000 || Number.MAX_SAFE_INTEGER;
    const target = Math.max(0, Math.min(limit, positionMs));
    try {
      this.audio.currentTime = target / 1000;
      if (this.snapshot.rememberPosition && this.snapshot.currentTrack) {
        this.positionsByTrack[this.snapshot.currentTrack.id] = target;
      }
      this.setSnapshot({ positionMs: target });
      await this.persistSession(true);
    } catch {
      this.setSnapshot({ error: 'This audio file does not support seeking.' });
    }
  }

  async seekBy(deltaMs: number): Promise<void> {
    await this.seek(this.snapshot.positionMs + deltaMs);
  }

  async skipToNext(): Promise<void> {
    await this.finalizeHistory(false);
    const nextIndex = this.snapshot.queueIndex + 1;
    if (nextIndex < this.snapshot.queue.length) {
      await this.startTrackAt(nextIndex, true, true);
      return;
    }
    if (this.snapshot.repeatMode === 'all' && this.snapshot.queue.length) {
      this.originalQueueIds = this.snapshot.queue.map((item) => item.id);
      if (this.snapshot.rememberPosition && this.snapshot.queue[0]) {
        this.positionsByTrack[this.snapshot.queue[0].id] = 0;
      }
      await this.startTrackAt(0, true, true);
      return;
    }
    this.audio.pause();
    this.setSnapshot({
      status: 'paused',
      positionMs: this.snapshot.durationMs || this.snapshot.positionMs,
      error: null,
    });
    await this.persistSession(true);
  }

  async skipToPrevious(): Promise<void> {
    if (this.snapshot.positionMs > 3000) {
      await this.seek(0);
      return;
    }
    await this.finalizeHistory(false);
    const previousIndex = this.snapshot.queueIndex - 1;
    if (previousIndex < 0 && this.snapshot.currentTrack && this.snapshot.rememberPosition) {
      this.positionsByTrack[this.snapshot.currentTrack.id] = 0;
    }
    await this.startTrackAt(previousIndex >= 0 ? previousIndex : Math.max(0, this.snapshot.queueIndex), true, true);
  }

  async playQueueTrack(trackId: string): Promise<void> {
    const index = this.snapshot.queue.findIndex((track) => track.id === trackId);
    if (index >= 0) await this.startTrackAt(index, true, true);
  }

  async enqueue(tracks: readonly LibraryTrack[], position: 'next' | 'end' = 'end'): Promise<void> {
    const queue = [...this.snapshot.queue];
    const existing = new Set(queue.map((track) => track.id));
    const additions = tracks.filter((track) => !existing.has(track.id));
    if (!additions.length) return;

    if (position === 'next') {
      const insertAt = Math.max(0, this.snapshot.queueIndex + 1);
      queue.splice(insertAt, 0, ...additions);
      const currentId = this.snapshot.currentTrack?.id;
      const baseCurrentIndex = currentId ? this.originalQueueIds.indexOf(currentId) : -1;
      this.originalQueueIds.splice(baseCurrentIndex >= 0 ? baseCurrentIndex + 1 : 0, 0, ...additions.map((track) => track.id));
    } else {
      queue.push(...additions);
      this.originalQueueIds.push(...additions.map((track) => track.id));
    }
    this.setSnapshot({ queue });
    await this.persistSession(true);
  }

  async removeFromQueue(trackId: string): Promise<void> {
    const index = this.snapshot.queue.findIndex((track) => track.id === trackId);
    if (index < 0 || index === this.snapshot.queueIndex) return;
    const queue = this.snapshot.queue.filter((track) => track.id !== trackId);
    this.originalQueueIds = this.originalQueueIds.filter((id) => id !== trackId);
    const queueIndex = index < this.snapshot.queueIndex ? this.snapshot.queueIndex - 1 : this.snapshot.queueIndex;
    this.setSnapshot({ queue, queueIndex });
    await this.persistSession(true);
  }

  async moveQueueTrack(trackId: string, targetIndex: number): Promise<void> {
    const sourceIndex = this.snapshot.queue.findIndex((track) => track.id === trackId);
    if (sourceIndex <= this.snapshot.queueIndex || targetIndex <= this.snapshot.queueIndex) return;
    const queue = [...this.snapshot.queue];
    const [track] = queue.splice(sourceIndex, 1);
    if (!track) return;
    queue.splice(Math.min(targetIndex, queue.length), 0, track);
    this.originalQueueIds = queue.slice(Math.max(0, this.snapshot.queueIndex)).map((item) => item.id);
    this.setSnapshot({ queue });
    await this.persistSession(true);
  }

  async clearUpcoming(): Promise<void> {
    const current = this.snapshot.currentTrack;
    this.originalQueueIds = current ? [current.id] : [];
    this.setSnapshot({
      queue: current ? [current] : [],
      queueIndex: current ? 0 : -1,
    });
    await this.persistSession(true);
  }

  async setShuffleMode(mode: PlaybackShuffleMode): Promise<void> {
    const current = this.snapshot.currentTrack;
    const visibleIds = new Set(this.snapshot.queue.map((track) => track.id));
    const upcoming = mode === 'off'
      ? this.originalQueueIds
          .filter((id) => id !== current?.id && visibleIds.has(id))
          .map((id) => this.snapshot.queue.find((track) => track.id === id))
          .filter((track): track is LibraryTrack => Boolean(track))
      : this.snapshot.queue.slice(Math.max(0, this.snapshot.queueIndex + 1));
    const nextTracks = mode === 'off'
      ? upcoming
      : mode === 'smart'
        ? smartShuffleTracks(upcoming)
        : shuffledTracks(upcoming);
    const queue = current ? [current, ...nextTracks] : nextTracks;
    this.setSnapshot({
      queue,
      queueIndex: current ? 0 : -1,
      shuffleMode: mode,
    });
    await this.persistSession(true);
  }

  async setRepeatMode(mode: RepeatMode): Promise<void> {
    this.setSnapshot({ repeatMode: mode });
    await this.persistSession(true);
  }

  setVolume(volume: number): void {
    const safeVolume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.85));
    this.setSnapshot({ volume: safeVolume, muted: safeVolume === 0 });
    this.applyAudioPreferences();
    void this.persistSession(true);
  }

  setMuted(muted: boolean): void {
    this.setSnapshot({ muted });
    this.applyAudioPreferences();
    void this.persistSession(true);
  }

  setPlaybackRate(rate: number): void {
    const safeRate = Math.max(0.5, Math.min(2, Number.isFinite(rate) ? rate : 1));
    this.audio.playbackRate = safeRate;
    this.setSnapshot({ playbackRate: safeRate });
    void this.persistSession(true);
  }

  setRememberPosition(enabled: boolean): void {
    this.setSnapshot({ rememberPosition: enabled });
    if (!enabled) {
      this.positionsByTrack = {};
      this.setSnapshot({ positionMs: 0 });
    }
    void this.persistSession(true);
  }

  setSleepTimer(minutes: number, fadeOut = false): void {
    this.clearSleepInterval();
    if (!Number.isFinite(minutes) || minutes <= 0) {
      this.cancelSleepTimer();
      return;
    }
    const safeMinutes = Math.min(240, Math.max(1, minutes));
    const endsAt = Date.now() + safeMinutes * 60_000;
    this.setSnapshot({ sleepTimer: { endsAt, stopAfterTrack: false, fadeOut } });
    this.sleepInterval = window.setInterval(() => this.updateSleepTimer(), 250);
  }

  setStopAfterTrack(fadeOut = false): void {
    this.clearSleepInterval();
    this.setSnapshot({ sleepTimer: { endsAt: null, stopAfterTrack: true, fadeOut } });
  }

  cancelSleepTimer(): void {
    this.clearSleepInterval();
    this.setSnapshot({ sleepTimer: null });
    this.applyAudioPreferences();
  }

  async stopPlayback(): Promise<void> {
    this.clearSleepInterval();
    this.sourceRequestId += 1;
    this.audio.pause();
    await this.finalizeHistory(false);
    try { this.audio.removeAttribute('src'); this.audio.load(); } catch { /* Browser cleanup is best effort. */ }
    this.releaseSource();
    this.loadedTrackId = null;
    this.setSnapshot({
      status: 'idle',
      currentTrack: null,
      queue: [],
      queueIndex: -1,
      positionMs: 0,
      durationMs: 0,
      bufferedMs: 0,
      error: null,
      sleepTimer: null,
    });
    await this.persistSession(true);
  }

  async refreshCurrentTrack(): Promise<void> {
    const trackId = this.snapshot.currentTrack?.id;
    if (!trackId) return;
    const fresh = await getTrackRecord(trackId);
    if (!fresh) return;
    const queue = this.snapshot.queue.map((track) => track.id === trackId ? fresh : track);
    this.setSnapshot({ currentTrack: fresh, queue });
    this.updateMediaSession();
  }

  getSleepRemainingMs(): number | null {
    const timer = this.snapshot.sleepTimer;
    return timer?.endsAt ? Math.max(0, timer.endsAt - Date.now()) : null;
  }

  private async startTrackAt(index: number, autoplay: boolean, allowPermissionPrompt: boolean): Promise<void> {
    const track = this.snapshot.queue[index];
    if (!track) return;
    const requestId = ++this.sourceRequestId;
    await this.finalizeHistory(false);
    if (requestId !== this.sourceRequestId) return;
    const queueIds = new Set(this.snapshot.queue.slice(index).map((item) => item.id));
    const canonicalRemainder = this.originalQueueIds.filter((id) => id !== track.id && queueIds.has(id));
    this.originalQueueIds = [track.id, ...canonicalRemainder];
    this.pendingResumeMs = this.snapshot.rememberPosition
      ? this.positionsByTrack[track.id] ?? 0
      : 0;
    this.setSnapshot({
      currentTrack: track,
      queueIndex: index,
      status: 'resolving',
      positionMs: this.pendingResumeMs,
      durationMs: track.durationMs ?? 0,
      bufferedMs: 0,
      error: null,
    });
    this.audio.pause();
    try {
      this.audio.removeAttribute('src');
      this.audio.load();
    } catch { /* Clearing the previous browser source is best effort. */ }
    this.releaseSource();
    this.loadedTrackId = null;

    try {
      const source = await this.resolveSource(track, allowPermissionPrompt);
      if (requestId !== this.sourceRequestId) {
        source.release();
        return;
      }
      this.activeSource = source;
      this.audio.src = source.url;
      this.audio.preload = 'auto';
      this.applyAudioPreferences();
      this.audio.load();
      this.loadedTrackId = track.id;
      this.setSnapshot({ status: 'loading' });
      this.updateMediaSession();

      if (autoplay) {
        await this.audio.play();
      } else {
        this.setSnapshot({ status: 'paused' });
      }
    } catch (error) {
      if (requestId !== this.sourceRequestId) return;
      this.audio.pause();
      try {
        this.audio.removeAttribute('src');
        this.audio.load();
      } catch { /* An interrupted or failed media source may already be unloaded. */ }
      this.releaseSource();
      this.loadedTrackId = null;
      const message = error instanceof Error ? error.message : 'This track could not be opened.';
      this.setSnapshot({
        status: 'error',
        error: message,
      });
    }
    await this.persistSession(true);
  }

  private onPlaying = (): void => {
    const track = this.snapshot.currentTrack;
    if (!track || this.loadedTrackId !== track.id) return;
    this.setSnapshot({ status: 'playing', error: null });
    if (!this.historySession || this.historySession.trackId !== track.id) {
      void this.beginHistory(track);
    } else {
      this.historySession.lastTick = performance.now();
    }
  };

  private onPause = (): void => {
    if (this.audio.ended || this.snapshot.status === 'resolving' || this.snapshot.status === 'loading') return;
    this.accumulateHistoryTime();
    const positionMs = Number.isFinite(this.audio.currentTime) ? this.audio.currentTime * 1000 : this.snapshot.positionMs;
    if (this.snapshot.rememberPosition && this.snapshot.currentTrack) {
      this.positionsByTrack[this.snapshot.currentTrack.id] = positionMs;
    }
    void this.persistHistory(false);
    if (this.snapshot.status !== 'error' && this.snapshot.status !== 'idle') {
      this.setSnapshot({ status: 'paused', positionMs });
      void this.persistSession(true);
    }
  };

  private onTimeUpdate = (): void => {
    if (!this.snapshot.currentTrack || this.loadedTrackId !== this.snapshot.currentTrack.id) return;
    const positionMs = Number.isFinite(this.audio.currentTime) ? this.audio.currentTime * 1000 : 0;
    const durationMs = Number.isFinite(this.audio.duration) ? this.audio.duration * 1000 : this.snapshot.durationMs;
    let bufferedMs = 0;
    try {
      const ranges = this.audio.buffered;
      if (ranges.length) bufferedMs = ranges.end(ranges.length - 1) * 1000;
    } catch { /* Some media implementations do not expose buffered ranges. */ }

    this.accumulateHistoryTime();
    this.setSnapshot({ positionMs, durationMs, bufferedMs });
    this.applyAudioPreferences();
    if (this.snapshot.rememberPosition) {
      const trackId = this.snapshot.currentTrack?.id;
      if (trackId) this.positionsByTrack[trackId] = positionMs;
    }
    if (Date.now() - this.lastPersistAt > 6000) {
      this.lastPersistAt = Date.now();
      void this.persistSession(true);
      void this.persistHistory(false);
    }
  };

  private onLoadedMetadata = (): void => {
    if (!this.snapshot.currentTrack || this.loadedTrackId !== this.snapshot.currentTrack.id) return;
    const durationMs = Number.isFinite(this.audio.duration) ? this.audio.duration * 1000 : this.snapshot.durationMs;
    const resumePosition = this.pendingResumeMs > 0
      && (!durationMs || this.pendingResumeMs < durationMs - 3000)
      ? this.pendingResumeMs
      : 0;
    if (resumePosition > 0) {
      try { this.audio.currentTime = resumePosition / 1000; } catch { /* A format may not be seekable. */ }
    }
    if (this.snapshot.rememberPosition && this.snapshot.currentTrack && resumePosition === 0) {
      this.positionsByTrack[this.snapshot.currentTrack.id] = 0;
    }
    this.pendingResumeMs = 0;
    this.setSnapshot({ durationMs, positionMs: resumePosition });
  };

  private onWaiting = (): void => {
    if (!this.audio.paused && this.snapshot.status !== 'error') this.setSnapshot({ status: 'buffering' });
  };

  private onCanPlay = (): void => {
    if (this.snapshot.status === 'buffering') {
      this.setSnapshot({ status: this.audio.paused ? 'paused' : 'playing' });
    }
  };

  private onEnded = (): void => {
    if (!this.snapshot.currentTrack || this.loadedTrackId !== this.snapshot.currentTrack.id) return;
    void this.handleTrackEnded();
  };

  private onAudioError = (): void => {
    if (!this.audio.src || !this.snapshot.currentTrack || this.loadedTrackId !== this.snapshot.currentTrack.id) return;
    const code = this.audio.error?.code;
    if (code === 1) return;
    this.accumulateHistoryTime();
    const message = code === 3
      ? 'This audio format could not be decoded by the browser.'
      : code === 4
        ? 'This browser cannot play this audio format.'
        : 'The audio file could not be played. Check that the original file is still available.';
    this.setSnapshot({ status: 'error', error: message });
    this.audio.pause();
    try {
      this.audio.removeAttribute('src');
      this.audio.load();
    } catch { /* Failed media resources can already be unloaded by the browser. */ }
    this.releaseSource();
    this.loadedTrackId = null;
    void this.finalizeHistory(false);
  };

  private onVolumeChange = (): void => {
    const fading = this.isSleepFadeActive();
    if (!fading && (Math.abs(this.audio.volume - this.snapshot.volume) > 0.01 || this.audio.muted !== this.snapshot.muted)) {
      this.setSnapshot({ volume: this.audio.volume, muted: this.audio.muted });
    }
  };

  private onRateChange = (): void => {
    if (this.audio.playbackRate !== this.snapshot.playbackRate) {
      this.setSnapshot({ playbackRate: this.audio.playbackRate });
    }
  };

  private async handleTrackEnded(): Promise<void> {
    const endedTrack = this.snapshot.currentTrack;
    await this.finalizeHistory(true);
    if (endedTrack && this.snapshot.rememberPosition) {
      this.positionsByTrack[endedTrack.id] = 0;
    }
    if (this.snapshot.sleepTimer?.stopAfterTrack) {
      this.cancelSleepTimer();
      this.audio.pause();
      this.setSnapshot({ status: 'paused', positionMs: this.snapshot.durationMs });
      await this.persistSession(true);
      return;
    }
    if (this.snapshot.repeatMode === 'one') {
      try {
        if (endedTrack && this.snapshot.rememberPosition) this.positionsByTrack[endedTrack.id] = 0;
        this.audio.currentTime = 0;
        await this.audio.play();
        this.setSnapshot({ positionMs: 0 });
      } catch {
        this.setSnapshot({ status: 'error', error: 'This track could not be repeated.' });
      }
      return;
    }
    const nextIndex = this.snapshot.queueIndex + 1;
    if (nextIndex < this.snapshot.queue.length) {
      await this.startTrackAt(nextIndex, true, false);
    } else if (this.snapshot.repeatMode === 'all' && this.snapshot.queue.length) {
      this.originalQueueIds = this.snapshot.queue.map((item) => item.id);
      if (this.snapshot.rememberPosition && this.snapshot.queue[0]) {
        this.positionsByTrack[this.snapshot.queue[0].id] = 0;
      }
      await this.startTrackAt(0, true, false);
    } else {
      this.setSnapshot({
        status: 'paused',
        positionMs: this.snapshot.durationMs,
        error: null,
      });
      await this.persistSession(true);
    }
  }

  private async beginHistory(track: LibraryTrack): Promise<void> {
    this.historySession = {
      id: makeId(),
      trackId: track.id,
      startedAt: new Date().toISOString(),
      listenedMs: 0,
      lastTick: performance.now(),
      lastSavedAt: 0,
    };
    await updateTrackPlaybackStats(track.id, this.historySession.startedAt, false);
    await this.persistHistory(false);
  }

  private accumulateHistoryTime(): void {
    const session = this.historySession;
    if (!session || session.lastTick === null || this.snapshot.status !== 'playing' && this.snapshot.status !== 'buffering') return;
    const now = performance.now();
    const delta = now - session.lastTick;
    if (delta > 0 && delta < 2000) session.listenedMs += delta;
    session.lastTick = now;
  }

  private async persistHistory(completed: boolean): Promise<void> {
    const session = this.historySession;
    if (!session) return;
    const entry: PlaybackHistoryEntry = {
      id: session.id,
      trackId: session.trackId,
      startedAt: session.startedAt,
      listenedMs: Math.round(session.listenedMs),
      completed,
      endedAt: completed ? new Date().toISOString() : undefined,
    };
    await savePlaybackHistoryEntry(entry);
    session.lastSavedAt = Date.now();
  }

  private async finalizeHistory(completed: boolean): Promise<void> {
    const session = this.historySession;
    if (!session) return;
    this.accumulateHistoryTime();
    this.historySession = null;
    const track = await getTrackRecord(session.trackId);
    const threshold = track?.durationMs
      ? Math.min(30_000, track.durationMs * 0.5)
      : 30_000;
    const countAsPlay = completed || session.listenedMs >= threshold;
    await savePlaybackHistoryEntry({
      id: session.id,
      trackId: session.trackId,
      startedAt: session.startedAt,
      listenedMs: Math.round(session.listenedMs),
      completed,
      endedAt: completed ? new Date().toISOString() : undefined,
    });
    if (countAsPlay) {
      await updateTrackPlaybackStats(session.trackId, session.startedAt, true);
    }
  }

  private updateSleepTimer(): void {
    const timer = this.snapshot.sleepTimer;
    if (!timer?.endsAt) return;
    const remaining = timer.endsAt - Date.now();
    if (timer.fadeOut) this.applyAudioPreferences();
    if (remaining <= 0) {
      this.clearSleepInterval();
      this.audio.pause();
      this.setSnapshot({ sleepTimer: null, status: 'paused' });
      this.applyAudioPreferences();
      void this.persistSession(true);
    }
  }

  private applyAudioPreferences(): void {
    this.audio.volume = this.snapshot.volume * this.getSleepFadeFactor();
    this.audio.muted = this.snapshot.muted;
    this.audio.playbackRate = this.snapshot.playbackRate;
  }

  private isSleepFadeActive(): boolean {
    const timer = this.snapshot.sleepTimer;
    if (!timer?.fadeOut) return false;
    if (timer.endsAt) return timer.endsAt - Date.now() < 10_000;
    if (timer.stopAfterTrack && this.snapshot.durationMs > 0) {
      return this.snapshot.durationMs - this.snapshot.positionMs < 10_000;
    }
    return false;
  }

  private getSleepFadeFactor(): number {
    const timer = this.snapshot.sleepTimer;
    if (!timer?.fadeOut) return 1;
    const remaining = timer.endsAt
      ? timer.endsAt - Date.now()
      : timer.stopAfterTrack
        ? this.snapshot.durationMs - this.snapshot.positionMs
        : Number.POSITIVE_INFINITY;
    return remaining < 10_000 ? Math.max(0, remaining / 10_000) : 1;
  }

  private async persistSession(force: boolean): Promise<void> {
    if (!force && Date.now() - this.lastPersistAt < 6000) return;
    const currentTrack = this.snapshot.currentTrack;
    const record: PlaybackSessionRecord = {
      id: 'session',
      queueTrackIds: this.snapshot.queue.map((track) => track.id),
      originalQueueTrackIds: this.originalQueueIds,
      currentTrackId: currentTrack?.id ?? null,
      queueIndex: this.snapshot.queueIndex,
      positionsByTrack: this.snapshot.rememberPosition ? this.positionsByTrack : {},
      volume: this.snapshot.volume,
      muted: this.snapshot.muted,
      playbackRate: this.snapshot.playbackRate,
      shuffleMode: this.snapshot.shuffleMode,
      repeatMode: this.snapshot.repeatMode,
      rememberPosition: this.snapshot.rememberPosition,
      updatedAt: new Date().toISOString(),
    };
    try { await savePlaybackSession(record); } catch { /* Playback continues if persistence is unavailable. */ }
    this.lastPersistAt = Date.now();
  }

  private setSnapshot(patch: Partial<PlaybackSnapshot>): void {
    const previousTrackId = this.snapshot.currentTrack?.id;
    this.snapshot = { ...this.snapshot, ...patch };
    const mediaSession = getMediaSession();
    if (mediaSession) {
      try {
        mediaSession.playbackState = this.snapshot.status === 'playing' || this.snapshot.status === 'buffering'
          ? 'playing'
          : this.snapshot.status === 'paused' ? 'paused' : 'none';
      } catch { /* Some browsers expose Media Session as a read-only capability. */ }
    }
    this.emit();
    if (previousTrackId !== this.snapshot.currentTrack?.id) {
      void this.updateMediaSession();
    } else {
      this.updateMediaPosition();
    }
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.snapshot);
  }

  private async updateMediaSession(): Promise<void> {
    const session = getMediaSession();
    if (!session) return;
    const generation = ++this.mediaArtworkGeneration;
    const track = this.snapshot.currentTrack;
    if (this.mediaArtworkUrl) URL.revokeObjectURL(this.mediaArtworkUrl);
    this.mediaArtworkUrl = undefined;
    if (!track) {
      session.metadata = null;
      return;
    }

    let artwork: MediaImage[] = [];
    if (track.artworkId) {
      try {
        const { getArtwork } = await import('../library/database');
        const record = await getArtwork(track.artworkId);
        if (record && generation === this.mediaArtworkGeneration) {
          this.mediaArtworkUrl = URL.createObjectURL(record.blob);
          artwork = [{ src: this.mediaArtworkUrl, sizes: '512x512', type: record.mimeType }];
        }
      } catch { /* Artwork is optional for media session metadata. */ }
    }

    if (generation !== this.mediaArtworkGeneration) return;
    try {
      session.metadata = new MediaMetadata({
        title: track.title,
        artist: getArtistName(track),
        album: track.album,
        artwork,
      });
    } catch { /* MediaMetadata is not available in every browser. */ }
    this.updateMediaPosition();
  }

  private updateMediaPosition(): void {
    const session = getMediaSession();
    if (!session?.setPositionState || !this.snapshot.durationMs) return;
    try {
      session.setPositionState({
        duration: this.snapshot.durationMs / 1000,
        playbackRate: this.snapshot.playbackRate,
        position: Math.min(this.snapshot.positionMs, this.snapshot.durationMs) / 1000,
      });
    } catch { /* Position state is not supported in all implementations. */ }
  }

  private installMediaSessionActions(): void {
    const session = getMediaSession();
    if (!session) return;
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => { void this.play(); }],
      ['pause', () => { void this.pause(); }],
      ['nexttrack', () => { void this.skipToNext(); }],
      ['previoustrack', () => { void this.skipToPrevious(); }],
      ['seekbackward', (details) => { void this.seekBy(-((details.seekOffset ?? 10) * 1000)); }],
      ['seekforward', (details) => { void this.seekBy((details.seekOffset ?? 10) * 1000); }],
      ['seekto', (details) => {
        if (details.seekTime !== undefined) void this.seek(details.seekTime * 1000);
      }],
    ];
    for (const [action, handler] of handlers) {
      try { session.setActionHandler(action, handler); } catch { /* Unsupported action. */ }
    }
  }

  private applySleepVolume(): void {
    this.applyAudioPreferences();
  }

  private clearSleepInterval(): void {
    if (this.sleepInterval !== undefined) {
      window.clearInterval(this.sleepInterval);
      this.sleepInterval = undefined;
    }
    this.applySleepVolume();
  }

  private releaseSource(): void {
    this.activeSource?.release();
    this.activeSource = null;
  }
}

let singleton: WebPlaybackService | undefined;

export function getWebPlaybackService(): WebPlaybackService {
  singleton ??= new WebPlaybackService();
  return singleton;
}

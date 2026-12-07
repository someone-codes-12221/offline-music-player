import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteDB } from 'idb';
import type { LibraryTrack } from '../../types/library';
import { getPlaybackHistory, getTrackRecord, resetDatabaseConnectionForTests, saveTrack } from '../../services/library/database';
import { WebPlaybackService, smartShuffleTracks } from '../../services/playback/WebPlaybackService';
import type { ResolvedAudioSource } from '../../services/playback/playbackTypes';

class FakeAudio extends EventTarget {
  src = '';
  currentTime = 0;
  duration = 60;
  paused = true;
  ended = false;
  volume = 0.85;
  muted = false;
  playbackRate = 1;
  preload = 'auto';
  buffered = { length: 0, end: () => 0 } as unknown as TimeRanges;
  error: MediaError | null = null;
  play = vi.fn(async () => {
    this.paused = false;
    this.ended = false;
    this.dispatchEvent(new Event('playing'));
  });
  pause = vi.fn(() => {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  });
  load = vi.fn();
  removeAttribute = vi.fn((name: string) => {
    if (name === 'src') this.src = '';
  });
}

function makeTrack(id: string, values: Partial<LibraryTrack> = {}): LibraryTrack {
  return {
    id,
    uri: 'local-library://' + id,
    title: 'Track ' + id,
    artistIds: [],
    fingerprint: 'fingerprint-' + id,
    fileName: id + '.mp3',
    artist: 'Local artist',
    album: 'Local album',
    format: 'mp3',
    fileSize: 1024,
    isFavourite: false,
    durationMs: 60_000,
    ...values,
  };
}

function makeService() {
  const audio = new FakeAudio();
  const releases: ReturnType<typeof vi.fn>[] = [];
  const resolve = vi.fn(async (track: LibraryTrack): Promise<ResolvedAudioSource> => {
    const release = vi.fn();
    releases.push(release);
    return { url: 'blob:test-' + track.id, release };
  });
  const service = new WebPlaybackService(() => audio as unknown as HTMLAudioElement, resolve);
  return { service, audio, resolve, releases };
}

beforeEach(async () => {
  await resetDatabaseConnectionForTests();
  await deleteDB('local-audio-library');
});

describe('WebPlaybackService', () => {
  it('loads one source, plays, pauses, seeks, and advances the same queue', async () => {
    const { service, audio, resolve } = makeService();
    const first = makeTrack('first');
    const second = makeTrack('second');

    await service.playTracks([first, second], first.id);

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(audio.src).toBe('blob:test-first');
    expect(service.getSnapshot().currentTrack?.id).toBe('first');
    expect(service.getSnapshot().status).toBe('playing');

    await service.pause();
    expect(audio.paused).toBe(true);
    expect(service.getSnapshot().status).toBe('paused');

    await service.play();
    expect(audio.play).toHaveBeenCalledTimes(2);

    await service.seek(12_000);
    expect(audio.currentTime).toBe(12);
    expect(service.getSnapshot().positionMs).toBe(12_000);

    await service.skipToNext();
    expect(service.getSnapshot().currentTrack?.id).toBe('second');
    expect(audio.src).toBe('blob:test-second');
  });

  it('adds tracks without replacing the queue and supports reordering and removal', async () => {
    const { service } = makeService();
    const tracks = ['a', 'b', 'c', 'd'].map((id) => makeTrack(id));
    await service.playTracks(tracks, 'a');

    await service.enqueue([makeTrack('e')], 'next');
    expect(service.getSnapshot().queue.map((track) => track.id)).toEqual(['a', 'e', 'b', 'c', 'd']);

    await service.moveQueueTrack('d', 2);
    expect(service.getSnapshot().queue.map((track) => track.id)).toEqual(['a', 'e', 'd', 'b', 'c']);

    await service.removeFromQueue('b');
    expect(service.getSnapshot().queue.map((track) => track.id)).toEqual(['a', 'e', 'd', 'c']);

    await service.clearUpcoming();
    expect(service.getSnapshot().queue.map((track) => track.id)).toEqual(['a']);
  });

  it('keeps the current track while changing shuffle and repeat modes', async () => {
    const { service } = makeService();
    const tracks = ['a', 'b', 'c', 'd'].map((id) => makeTrack(id));
    await service.playTracks(tracks, 'b');

    await service.setShuffleMode('smart');
    expect(service.getSnapshot().currentTrack?.id).toBe('b');
    expect(service.getSnapshot().shuffleMode).toBe('smart');
    expect(service.getSnapshot().queue).toHaveLength(3);

    await service.setShuffleMode('off');
    expect(service.getSnapshot().queue.map((track) => track.id)).toEqual(['b', 'c', 'd']);

    await service.setRepeatMode('one');
    expect(service.getSnapshot().repeatMode).toBe('one');
    await service.setRepeatMode('all');
    expect(service.getSnapshot().repeatMode).toBe('all');
  });

  it('uses play count and recency when building a smart shuffle', () => {
    const now = Date.parse('2026-12-07T00:00:00.000Z');
    const frequent = makeTrack('frequent', {
      playCount: 18,
      lastPlayedAt: '2026-12-06T22:00:00.000Z',
    });
    const neglected = makeTrack('neglected', {
      playCount: 0,
      lastPlayedAt: '2026-10-01T00:00:00.000Z',
    });

    const result = smartShuffleTracks([frequent, neglected], () => 0.5, now);
    expect(result[0]?.id).toBe('neglected');
    expect(result).toHaveLength(2);
  });

  it('releases the previous local object URL when changing tracks', async () => {
    const { service, releases } = makeService();
    const tracks = [makeTrack('one'), makeTrack('two')];
    await service.playTracks(tracks, 'one');
    await service.skipToNext();

    expect(releases[0]).toHaveBeenCalledTimes(1);
    expect(releases[1]).not.toHaveBeenCalled();
  });


  it('persists the queue, current track, settings, and resume position locally', async () => {
    const { service } = makeService();
    const first = makeTrack('resume-first');
    const second = makeTrack('resume-second');
    await saveTrack(first);
    await saveTrack(second);

    await service.playTracks([first, second], second.id);
    await service.seek(17_500);
    service.setPlaybackRate(1.25);
    service.setVolume(0.42);
    await service.pause();

    const restoredAudio = new FakeAudio();
    const restored = new WebPlaybackService(
      () => restoredAudio as unknown as HTMLAudioElement,
      async (track) => ({ url: 'blob:restored-' + track.id, release: vi.fn() }),
    );
    await restored.restore();

    expect(restored.getSnapshot().status).toBe('paused');
    expect(restored.getSnapshot().currentTrack?.id).toBe('resume-second');
    expect(restored.getSnapshot().queue.map((track) => track.id)).toEqual(['resume-first', 'resume-second']);
    expect(restored.getSnapshot().positionMs).toBe(17_500);
    expect(restored.getSnapshot().playbackRate).toBe(1.25);
    expect(restored.getSnapshot().volume).toBe(0.42);
  });

  it('records a completed local play and updates the real track counters', async () => {
    const { service, audio } = makeService();
    const track = makeTrack('history-track');
    await saveTrack(track);

    await service.playTracks([track], track.id);
    audio.ended = true;
    audio.dispatchEvent(new Event('ended'));

    await vi.waitFor(async () => {
      expect(await getPlaybackHistory(track.id)).toHaveLength(1);
      expect((await getTrackRecord(track.id))?.playCount).toBe(1);
    });
    const history = await getPlaybackHistory(track.id);
    expect(history[0]?.completed).toBe(true);
    expect(history[0]?.endedAt).toBeTruthy();
  });



  it('registers Media Session transport and seek actions when the browser exposes them', async () => {
    const previousDescriptor = Object.getOwnPropertyDescriptor(navigator, 'mediaSession');
    const handlers = new Map<MediaSessionAction, MediaSessionActionHandler>();
    const setActionHandler = vi.fn((
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null,
    ) => {
      if (handler) handlers.set(action, handler);
    });
    const mediaSession = {
      metadata: null,
      playbackState: 'none' as MediaSessionPlaybackState,
      setActionHandler,
      setPositionState: vi.fn(),
    } as unknown as MediaSession;

    class MockMediaMetadata {
      constructor(readonly init: MediaMetadataInit) {}
    }

    Object.defineProperty(navigator, 'mediaSession', {
      configurable: true,
      value: mediaSession,
    });
    vi.stubGlobal('MediaMetadata', MockMediaMetadata);

    try {
      const { service, audio } = makeService();
      await service.playTracks([makeTrack('media-session')], 'media-session');

      expect(setActionHandler).toHaveBeenCalled();
      expect(handlers.has('play')).toBe(true);
      expect(handlers.has('pause')).toBe(true);
      expect(handlers.has('nexttrack')).toBe(true);
      expect(handlers.has('previoustrack')).toBe(true);
      expect(handlers.has('seekto')).toBe(true);

      handlers.get('seekforward')?.({ seekOffset: 5 } as MediaSessionActionDetails);
      await vi.waitFor(() => expect(audio.currentTime).toBe(5));
      expect(mediaSession.playbackState).toBe('playing');
    } finally {
      vi.unstubAllGlobals();
      if (previousDescriptor) {
        Object.defineProperty(navigator, 'mediaSession', previousDescriptor);
      } else {
        Reflect.deleteProperty(navigator, 'mediaSession');
      }
    }
  });

  it('stops playback when the sleep countdown expires and clears the timer', async () => {
    vi.useFakeTimers();
    try {
      const { service, audio } = makeService();
      await service.playTracks([makeTrack('sleep-track')], 'sleep-track');
      service.setSleepTimer(0.001, true);

      await vi.advanceTimersByTimeAsync(300);

      expect(audio.paused).toBe(true);
      expect(service.getSnapshot().status).toBe('paused');
      expect(service.getSnapshot().sleepTimer).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops after the current track when that sleep option is selected', async () => {
    const { service, audio } = makeService();
    await service.playTracks([makeTrack('sleep-current'), makeTrack('sleep-next')], 'sleep-current');
    service.setStopAfterTrack();

    audio.ended = true;
    audio.dispatchEvent(new Event('ended'));
    await vi.waitFor(() => {
      expect(service.getSnapshot().status).toBe('paused');
      expect(service.getSnapshot().sleepTimer).toBeNull();
    });
    expect(service.getSnapshot().currentTrack?.id).toBe('sleep-current');
    expect(service.getSnapshot().queueIndex).toBe(0);
  });

  it('does not let an older delayed source resolution replace a newer track request', async () => {
    const audio = new FakeAudio();
    let finishFirst: ((value: ResolvedAudioSource) => void) | undefined;
    const firstSource = new Promise<ResolvedAudioSource>((resolve) => {
      finishFirst = resolve;
    });
    const resolver = vi.fn()
      .mockImplementationOnce(() => firstSource)
      .mockImplementationOnce(async (track: LibraryTrack) => ({
        url: 'blob:' + track.id,
        release: vi.fn(),
      }));
    const service = new WebPlaybackService(
      () => audio as unknown as HTMLAudioElement,
      resolver,
    );
    const first = makeTrack('slow');
    const second = makeTrack('fast');
    const firstStart = service.playTracks([first, second], first.id);
    await vi.waitFor(() => expect(resolver).toHaveBeenCalledTimes(1));
    const secondStart = service.playQueueTrack(second.id);
    await vi.waitFor(() => expect(resolver).toHaveBeenCalledTimes(2));
    await secondStart;
    finishFirst?.({ url: 'blob:slow', release: vi.fn() });
    await firstStart;

    expect(audio.src).toBe('blob:fast');
    expect(service.getSnapshot().currentTrack?.id).toBe('fast');
  });

  it('handles a browser decode failure without destroying the queue', async () => {
    const { service, audio } = makeService();
    const tracks = [makeTrack('bad'), makeTrack('good')];
    await service.playTracks(tracks, 'bad');

    audio.error = { code: 3 } as MediaError;
    audio.dispatchEvent(new Event('error'));

    expect(service.getSnapshot().status).toBe('error');
    expect(service.getSnapshot().error).toContain('could not be decoded');
    expect(service.getSnapshot().queue).toHaveLength(2);

    await service.skipToNext();
    expect(service.getSnapshot().currentTrack?.id).toBe('good');
  });
});

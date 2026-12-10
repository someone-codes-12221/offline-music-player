import { deleteDB } from 'idb';
import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryTrack } from '../../types/library';
import {
  getListeningHistory,
  getPlaybackState,
  getTrackPlaybackStats,
  getTrackResumePosition,
  openLibraryDatabase,
  resetDatabaseConnectionForTests,
  savePlaybackState,
  saveTrackAndSource,
  saveTrackResumePosition,
} from '../library/database';
import * as libraryDatabase from '../library/database';
import { WebPlaybackService } from './WebPlaybackService';

const firstTrack: LibraryTrack = {
  id: 'track-a',
  uri: 'local-library://track-a',
  title: 'First track',
  artistIds: [],
  artist: 'Local Artist',
  album: 'Local Album',
  fileName: 'first.mp3',
  fingerprint: 'fingerprint-a',
  format: 'mp3',
  fileSize: 1024,
  isFavourite: false,
  durationMs: 120_000,
};
const secondTrack: LibraryTrack = {
  ...firstTrack,
  id: 'track-b',
  uri: 'local-library://track-b',
  title: 'Second track',
  fileName: 'second.mp3',
  fingerprint: 'fingerprint-b',
};
const thirdTrack: LibraryTrack = {
  ...firstTrack,
  id: 'track-c',
  uri: 'local-library://track-c',
  title: 'Third track',
  fileName: 'third.mp3',
  fingerprint: 'fingerprint-c',
};

let service: WebPlaybackService | undefined;
let revoke: ReturnType<typeof vi.fn>;
let objectUrlCounter = 0;
let elapsedPlaybackMs = 0;

interface TestAudio extends HTMLAudioElement {
  setMetadata(durationSeconds: number): void;
  setPosition(seconds: number): void;
  dispatchStaleMetadata(durationSeconds: number): void;
  dispatchEnded(): void;
}

function createAudio(autoMetadata = true): TestAudio {
  const audio = document.createElement('audio') as TestAudio;
  let duration = Number.NaN;
  let readyState = 0;
  let currentTime = 0;
  let paused = true;
  let ended = false;

  Object.defineProperties(audio, {
    duration: {
      configurable: true,
      get: () => duration,
    },
    readyState: {
      configurable: true,
      get: () => readyState,
    },
    currentTime: {
      configurable: true,
      get: () => currentTime,
      set: (value: number) => { currentTime = value; },
    },
    paused: {
      configurable: true,
      get: () => paused,
    },
    ended: {
      configurable: true,
      get: () => ended,
    },
  });

  audio.setMetadata = (nextDuration) => {
    duration = nextDuration;
    readyState = 3;
    audio.dispatchEvent(new Event('loadedmetadata'));
    audio.dispatchEvent(new Event('durationchange'));
    audio.dispatchEvent(new Event('canplay'));
  };
  audio.setPosition = (seconds) => {
    currentTime = seconds;
    audio.dispatchEvent(new Event('timeupdate'));
  };
  audio.dispatchStaleMetadata = (staleDuration) => {
    duration = staleDuration;
    readyState = 0;
    audio.dispatchEvent(new Event('loadedmetadata'));
    audio.dispatchEvent(new Event('durationchange'));
  };
  audio.dispatchEnded = () => {
    ended = true;
    audio.dispatchEvent(new Event('ended'));
  };

  audio.play = vi.fn(async () => {
    if (autoMetadata && audio.src && readyState < 1) audio.setMetadata(120);
    paused = false;
    ended = false;
    audio.dispatchEvent(new Event('playing'));
  });
  audio.pause = vi.fn(() => {
    paused = true;
    audio.dispatchEvent(new Event('pause'));
  });
  audio.load = vi.fn(() => {
    duration = Number.NaN;
    readyState = 0;
    currentTime = 0;
    ended = false;
  });
  return audio;
}

async function saveTrack(track: LibraryTrack): Promise<void> {
  await saveTrackAndSource(track, {
    id: track.id,
    kind: 'blob',
    blob: new Blob(['local audio bytes'], { type: 'audio/mpeg' }),
    fileName: track.fileName,
    size: 1024,
  });
}

function advancePlayback(audio: TestAudio, seconds: number): void {
  elapsedPlaybackMs += seconds * 1000;
  audio.setPosition(audio.currentTime + seconds);
}

beforeEach(async () => {
  await resetDatabaseConnectionForTests();
  await deleteDB('local-audio-library');
  await openLibraryDatabase();
  revoke = vi.fn();
  objectUrlCounter = 0;
  elapsedPlaybackMs = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => elapsedPlaybackMs);
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:local-audio-test-' + (++objectUrlCounter)),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke });
});

afterEach(async () => {
  if (service) await service.destroy();
  service = undefined;
  await resetDatabaseConnectionForTests();
  await deleteDB('local-audio-library');
  vi.restoreAllMocks();
});

describe('WebPlaybackService', () => {
  it('plays, pauses, seeks and advances through the current queue', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    const audio = createAudio();
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack, secondTrack], firstTrack.id);

    expect(service.getState().status).toBe('playing');
    expect(service.getState().currentTrackId).toBe(firstTrack.id);
    expect(audio.play).toHaveBeenCalledTimes(1);

    await service.seek(15_000);
    expect(service.getState().positionMs).toBe(15_000);

    await service.pause();
    expect(service.getState().status).toBe('paused');

    await service.skipToNext();
    expect(service.getState().currentTrackId).toBe(secondTrack.id);
    expect(service.getState().queueTrackIds).toEqual([firstTrack.id, secondTrack.id]);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(service.getState().status).toBe('playing');
  });

  it('reads artwork progress from the active audio element through pause, resume, seek and track changes', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    const audio = createAudio();
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack, secondTrack], firstTrack.id);

    audio.setPosition(30);
    expect(service.getPlaybackProgress()).toBe(0.25);

    await service.pause();
    expect(service.getPlaybackProgress()).toBe(0.25);

    await service.play();
    expect(service.getPlaybackProgress()).toBe(0.25);

    await service.seek(60_000);
    expect(service.getPlaybackProgress()).toBe(0.5);

    const nextTrack = service.skipToNext();
    expect(service.getPlaybackProgress()).toBe(0);
    await nextTrack;
    expect(service.getPlaybackProgress()).toBe(0);

    audio.setPosition(90);
    expect(service.getPlaybackProgress()).toBe(0.75);
  });

  it('supports previous-track navigation and automatically plays each selected track', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    const audio = createAudio();
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack, secondTrack], secondTrack.id);

    await service.skipToPrevious();
    expect(service.getState().currentTrackId).toBe(firstTrack.id);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(service.getState().status).toBe('playing');

    await service.skipToNext();
    expect(service.getState().currentTrackId).toBe(secondTrack.id);
    expect(audio.play).toHaveBeenCalledTimes(3);
    expect(service.getState().status).toBe('playing');
  });

  it('clears the previous duration and progress until the new track metadata arrives', async () => {
    const longTrack = { ...firstTrack, durationMs: 600_000 };
    const shortTrack = { ...secondTrack, durationMs: 30_000 };
    const nextLongTrack = { ...thirdTrack, durationMs: 420_000 };
    await saveTrack(longTrack);
    await saveTrack(shortTrack);
    await saveTrack(nextLongTrack);
    const audio = createAudio(false);
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([longTrack, shortTrack, nextLongTrack], longTrack.id);

    audio.setMetadata(600);
    audio.setPosition(75);
    expect(service.getState().durationMs).toBe(600_000);
    expect(service.getState().positionMs).toBe(75_000);

    const toShortTrack = service.skipToNext();
    expect(service.getState().currentTrackId).toBe(shortTrack.id);
    expect(service.getState().positionMs).toBe(0);
    expect(service.getState().durationMs).toBe(0);
    await toShortTrack;

    audio.dispatchStaleMetadata(600);
    audio.setPosition(42);
    expect(service.getState().durationMs).toBe(0);
    expect(service.getState().positionMs).toBe(0);

    // A real load resets the new resource's currentTime; do not carry the
    // deliberately stale pre-metadata test position into the new track.
    audio.currentTime = 0;
    audio.setMetadata(30);
    expect(service.getState().durationMs).toBe(30_000);
    expect(service.getState().positionMs).toBe(0);
    await service.seek(12_000);
    expect(service.getState().positionMs).toBe(12_000);

    const toLongTrack = service.skipToNext();
    expect(service.getState().currentTrackId).toBe(nextLongTrack.id);
    expect(service.getState().positionMs).toBe(0);
    expect(service.getState().durationMs).toBe(0);
    await toLongTrack;
    audio.setMetadata(420);
    expect(service.getState().durationMs).toBe(420_000);
    expect(service.getState().positionMs).toBe(0);

    const toPreviousShort = service.skipToPrevious();
    expect(service.getState().currentTrackId).toBe(shortTrack.id);
    expect(service.getState().positionMs).toBe(0);
    expect(service.getState().durationMs).toBe(0);
    await toPreviousShort;
    audio.setMetadata(30);
    expect(service.getState().durationMs).toBe(30_000);
  });

  it('keeps rapid Next presses moving from the latest selected track', async () => {
    const fourthTrack = { ...thirdTrack, id: 'track-d', title: 'Fourth track', fileName: 'fourth.mp3' };
    for (const track of [firstTrack, secondTrack, thirdTrack, fourthTrack]) await saveTrack(track);
    service = new WebPlaybackService(createAudio(false));
    await service.initialize();
    await service.playContext([firstTrack, secondTrack, thirdTrack, fourthTrack], firstTrack.id);

    const firstNext = service.skipToNext();
    const secondNext = service.skipToNext();
    const thirdNext = service.skipToNext();
    await Promise.all([firstNext, secondNext, thirdNext]);

    expect(service.getState().currentTrackId).toBe(fourthTrack.id);
    expect(service.getState().positionMs).toBe(0);
    expect(service.getState().durationMs).toBe(0);
  });

  it('uses the active audio duration rather than library metadata across tracks of different lengths', async () => {
    // Deliberately make the library/tag durations disagree with the actual media durations.
    const longTrack = { ...firstTrack, durationMs: 120_000 };
    const shortTrack = { ...secondTrack, durationMs: 600_000 };
    await saveTrack(longTrack);
    await saveTrack(shortTrack);

    const audio = createAudio(false);
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([longTrack, shortTrack], longTrack.id);

    const assertProgressAtEachQuarter = (actualDurationSeconds: number) => {
      for (const percent of [25, 50, 75, 100]) {
        const positionSeconds = actualDurationSeconds * percent / 100;
        audio.setPosition(positionSeconds);
        const timeline = service!.getState();
        expect(timeline.durationMs).toBe(actualDurationSeconds * 1000);
        expect(timeline.positionMs).toBe(positionSeconds * 1000);
        expect(timeline.positionMs / timeline.durationMs * 100).toBeCloseTo(percent, 5);
      }
    };

    audio.setMetadata(300); // Actual long-track duration: 5 minutes, not the 2-minute tag.
    expect(service.getState().durationMs).toBe(300_000);
    assertProgressAtEachQuarter(300);

    const switching = service.skipToNext();
    expect(service.getState().durationMs).toBe(0);
    expect(service.getState().positionMs).toBe(0);
    await switching;

    audio.setMetadata(75); // Actual short-track duration: 75 seconds, not the 10-minute tag.
    expect(service.getState().durationMs).toBe(75_000);
    assertProgressAtEachQuarter(75);

    // A durationchange on the same active source must recalculate against the new media duration.
    audio.setMetadata(150);
    expect(service.getState().durationMs).toBe(150_000);
    expect(service.getState().positionMs).toBe(75_000);
    expect(service.getState().positionMs / service.getState().durationMs * 100).toBeCloseTo(50, 5);
  });

  it('does not seed a restored playback timeline from the track metadata duration', async () => {
    const trackWithTagDuration = { ...firstTrack, durationMs: 900_000 };
    await saveTrack(trackWithTagDuration);
    await savePlaybackState({
      currentTrackId: trackWithTagDuration.id,
      queueTrackIds: [trackWithTagDuration.id],
      sourceOrderTrackIds: [trackWithTagDuration.id],
      shuffleMode: 'off',
      repeatMode: 'off',
      playbackRate: 1,
      volume: 0.8,
      muted: false,
    });

    const audio = createAudio(false);
    service = new WebPlaybackService(audio);
    await service.initialize();

    expect(service.getState().durationMs).toBe(0);
    await service.play();
    expect(service.getState().durationMs).toBe(0);

    audio.setMetadata(180);
    expect(service.getState().durationMs).toBe(180_000);
    audio.setPosition(45);
    expect(service.getState().positionMs).toBe(45_000);
    expect(service.getState().positionMs / service.getState().durationMs * 100).toBeCloseTo(25, 5);
  });

  it('ignores timeline events before the active metadata loads and reports decode failure cleanly', async () => {
    await saveTrack(firstTrack);
    const audio = createAudio(false);
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);

    audio.dispatchStaleMetadata(240);
    audio.setPosition(45);
    expect(service.getState().durationMs).toBe(0);
    expect(service.getState().positionMs).toBe(0);

    Object.defineProperty(audio, 'error', { configurable: true, value: { code: 4 } });
    audio.dispatchEvent(new Event('error'));
    expect(service.getState().status).toBe('error');
    expect(service.getState().durationMs).toBe(0);
    expect(service.getState().positionMs).toBe(0);
    expect(service.getState().error).toMatch(/cannot decode/i);
  });

  it('resets the timeline and auto-plays a track selected directly from the queue', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    const audio = createAudio(false);
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack, secondTrack], firstTrack.id);
    audio.setMetadata(300);
    audio.setPosition(110);
    const callsBeforeSelection = vi.mocked(audio.play).mock.calls.length;

    const switching = service.playQueuedTrack(secondTrack.id);
    expect(service.getState().currentTrackId).toBe(secondTrack.id);
    expect(service.getState().positionMs).toBe(0);
    expect(service.getState().durationMs).toBe(0);
    await switching;
    expect(audio.play).toHaveBeenCalledTimes(callsBeforeSelection + 1);
    audio.setMetadata(18);
    expect(service.getState().durationMs).toBe(18_000);
    expect(service.getState().positionMs).toBe(0);
  });

  it('loads saved resume positions during initialization without delaying automatic playback', async () => {
    await saveTrack(firstTrack);
    await saveTrackResumePosition(firstTrack.id, 24_000);
    const audio = createAudio();
    service = new WebPlaybackService(audio);
    await service.initialize();

    await service.playContext([firstTrack], firstTrack.id);

    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(service.getState().status).toBe('playing');
    expect(service.getState().positionMs).toBe(24_000);
  });

  it('shows a clear Play fallback when the browser blocks automatic playback', async () => {
    await saveTrack(firstTrack);
    const audio = createAudio();
    vi.mocked(audio.play).mockRejectedValueOnce(new DOMException('Playback was blocked', 'NotAllowedError'));
    service = new WebPlaybackService(audio);
    await service.initialize();

    await service.playContext([firstTrack], firstTrack.id);

    expect(service.getState().status).toBe('paused');
    expect(service.getState().isBuffering).toBe(false);
    expect(service.getState().error).toMatch(/blocked by the browser|tap play/i);

    await service.play();
    expect(service.getState().status).toBe('playing');
    expect(service.getState().error).toBeNull();
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it('allows Play to retry while the automatic play request is still pending', async () => {
    await saveTrack(firstTrack);
    const audio = createAudio();
    let resolveFirstPlay: (() => void) | undefined;
    vi.mocked(audio.play).mockImplementationOnce(
      () => new Promise<void>((resolve) => { resolveFirstPlay = resolve; }),
    );
    service = new WebPlaybackService(audio);
    await service.initialize();

    const automaticStart = service.playContext([firstTrack], firstTrack.id);
    await waitFor(() => expect(audio.play).toHaveBeenCalledTimes(1));

    await service.play();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(service.getState().status).toBe('playing');

    resolveFirstPlay?.();
    await automaticStart;
    expect(service.getState().status).toBe('playing');
  });

  it('records exactly one qualifying play when continuous listening reaches 75 percent', async () => {
    await saveTrack(firstTrack);
    const audio = createAudio();
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);

    advancePlayback(audio, 89);
    await service.pause();
    expect(await getListeningHistory()).toHaveLength(0);

    await service.play();
    advancePlayback(audio, 1);
    await service.pause();

    let history = await getListeningHistory();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      trackId: firstTrack.id,
      title: firstTrack.title,
      artist: firstTrack.artist,
      album: firstTrack.album,
      listenedMs: 90_000,
      totalDurationMs: 120_000,
      completed: false,
    });
    expect(history[0]?.qualifiedAt).toBeTruthy();
    expect((await getTrackPlaybackStats()).get(firstTrack.id)?.playCount).toBe(1);

    await service.play();
    advancePlayback(audio, 15);
    await service.pause();
    history = await getListeningHistory();
    expect(history).toHaveLength(1);
    expect(history[0]?.listenedMs).toBe(105_000);
  });

  it('does not record a track skipped before the 75 percent threshold', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    const audio = createAudio();
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack, secondTrack], firstTrack.id);

    advancePlayback(audio, 60);
    await service.skipToNext();

    expect(service.getState().currentTrackId).toBe(secondTrack.id);
    expect(await getListeningHistory()).toHaveLength(0);
    expect((await getTrackPlaybackStats()).get(firstTrack.id)?.playCount).toBe(0);
  });

  it('preserves the same listening session across pause and resume', async () => {
    await saveTrack(firstTrack);
    const audio = createAudio();
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);

    advancePlayback(audio, 45);
    await service.pause();
    expect(await getListeningHistory()).toHaveLength(0);

    await service.play();
    advancePlayback(audio, 45);
    await service.pause();

    expect(await getListeningHistory()).toHaveLength(1);
    expect((await getTrackPlaybackStats()).get(firstTrack.id)?.playCount).toBe(1);
  });

  it('does not let a forward seek bypass the listening threshold', async () => {
    await saveTrack(firstTrack);
    const audio = createAudio();
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);

    advancePlayback(audio, 20);
    await service.seek(100_000);
    expect(await getListeningHistory()).toHaveLength(0);

    advancePlayback(audio, 20);
    await service.pause();
    expect(await getListeningHistory()).toHaveLength(0);

    await service.seek(20_000);
    await service.play();
    advancePlayback(audio, 50);
    await service.pause();

    const history = await getListeningHistory();
    expect(history).toHaveLength(1);
    expect(history[0]?.listenedMs).toBe(90_000);
  });

  it('does not count a track when the active audio duration is unknown or infinite', async () => {
    await saveTrack(firstTrack);
    const audio = createAudio(false);
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);

    audio.setMetadata(Number.POSITIVE_INFINITY);
    audio.dispatchEvent(new Event('playing'));
    advancePlayback(audio, 120);
    await service.pause();

    expect(await getListeningHistory()).toHaveLength(0);
    expect((await getTrackPlaybackStats()).get(firstTrack.id)?.playCount).toBe(0);
  });

  it('records a replay as a new play only after the new session qualifies', async () => {
    await saveTrack(firstTrack);
    const audio = createAudio();
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);

    advancePlayback(audio, 90);
    await service.pause();
    expect(await getListeningHistory()).toHaveLength(1);

    await service.playTrack(firstTrack, [firstTrack]);
    advancePlayback(audio, 89);
    await service.pause();
    expect(await getListeningHistory()).toHaveLength(1);

    await service.play();
    advancePlayback(audio, 1);
    await service.pause();
    expect(await getListeningHistory()).toHaveLength(2);
    expect((await getTrackPlaybackStats()).get(firstTrack.id)?.playCount).toBe(2);
  });

  it('treats Previous from the middle of a track as a separate replay session', async () => {
    await saveTrack(firstTrack);
    const audio = createAudio();
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);

    advancePlayback(audio, 90);
    await service.pause();
    expect(await getListeningHistory()).toHaveLength(1);

    await service.skipToPrevious();
    await service.play();
    advancePlayback(audio, 89);
    await service.pause();
    expect(await getListeningHistory()).toHaveLength(1);

    await service.play();
    advancePlayback(audio, 1);
    await service.pause();
    expect(await getListeningHistory()).toHaveLength(2);
  });

  it('keeps qualified listening history after the playback service is reloaded', async () => {
    await saveTrack(firstTrack);
    const audio = createAudio();
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);
    advancePlayback(audio, 90);
    await service.pause();

    expect(await getListeningHistory()).toHaveLength(1);
    await service.destroy();
    service = new WebPlaybackService(createAudio());
    await service.initialize();
    expect(await getListeningHistory()).toHaveLength(1);
  });

  it('reports a missing local source instead of pretending playback started', async () => {
    await libraryDatabase.saveTrack(firstTrack);
    service = new WebPlaybackService(createAudio());
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);

    expect(service.getState().status).toBe('error');
    expect(service.getState().error).toMatch(/unavailable/i);
  });

  it('persists and restores the per-track resume position', async () => {
    await saveTrack(firstTrack);
    service = new WebPlaybackService(createAudio());
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);
    await service.seek(24_000);
    await service.pause();
    const stored = await getTrackResumePosition(firstTrack.id);
    expect(stored?.positionMs).toBe(24_000);

    await service.destroy();
    service = new WebPlaybackService(createAudio());
    await service.initialize();
    await service.play();
    expect(service.getState().positionMs).toBe(24_000);
  });

  it('starts and cancels a countdown sleep timer', async () => {
    service = new WebPlaybackService(createAudio());
    await service.initialize();
    service.startSleepTimer({ minutes: 2 });
    expect(service.getState().sleepTimerMode).toBe('countdown');
    service.cancelSleepTimer();
    expect(service.getState().sleepTimerMode).toBe('off');
    expect(service.getState().sleepTimerRemainingMs).toBe(0);
  });

  it('releases the previous temporary audio URL when switching tracks', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    service = new WebPlaybackService(createAudio());
    await service.initialize();
    await service.playContext([firstTrack, secondTrack], firstTrack.id);
    await service.skipToNext();
    expect(revoke).toHaveBeenCalledWith('blob:local-audio-test-1');
  });

  it('supports queue additions, Play next, removal, reordering and clearing upcoming tracks', async () => {
    await saveTrack(firstTrack);
    service = new WebPlaybackService(createAudio());
    await service.initialize();
    await service.playContext([firstTrack, secondTrack, thirdTrack], firstTrack.id);

    const fourthTrack = { ...thirdTrack, id: 'track-d', title: 'Fourth track' };
    await service.addToQueue(fourthTrack);
    await service.playNext(fourthTrack);
    expect(service.getState().queueTrackIds).toEqual(['track-a', 'track-d', 'track-b', 'track-c']);

    service.reorderUpcoming(thirdTrack.id, secondTrack.id);
    expect(service.getState().queueTrackIds).toEqual(['track-a', 'track-d', 'track-c', 'track-b']);
    service.removeFromQueue(thirdTrack.id);
    expect(service.getState().queueTrackIds).toEqual(['track-a', 'track-d', 'track-b']);
    service.clearUpcoming();
    expect(service.getState().queueTrackIds).toEqual(['track-a']);
  });

  it('plays a selected upcoming track immediately and advances the queue head', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    await saveTrack(thirdTrack);
    service = new WebPlaybackService(createAudio());
    await service.initialize();
    await service.playContext([firstTrack, secondTrack, thirdTrack], firstTrack.id);

    await service.playQueuedTrack(thirdTrack.id);
    expect(service.getState().currentTrackId).toBe(thirdTrack.id);
    expect(service.getState().queueTrackIds).toEqual([thirdTrack.id]);
  });

  it('keeps the current track fixed when shuffle changes and restores source order when disabled', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    await saveTrack(thirdTrack);
    service = new WebPlaybackService(createAudio());
    await service.initialize();
    await service.playContext([firstTrack, secondTrack, thirdTrack], secondTrack.id);

    await service.setShuffleMode('normal');
    expect(service.getState().currentTrackId).toBe(secondTrack.id);
    expect(service.getState().queueTrackIds[1]).toBe(secondTrack.id);
    expect(new Set(service.getState().queueTrackIds)).toEqual(new Set([firstTrack.id, secondTrack.id, thirdTrack.id]));

    await service.setShuffleMode('off');
    expect(service.getState().queueTrackIds).toEqual([firstTrack.id, secondTrack.id, thirdTrack.id]);
    await service.setShuffleMode('smart');
    expect(service.getState().currentTrackId).toBe(secondTrack.id);
  });

  it('restores the current queue cursor without replaying tracks before it', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    await saveTrack(thirdTrack);
    service = new WebPlaybackService(createAudio());
    await service.initialize();
    await service.playContext([firstTrack, secondTrack, thirdTrack], firstTrack.id);
    await service.skipToNext();

    await waitFor(async () => {
      expect((await getPlaybackState())?.currentTrackId).toBe(secondTrack.id);
    });

    await service.destroy();
    service = new WebPlaybackService(createAudio());
    await service.initialize();

    expect(service.getState().currentTrackId).toBe(secondTrack.id);
    expect(service.getState().queueTrackIds).toEqual([firstTrack.id, secondTrack.id, thirdTrack.id]);
    await service.skipToNext();
    expect(service.getState().currentTrackId).toBe(thirdTrack.id);
  });

  it('restores the original queue order when shuffle is disabled after reload', async () => {
    const tracks = [
      firstTrack,
      secondTrack,
      thirdTrack,
      { ...thirdTrack, id: 'track-d', title: 'Fourth track', fileName: 'fourth.mp3' },
    ];
    for (const track of tracks) await saveTrack(track);
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      service = new WebPlaybackService(createAudio());
      await service.initialize();
      await service.playContext(tracks, firstTrack.id);
      await service.setShuffleMode('normal');
      expect(service.getState().queueTrackIds).not.toEqual(tracks.map((track) => track.id));

      await waitFor(async () => {
        expect((await getPlaybackState())?.sourceOrderTrackIds).toEqual(tracks.map((track) => track.id));
      });
      await service.destroy();
      service = new WebPlaybackService(createAudio());
      await service.initialize();
      await service.setShuffleMode('off');

      expect(service.getState().queueTrackIds).toEqual(tracks.map((track) => track.id));
    } finally {
      random.mockRestore();
    }
  });

  it('advances on track completion and respects repeat all, repeat one and repeat off', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    const audio = createAudio();
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack, secondTrack], firstTrack.id);

    audio.dispatchEnded();
    await waitFor(() => expect(service?.getState().currentTrackId).toBe(secondTrack.id));

    service.setRepeatMode('all');
    audio.dispatchEnded();
    await waitFor(() => expect(service?.getState().currentTrackId).toBe(firstTrack.id));

    service.setRepeatMode('one');
    const callsBeforeRepeat = vi.mocked(audio.play).mock.calls.length;
    audio.dispatchEnded();
    expect(service.getState().currentTrackId).toBe(firstTrack.id);
    expect(vi.mocked(audio.play).mock.calls.length).toBe(callsBeforeRepeat + 1);

    await service.playQueuedTrack(secondTrack.id);
    service.setRepeatMode('off');
    audio.dispatchEnded();
    await waitFor(() => expect(service?.getState().status).toBe('paused'));
    expect(service.getState().currentTrackId).toBe(secondTrack.id);
  });

  it('asks again for a revoked file permission on a user-initiated play', async () => {
    await libraryDatabase.saveTrack(firstTrack);
    const requestPermission = vi.fn(async (): Promise<PermissionState> => 'denied');
    vi.spyOn(libraryDatabase, 'getStoredAudioSource').mockResolvedValue({
      id: firstTrack.id,
      kind: 'handle',
      handle: {
        queryPermission: vi.fn(async (): Promise<PermissionState> => 'denied'),
        requestPermission,
        getFile: vi.fn(async () => new File(['audio'], firstTrack.fileName, { type: 'audio/mpeg' })),
      } as unknown as FileSystemFileHandle,
      fileName: firstTrack.fileName,
      size: firstTrack.fileSize,
    });

    service = new WebPlaybackService(createAudio());
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);

    expect(requestPermission).toHaveBeenCalled();
    expect(service.getState().status).toBe('error');
    expect(service.getState().error).toMatch(/expired|access/i);
  });

  it('reports an unsupported codec error from the browser audio element', async () => {
    await saveTrack(firstTrack);
    const audio = createAudio();
    service = new WebPlaybackService(audio);
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);
    Object.defineProperty(audio, 'error', { configurable: true, value: { code: 4 } });
    audio.dispatchEvent(new Event('error'));
    expect(service.getState().status).toBe('error');
    expect(service.getState().error).toMatch(/cannot decode/i);
  });

  it('starts a random track and shuffles the rest when playShuffled is called', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    await saveTrack(thirdTrack);
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.45);
    try {
      const audio = createAudio();
      service = new WebPlaybackService(audio);
      await service.initialize();
      await service.playShuffled([firstTrack, secondTrack, thirdTrack]);

      expect(service.getState().shuffleMode).toBe('normal');
      expect(service.getState().currentTrackId).toBe(secondTrack.id);
      expect(service.getState().queueTrackIds[0]).toBe(secondTrack.id);
      expect(new Set(service.getState().queueTrackIds)).toEqual(new Set([firstTrack.id, secondTrack.id, thirdTrack.id]));
      expect(service.getState().status).toBe('playing');
    } finally {
      random.mockRestore();
    }
  });

  it('persists equalizer and crossfade options and begins crossfade onto secondary deck before track end', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    const deckA = createAudio();
    const deckB = createAudio();
    service = new WebPlaybackService(deckA, deckB);
    await service.initialize();

    await service.updateOptions({
      crossfadeEnabled: true,
      crossfadeDurationSeconds: 5,
      equalizerEnabled: true,
      equalizerPreset: 'bass-boost',
      equalizerBands: [6, 4, 0, -1, -1],
    });
    expect(service.getOptions().crossfadeEnabled).toBe(true);
    expect(service.getOptions().crossfadeDurationSeconds).toBe(5);
    expect(service.getOptions().equalizerPreset).toBe('bass-boost');

    await service.playContext([firstTrack, secondTrack], firstTrack.id);
    expect(service.getState().currentTrackId).toBe(firstTrack.id);

    // Jump into crossfade trigger window (5s before 120s end -> position 116s)
    advancePlayback(deckA, 116);

    await waitFor(() => expect(service?.getState().currentTrackId).toBe(secondTrack.id));
    expect(deckB.play).toHaveBeenCalledTimes(1);
    expect(service.getState().status).toBe('playing');
  });

  it('pre-cues the next track onto the standby deck for gapless playback', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    const deckA = createAudio();
    const deckB = createAudio();
    service = new WebPlaybackService(deckA, deckB);
    await service.initialize();

    await service.updateOptions({ gaplessEnabled: true, crossfadeEnabled: false });
    await service.playContext([firstTrack, secondTrack], firstTrack.id);

    // Advance into the 6s gapless preload window before track end
    advancePlayback(deckA, 115);
    await waitFor(() => expect(deckB.load).toHaveBeenCalled());

    deckA.dispatchEnded();
    await waitFor(() => expect(service?.getState().currentTrackId).toBe(secondTrack.id));
    expect(deckB.play).toHaveBeenCalledTimes(1);
    expect(service.getState().status).toBe('playing');
  });
});
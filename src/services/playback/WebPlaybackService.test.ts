import { deleteDB } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryTrack } from '../../types/library';
import {
  getListeningHistory,
  getTrackPlaybackStats,
  getTrackResumePosition,
  openLibraryDatabase,
  resetDatabaseConnectionForTests,
  saveTrackAndSource,
} from '../library/database';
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
let service: WebPlaybackService | undefined;
let revoke: ReturnType<typeof vi.fn>;

function createAudio(): HTMLAudioElement {
  const audio = document.createElement('audio');
  Object.defineProperty(audio, 'duration', { configurable: true, value: 120 });
  Object.defineProperty(audio, 'readyState', { configurable: true, value: 1 });
  audio.play = vi.fn(async () => {
    audio.dispatchEvent(new Event('playing'));
  });
  audio.pause = vi.fn(() => {
    audio.dispatchEvent(new Event('pause'));
  });
  audio.load = vi.fn();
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

beforeEach(async () => {
  await resetDatabaseConnectionForTests();
  await deleteDB('local-audio-library');
  await openLibraryDatabase();
  revoke = vi.fn();
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:local-audio-test'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke });
});

afterEach(async () => {
  if (service) await service.destroy();
  service = undefined;
  await resetDatabaseConnectionForTests();
  await deleteDB('local-audio-library');
});

describe('WebPlaybackService', () => {
  it('plays, pauses, seeks and advances through the current queue', async () => {
    await saveTrack(firstTrack);
    await saveTrack(secondTrack);
    service = new WebPlaybackService(createAudio());
    await service.initialize();
    await service.playContext([firstTrack, secondTrack], firstTrack.id);

    expect(service.getState().status).toBe('playing');
    expect(service.getState().currentTrackId).toBe(firstTrack.id);

    await service.seek(15_000);
    expect(service.getState().positionMs).toBe(15_000);

    await service.pause();
    expect(service.getState().status).toBe('paused');

    await service.skipToNext();
    expect(service.getState().currentTrackId).toBe(secondTrack.id);
    expect(service.getState().queueTrackIds).toEqual([firstTrack.id, secondTrack.id]);
  });

  it('records actual playback starts in local track statistics and history', async () => {
    await saveTrack(firstTrack);
    service = new WebPlaybackService(createAudio());
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);
    await new Promise((resolve) => setTimeout(resolve, 0));

    const stats = await getTrackPlaybackStats();
    const history = await getListeningHistory();
    expect(stats.get(firstTrack.id)?.playCount).toBe(1);
    expect(history[0]?.trackId).toBe(firstTrack.id);
  });

  it('reports a missing local source instead of pretending playback started', async () => {
    const { saveTrack: saveMetadataOnly } = await import('../library/database');
    await saveMetadataOnly(firstTrack);
    service = new WebPlaybackService(createAudio());
    await service.initialize();
    await service.playContext([firstTrack], firstTrack.id);

    expect(service.getState().status).toBe('error');
    expect(service.getState().error).toMatch(/source/i);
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
    expect(revoke).toHaveBeenCalledWith('blob:local-audio-test');
  });
});
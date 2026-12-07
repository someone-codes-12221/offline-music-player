import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { deleteDB } from 'idb';
import type { LibraryTrack, StoredAudioSource } from '../../types/library';
import { getStoredAudioSource, replaceAudioSourceWithBlob, resetDatabaseConnectionForTests, saveTrack, saveTrackAndSource } from '../library/database';
import { AudioSourceError, resolveLocalAudioSource, validateReselectedFile } from './localAudioSource';

const track: LibraryTrack = {
  id: 'source-track',
  uri: 'local-library://source-track',
  title: 'Source Track',
  artistIds: [],
  fingerprint: 'source-fingerprint',
  fileName: 'source-track.mp3',
  artist: 'Local Artist',
  album: 'Local Album',
  format: 'mp3',
  fileSize: 5,
  isFavourite: false,
};

const objectUrls = {
  create: vi.fn(() => 'blob:local-audio-test'),
  revoke: vi.fn(),
};

function installObjectUrlMocks() {
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: objectUrls.create,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: objectUrls.revoke,
  });
}

beforeEach(async () => {
  await resetDatabaseConnectionForTests();
  await deleteDB('local-audio-library');
  objectUrls.create.mockClear();
  objectUrls.revoke.mockClear();
  installObjectUrlMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('local playback source resolution', () => {
  it('plays the existing imported Blob snapshot and revokes its temporary URL once', async () => {
    const blob = new Blob(['audio'], { type: 'audio/mpeg' });
    const source: StoredAudioSource = {
      id: track.id,
      kind: 'blob',
      blob,
      fileName: track.fileName,
      size: blob.size,
    };
    await saveTrackAndSource(track, source);

    const resolved = await resolveLocalAudioSource(track);
    expect(resolved.url).toBe('blob:local-audio-test');
    expect(objectUrls.create).toHaveBeenCalledWith(blob);

    resolved.release();
    resolved.release();
    expect(objectUrls.revoke).toHaveBeenCalledTimes(1);
  });

  it('rechecks and requests permission before reading an original file handle', async () => {
    const file = new File(['audio'], track.fileName, { type: 'audio/mpeg' });
    const handle = {
      queryPermission: vi.fn().mockResolvedValue('prompt'),
      requestPermission: vi.fn().mockResolvedValue('granted'),
      getFile: vi.fn().mockResolvedValue(file),
    } as unknown as FileSystemFileHandle;
    const source: StoredAudioSource = {
      id: track.id,
      kind: 'handle',
      handle,
      fileName: track.fileName,
      size: file.size,
    };
    await saveTrackAndSource({ ...track, fileSize: file.size }, source);

    const resolved = await resolveLocalAudioSource({ ...track, fileSize: file.size }, true);
    expect((handle as FileSystemFileHandle & { requestPermission: ReturnType<typeof vi.fn> }).requestPermission)
      .toHaveBeenCalledWith({ mode: 'read' });
    expect(handle.getFile).toHaveBeenCalledTimes(1);
    resolved.release();
  });

  it('returns a clear permission error when the original handle stays denied', async () => {
    const handle = {
      queryPermission: vi.fn().mockResolvedValue('denied'),
      requestPermission: vi.fn().mockResolvedValue('denied'),
      getFile: vi.fn(),
    } as unknown as FileSystemFileHandle;
    await saveTrackAndSource(track, {
      id: track.id,
      kind: 'handle',
      handle,
      fileName: track.fileName,
      size: track.fileSize,
    });

    await expect(resolveLocalAudioSource(track, true)).rejects.toMatchObject({
      code: 'permission',
      message: expect.stringContaining('Grant access again'),
    });
    expect(handle.getFile).not.toHaveBeenCalled();
  });


  it('rebuilds a missing source record from one explicitly reselected local file', async () => {
    await saveTrack(track);
    const file = new File(['audio'], track.fileName, { type: 'audio/mpeg' });
    await replaceAudioSourceWithBlob(track.id, file, file.name);

    const restoredSource = await getStoredAudioSource(track.id);
    expect(restoredSource?.kind).toBe('blob');
    expect(restoredSource?.blob?.size).toBe(file.size);

    const resolved = await resolveLocalAudioSource(track);
    expect(resolved.url).toBe('blob:local-audio-test');
    resolved.release();
  });

  it('does not pretend a missing source can be played', async () => {
    await expect(resolveLocalAudioSource(track)).rejects.toBeInstanceOf(AudioSourceError);
  });

  it('requires the exact original file when the user reselects a missing source', () => {
    const correctFile = new File(['audio'], track.fileName, { type: 'audio/mpeg' });
    expect(() => validateReselectedFile(track, correctFile)).not.toThrow();

    const wrongFile = new File(['audio'], 'different.mp3', { type: 'audio/mpeg' });
    expect(() => validateReselectedFile(track, wrongFile)).toThrow(/Select the original file/);
  });
});

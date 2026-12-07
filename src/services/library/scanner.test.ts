import { deleteDB } from 'idb';
import { beforeEach, describe, expect, it } from 'vitest';
import { getArtwork, loadLibrarySnapshot, openLibraryDatabase, resetDatabaseConnectionForTests, saveFolder } from './database';
import { scanAllAvailableFolders, scanDirectoryHandle, scanEntries } from './scanner';

function makeWaveFile(name = 'soft-tone.wav'): File {
  const dataSize = 4410 * 2;
  const bytes = new Uint8Array(44 + dataSize);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) bytes[offset + index] = text.charCodeAt(index);
  };
  write(0, 'RIFF'); view.setUint32(4, 36 + dataSize, true); write(8, 'WAVE'); write(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 44100, true); view.setUint32(28, 88200, true); view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); write(36, 'data'); view.setUint32(40, dataSize, true);
  return new File([bytes], name, { type: 'audio/wav' });
}

beforeEach(async () => {
  await resetDatabaseConnectionForTests();
  await deleteDB('local-audio-library');
  await openLibraryDatabase();
});

describe('library scanning', () => {
  it('imports supported files, skips duplicates and unsupported formats, and continues after a corrupt file', async () => {
    const wav = makeWaveFile();
    const corrupt = new File(['broken'], 'broken.wav');
    const result = await scanEntries([
      { file: wav, relativePath: 'soft-tone.wav' },
      { file: wav, relativePath: 'copy-of-soft-tone.wav' },
      { file: new File(['x'], 'cover.jpg'), relativePath: 'cover.jpg' },
      { file: corrupt, relativePath: 'broken.wav' },
    ], { folderId: 'folder-test', persistBlobs: true });

    expect(result.discovered).toBe(4);
    expect(result.imported).toBe(1);
    expect(result.skipped).toBe(2);
    expect(result.failed).toBe(1);
    expect((await loadLibrarySnapshot()).tracks).toHaveLength(1);
  });

  it('stores local sidecar artwork for tracks without embedded covers', async () => {
    const cover = new File([new Uint8Array([1, 2, 3, 4])], 'cover.jpg', { type: 'image/jpeg' });
    const result = await scanEntries([
      { file: cover, relativePath: 'Album/cover.jpg' },
      { file: makeWaveFile(), relativePath: 'Album/soft-tone.wav' },
    ], { folderId: 'folder-test', persistBlobs: true });
    const track = (await loadLibrarySnapshot()).tracks[0];
    expect(result.imported).toBe(1);
    expect(track?.artworkId).toBeTruthy();
    const artwork = track?.artworkId ? await getArtwork(track.artworkId) : undefined;
    expect(artwork?.mimeType).toBe('image/jpeg');
    expect(artwork?.size).toBe(4);
  });

  it('refreshes a reselected folder without adding duplicates', async () => {
    await saveFolder({ id: 'refresh-folder', name: 'Imported Music', accessMode: 'reselect', excluded: false, addedAt: new Date().toISOString() });
    const file = makeWaveFile() as File & { webkitRelativePath: string };
    Object.defineProperty(file, 'webkitRelativePath', { value: 'Imported Music/soft-tone.wav' });

    const first = await (await import('./scanner')).scanReselectedFolder('refresh-folder', [file]);
    const second = await (await import('./scanner')).scanReselectedFolder('refresh-folder', [file]);
    expect(first.imported).toBe(1);
    expect(second.updated).toBe(1);
    expect((await loadLibrarySnapshot()).tracks).toHaveLength(1);
  });

  it('requires reselection for fallback folder imports on refresh', async () => {
    await saveFolder({ id: 'fallback-folder', name: 'My Music', accessMode: 'reselect', excluded: false, addedAt: new Date().toISOString() });
    const result = await scanAllAvailableFolders();
    expect(result.needsReselection.map((folder) => folder.id)).toContain('fallback-folder');
    expect(result.stats.discovered).toBe(0);
  });

  it('handles revoked folder permission without starting a scan', async () => {
    const deniedHandle = {
      queryPermission: async () => 'denied',
      requestPermission: async () => 'denied',
      name: 'Denied Music',
    } as unknown as FileSystemDirectoryHandle;
    const folder = { id: 'denied-folder', name: 'Denied Music', accessMode: 'handle' as const, handle: deniedHandle, excluded: false, addedAt: new Date().toISOString() };
    await saveFolder(folder);
    await expect(scanDirectoryHandle(folder)).rejects.toThrow('Folder access was not granted');
  });
});

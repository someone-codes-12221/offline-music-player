import { describe, expect, it, vi } from 'vitest';
import { pickAudioFiles, pickMusicDirectory, requestReadPermission } from './BrowserFileAccess';

describe('browser file access adapter', () => {
  it('uses an honest fallback signal when native pickers are unavailable', async () => {
    expect(await pickMusicDirectory()).toBeNull();
    expect(await pickAudioFiles()).toBeNull();
  });

  it('re-requests read access after a permission prompt', async () => {
    const handle = {
      queryPermission: vi.fn().mockResolvedValue('prompt'),
      requestPermission: vi.fn().mockResolvedValue('granted'),
    } as unknown as FileSystemDirectoryHandle;
    await expect(requestReadPermission(handle)).resolves.toBe('granted');
    expect(handle.queryPermission).toHaveBeenCalledWith({ mode: 'read' });
    expect(handle.requestPermission).toHaveBeenCalledWith({ mode: 'read' });
  });

  it('returns a denied permission without pretending access was granted', async () => {
    const handle = {
      queryPermission: vi.fn().mockResolvedValue('denied'),
      requestPermission: vi.fn().mockResolvedValue('denied'),
    } as unknown as FileSystemFileHandle;
    await expect(requestReadPermission(handle)).resolves.toBe('denied');
  });
});

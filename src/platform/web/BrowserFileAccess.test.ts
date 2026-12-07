import { describe, expect, it, vi } from 'vitest';
import { pickAudioFiles, pickMusicDirectory, requestReadPermission } from './BrowserFileAccess';

describe('browser file access adapter', () => {
  it('uses an honest fallback signal when native pickers are unavailable', async () => {
    expect(await pickMusicDirectory()).toBeNull();
    expect(await pickAudioFiles()).toBeNull();
  });

  it('re-requests read access after a permission prompt', async () => {
    const permissionApi = {
      queryPermission: vi.fn().mockResolvedValue('prompt'),
      requestPermission: vi.fn().mockResolvedValue('granted'),
    };
    const handle = permissionApi as unknown as FileSystemDirectoryHandle;
    await expect(requestReadPermission(handle)).resolves.toBe('granted');
    expect(permissionApi.queryPermission).toHaveBeenCalledWith({ mode: 'read' });
    expect(permissionApi.requestPermission).toHaveBeenCalledWith({ mode: 'read' });
  });

  it('returns a denied permission without pretending access was granted', async () => {
    const permissionApi = {
      queryPermission: vi.fn().mockResolvedValue('denied'),
      requestPermission: vi.fn().mockResolvedValue('denied'),
    };
    const handle = permissionApi as unknown as FileSystemFileHandle;
    await expect(requestReadPermission(handle)).resolves.toBe('denied');
  });
});

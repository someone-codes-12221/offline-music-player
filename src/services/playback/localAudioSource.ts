import { getStoredAudioSource } from '../library/database';
import type { LibraryTrack } from '../../types/library';
import type { ResolvedAudioSource } from './playbackTypes';
import { requestReadPermission } from '../../platform/web/BrowserFileAccess';

export type AudioSourceFailure = 'missing' | 'permission' | 'unavailable';

export class AudioSourceError extends Error {
  readonly code: AudioSourceFailure;

  constructor(code: AudioSourceFailure, message: string) {
    super(message);
    this.name = 'AudioSourceError';
    this.code = code;
  }
}

export async function resolveLocalAudioSource(
  track: LibraryTrack,
  allowPermissionPrompt = true,
): Promise<ResolvedAudioSource> {
  const source = await getStoredAudioSource(track.id);
  if (!source) {
    throw new AudioSourceError('missing', 'The original audio source is missing. Re-import this track to restore it.');
  }

  let blob: Blob;
  if (source.kind === 'blob') {
    if (!source.blob) {
      throw new AudioSourceError('missing', 'The locally stored audio copy is missing. Re-import this track to restore it.');
    }
    blob = source.blob;
  } else {
    if (!source.handle) {
      throw new AudioSourceError('missing', 'The saved file reference is no longer available. Select the original file again.');
    }

    const permissionHandle = source.handle as FileSystemFileHandle & {
      queryPermission?: (options: { mode: 'read' }) => Promise<PermissionState>;
    };

    try {
      let permission: PermissionState = permissionHandle.queryPermission
        ? await permissionHandle.queryPermission({ mode: 'read' })
        : 'denied';

      if (permission !== 'granted' && allowPermissionPrompt) {
        permission = await requestReadPermission(source.handle);
      }
      if (permission !== 'granted') {
        throw new AudioSourceError(
          'permission',
          'Access to the original file has expired. Grant access again or select the file to continue.',
        );
      }
      blob = await source.handle.getFile();
    } catch (error) {
      if (error instanceof AudioSourceError) throw error;
      throw new AudioSourceError(
        'permission',
        'The browser could not reopen this file. Select the original file again to continue.',
      );
    }
  }

  if (blob.size === 0) {
    throw new AudioSourceError('unavailable', 'This audio file is empty or unavailable.');
  }

  let url: string;
  try {
    url = URL.createObjectURL(blob);
  } catch {
    throw new AudioSourceError('unavailable', 'This browser could not create a temporary audio URL.');
  }

  let released = false;
  return {
    url,
    release() {
      if (released) return;
      released = true;
      URL.revokeObjectURL(url);
    },
  };
}

export function validateReselectedFile(track: LibraryTrack, file: File): void {
  if (file.name.toLocaleLowerCase() !== track.fileName.toLocaleLowerCase()) {
    throw new AudioSourceError(
      'unavailable',
      'Select the original file named "' + track.fileName + '". The selected file was not changed.',
    );
  }
  if (file.size === 0) {
    throw new AudioSourceError('unavailable', 'The selected audio file is empty.');
  }
  if (track.fileSize > 0 && file.size !== track.fileSize) {
    throw new AudioSourceError('unavailable', 'The selected file size does not match this library entry. Re-import the changed file instead.');
  }
}

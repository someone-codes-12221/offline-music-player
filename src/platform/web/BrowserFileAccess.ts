export interface FileSystemPickerWindow extends Window {
  showDirectoryPicker?: (options?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandle>;
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandle[]>;
}

type ReadPermissionHandle = {
  queryPermission?: (options: { mode: 'read' }) => Promise<PermissionState>;
  requestPermission?: (options: { mode: 'read' }) => Promise<PermissionState>;
};

export function supportsPersistentDirectoryPicker(): boolean {
  return typeof (window as FileSystemPickerWindow).showDirectoryPicker === 'function';
}

export function supportsPersistentFilePicker(): boolean {
  return typeof (window as FileSystemPickerWindow).showOpenFilePicker === 'function';
}

/** Returns null when the browser needs the file-input fallback. */
export async function pickMusicDirectory(): Promise<FileSystemDirectoryHandle | null> {
  const picker = (window as FileSystemPickerWindow).showDirectoryPicker;
  return picker ? picker.call(window, { mode: 'read' }) : null;
}

/** Returns null when the browser needs the file-input fallback. */
export async function pickAudioFiles(): Promise<FileSystemFileHandle[] | null> {
  const picker = (window as FileSystemPickerWindow).showOpenFilePicker;
  if (!picker) return null;
  return picker.call(window, {
    multiple: true,
    types: [{
      description: 'Supported audio',
      accept: {
        'audio/mpeg': ['.mp3'],
        'audio/flac': ['.flac'],
        'audio/wav': ['.wav'],
        'audio/mp4': ['.m4a'],
        'audio/aac': ['.aac'],
        'audio/ogg': ['.ogg', '.oga', '.opus'],
      },
    }],
  });
}

export async function requestReadPermission(handle: FileSystemDirectoryHandle | FileSystemFileHandle): Promise<PermissionState> {
  const permissionHandle = handle as unknown as ReadPermissionHandle;
  if (!permissionHandle.queryPermission || !permissionHandle.requestPermission) return 'denied';
  let permission = await permissionHandle.queryPermission({ mode: 'read' });
  if (permission !== 'granted') permission = await permissionHandle.requestPermission({ mode: 'read' });
  return permission;
}

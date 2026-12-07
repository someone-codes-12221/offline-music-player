import type { PlaybackService } from '../services/playback/PlaybackService';

export type PermissionStatus = 'unknown' | 'granted' | 'denied' | 'unsupported';

export interface LocalAudioAsset {
  id: string;
  uri: string;
  displayName: string;
  mimeType?: string;
  sizeBytes?: number;
  modifiedAt?: string;
}

export interface LocalMediaLibraryAdapter {
  getPermissionStatus(): Promise<PermissionStatus>;
  requestPermission(): Promise<PermissionStatus>;
  listAudioAssets(): Promise<LocalAudioAsset[]>;
}

export interface PlatformCapabilities {
  localMediaAccess: boolean;
  backgroundPlayback: boolean;
  mediaNotifications: boolean;
  persistentStorage: boolean;
}

export interface PlatformAdapter {
  readonly platform: 'web' | 'android' | 'ios' | 'other';
  getCapabilities(): PlatformCapabilities;
  readonly localMedia: LocalMediaLibraryAdapter;
  readonly playback: PlaybackService;
}

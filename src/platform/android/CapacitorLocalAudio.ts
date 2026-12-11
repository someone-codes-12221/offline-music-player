import { Capacitor, registerPlugin } from '@capacitor/core';
import type { LibraryFolder, LibraryTrack, ScanStats, StoredAudioSource } from '../../types/library';
import { getAudioFormat } from '../../services/library/audioFormats';
import {
  getPreferences, getTrackRecord, rebuildCollections, saveArtwork, saveTrackAndSource, updateFolderScan,
} from '../../services/library/database';

interface NativeAudioRow {
  id: string;
  mediaId: number;
  contentUri: string;
  filePath: string;
  fileName: string;
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  trackNumber?: number;
  discNumber?: number;
  year?: number;
  durationMs?: number;
  mimeType?: string;
  fileSize?: number;
  modifiedSeconds?: number;
  albumId?: number;
}

interface PickFolderResult {
  cancelled?: boolean;
  uri?: string;
  name?: string;
  relativePath?: string;
  volumeId?: string;
}

export interface PickedAndroidFolder {
  uri: string;
  name: string;
  relativePath: string;
  volumeId: string;
}

interface LocalAudioPluginInterface {
  checkAudioPermission(): Promise<{ status: 'granted' | 'denied' }>;
  requestAudioPermission(): Promise<{ status: 'granted' | 'denied' }>;
  pickMusicFolder(): Promise<PickFolderResult>;
  scanDeviceAudio(options?: { relativePath?: string; volumeId?: string }): Promise<{ tracks: NativeAudioRow[] }>;
  getAlbumArtwork(options: { albumId?: number; contentUri?: string }): Promise<{ base64?: string; mimeType?: string }>;
}

const LocalAudio = registerPlugin<LocalAudioPluginInterface>('LocalAudio');

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function pickAndroidMusicFolder(): Promise<PickedAndroidFolder | null> {
  const result = await LocalAudio.pickMusicFolder();
  if (result.cancelled || !result.uri) return null;
  return {
    uri: result.uri,
    name: result.name || 'Music Folder',
    relativePath: result.relativePath ?? '',
    volumeId: result.volumeId || 'primary',
  };
}

export async function scanAndroidMediaLibrary(
  onProgress?: (stats: ScanStats) => void,
  folder?: Pick<LibraryFolder, 'id' | 'androidRelativePath' | 'androidVolumeId' | 'name'>,
): Promise<ScanStats> {
  const stats: ScanStats = {
    discovered: 0,
    processed: 0,
    imported: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    currentFile: 'Requesting audio permission…',
    errors: [],
  };
  onProgress?.({ ...stats });

  let perm = await LocalAudio.checkAudioPermission();
  if (perm.status !== 'granted') {
    perm = await LocalAudio.requestAudioPermission();
  }
  if (perm.status !== 'granted') {
    throw new Error('Audio permission was denied. Allow Music & Audio access in Android Settings.');
  }

  stats.currentFile = folder ? `Scanning ${folder.name}…` : 'Scanning device audio…';
  onProgress?.({ ...stats });

  const scanOptions = folder
    ? {
        relativePath: folder.androidRelativePath ?? '',
        volumeId: folder.androidVolumeId ?? 'primary',
      }
    : undefined;

  const [{ tracks: rawTracks }, preferences] = await Promise.all([
    LocalAudio.scanDeviceAudio(scanOptions),
    getPreferences(),
  ]);

  stats.discovered = rawTracks.length;
  onProgress?.({ ...stats });

  const albumArtCache = new Map<number, string | undefined>();

  for (const row of rawTracks) {
    stats.currentFile = row.fileName || row.title || '';
    try {
      if (preferences.excludedTrackIds.includes(row.id)) {
        stats.skipped += 1;
        stats.processed += 1;
        continue;
      }

      const fileName = row.fileName || (row.filePath ? row.filePath.split('/').pop() ?? 'track.mp3' : 'track.mp3');
      const format = getAudioFormat(fileName);
      if (!format) {
        stats.skipped += 1;
        stats.processed += 1;
        continue;
      }

      const modifiedAt = row.modifiedSeconds ? new Date(row.modifiedSeconds * 1000).toISOString() : undefined;
      const existing = await getTrackRecord(row.id);

      let artworkId = existing?.artworkId;
      if (!artworkId && row.albumId && row.albumId > 0) {
        if (albumArtCache.has(row.albumId)) {
          artworkId = albumArtCache.get(row.albumId);
        } else {
          const artResult = await LocalAudio.getAlbumArtwork({
            albumId: row.albumId,
            contentUri: row.contentUri,
          }).catch(() => ({} as { base64?: string; mimeType?: string }));
          if (artResult.base64) {
            const artBlob = base64ToBlob(artResult.base64, artResult.mimeType || 'image/jpeg');
            artworkId = 'android-art-' + row.albumId;
            await saveArtwork({
              id: artworkId,
              blob: artBlob,
              mimeType: artBlob.type,
              size: artBlob.size,
            });
          }
          albumArtCache.set(row.albumId, artworkId);
        }
      }

      const playableUrl = row.filePath
        ? Capacitor.convertFileSrc(row.filePath)
        : row.contentUri;

      const track: LibraryTrack = {
        id: row.id,
        uri: playableUrl,
        title: row.title?.trim() || fileName.replace(/\.[^.]+$/, ''),
        artistIds: existing?.artistIds ?? [],
        albumId: existing?.albumId,
        durationMs: row.durationMs && row.durationMs > 0 ? row.durationMs : undefined,
        trackNumber: row.trackNumber,
        discNumber: row.discNumber,
        addedAt: existing?.addedAt ?? new Date().toISOString(),
        artworkUri: undefined,
        fingerprint: row.id,
        sourceKey: 'android:' + row.id,
        folderId: folder?.id ?? existing?.folderId,
        fileName,
        artist: row.artist && row.artist !== '<unknown>' ? row.artist.trim() : 'Unknown Artist',
        album: row.album && row.album !== '<unknown>' ? row.album.trim() : 'Unknown Album',
        albumArtist: row.albumArtist?.trim() || undefined,
        year: row.year,
        format,
        fileSize: row.fileSize ?? 0,
        artworkId,
        isFavourite: existing?.isFavourite ?? false,
        modifiedAt,
      };

      const source: StoredAudioSource = {
        id: row.id,
        kind: 'native',
        nativeUrl: playableUrl,
        folderId: folder?.id,
        relativePath: row.filePath || fileName,
        sourceKey: 'android:' + row.id,
        fileName,
        modifiedAt,
        size: row.fileSize ?? 0,
      };

      await saveTrackAndSource(track, source);
      if (existing) stats.updated += 1;
      else stats.imported += 1;
    } catch (error) {
      stats.failed += 1;
      stats.errors.push((row.fileName || row.id) + ': ' + (error instanceof Error ? error.message : 'Scan error'));
    }

    stats.processed += 1;
    if (stats.processed % 15 === 0 || stats.processed === rawTracks.length) {
      onProgress?.({ ...stats, errors: stats.errors.slice(-8) });
    }
  }

  await rebuildCollections();
  if (folder) {
    await updateFolderScan(folder.id, new Date().toISOString());
  }
  stats.currentFile = '';
  onProgress?.({ ...stats });
  return stats;
}

export async function scanAndroidFolders(
  folders: LibraryFolder[],
  onProgress?: (stats: ScanStats) => void,
): Promise<ScanStats> {
  const activeFolders = folders.filter((folder) => !folder.excluded && folder.accessMode === 'android');
  const combined: ScanStats = {
    discovered: 0,
    processed: 0,
    imported: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    currentFile: '',
    errors: [],
  };
  for (const folder of activeFolders) {
    try {
      const result = await scanAndroidMediaLibrary((partial) => {
        onProgress?.({
          discovered: combined.discovered + partial.discovered,
          processed: combined.processed + partial.processed,
          imported: combined.imported + partial.imported,
          updated: combined.updated + partial.updated,
          skipped: combined.skipped + partial.skipped,
          failed: combined.failed + partial.failed,
          currentFile: partial.currentFile,
          errors: [...combined.errors, ...partial.errors].slice(-8),
        });
      }, folder);
      combined.discovered += result.discovered;
      combined.processed += result.processed;
      combined.imported += result.imported;
      combined.updated += result.updated;
      combined.skipped += result.skipped;
      combined.failed += result.failed;
      combined.errors.push(...result.errors);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Folder scan failed';
      combined.failed += 1;
      combined.errors.push(`${folder.name}: ${message}`);
      await updateFolderScan(folder.id, new Date().toISOString(), message);
    }
  }
  onProgress?.({ ...combined, currentFile: '', errors: combined.errors.slice(-8) });
  return combined;
}

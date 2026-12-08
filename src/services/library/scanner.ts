import type { LibraryFolder, LibraryTrack, ScanEntry, ScanStats, StoredAudioSource } from '../../types/library';
import {
  getFolders,
  getPreferences,
  getStoredAudioSources,
  getTrackByFingerprint,
  getTrackBySource,
  getTrackRecord,
  rebuildCollections,
  saveArtwork,
  saveFolder,
  saveTrackAndSource,
  updateFolderScan,
} from './database';
import { getAudioFormat, isSupportedAudioFile } from './audioFormats';
import { extractAudioMetadata } from './metadata';
import { requestReadPermission } from '../../platform/web/BrowserFileAccess';
import { createTrackLyrics, parsePlainLyrics } from '../experience/lyrics';
import { getTrackLyrics, saveTrackLyrics } from '../experience/experienceStore';

export type ScanProgress = (stats: ScanStats) => void;

export interface DirectoryHandleWithEntries extends FileSystemDirectoryHandle {
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
}

function emptyStats(): ScanStats {
  return { discovered: 0, processed: 0, imported: 0, updated: 0, skipped: 0, failed: 0, currentFile: '', errors: [] };
}

function makeId(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return prefix + '-' + random;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}

async function digest(bytes: Uint8Array): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const copy = new Uint8Array(bytes);
    const buffer = copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength) as ArrayBuffer;
    return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)));
  }
  let hash = 2166136261;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
  return (hash >>> 0).toString(16);
}

export async function createFileFingerprint(file: File): Promise<string> {
  const edge = 64 * 1024;
  const first = new Uint8Array(await file.slice(0, edge).arrayBuffer());
  const last = new Uint8Array(await file.slice(Math.max(0, file.size - edge)).arrayBuffer());
  const sample = new Uint8Array(first.length + last.length + 8);
  sample.set(first, 0);
  sample.set(last, first.length);
  new DataView(sample.buffer).setFloat64(sample.length - 8, file.size);
  return digest(sample);
}

async function ensureBlobFits(file: Blob): Promise<void> {
  const storage = navigator.storage;
  if (!storage?.estimate) return;
  const estimate = await storage.estimate();
  if (estimate.quota && estimate.usage !== undefined && estimate.usage + file.size > estimate.quota * 0.92) {
    throw new DOMException('This file may exceed the browser storage space available. Free device storage or use a browser with folder access.', 'QuotaExceededError');
  }
}

function fileSource(
  id: string,
  entry: ScanEntry,
  folderId: string | undefined,
  persistBlob: boolean,
  sourceKey?: string,
): StoredAudioSource {
  return {
    id,
    kind: entry.handle && !persistBlob ? 'handle' : 'blob',
    blob: persistBlob || !entry.handle ? entry.file : undefined,
    handle: entry.handle && !persistBlob ? entry.handle : undefined,
    folderId,
    relativePath: entry.relativePath,
    sourceKey,
    fileName: entry.file.name,
    modifiedAt: entry.file.lastModified ? new Date(entry.file.lastModified).toISOString() : undefined,
    size: entry.file.size,
  };
}

function delayUi(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

async function storeEntry(
  entry: ScanEntry,
  folderId: string | undefined,
  persistBlob: boolean,
): Promise<'imported' | 'updated' | 'skipped'> {
  if (!isSupportedAudioFile(entry.file)) return 'skipped';

  const fingerprint = await createFileFingerprint(entry.file);
  const sourceKey = entry.sourceKey ?? (folderId ? folderId + '/' + entry.relativePath : entry.handle ? 'picked-file:' + (entry.trackId ?? fingerprint) : undefined);
  const preferences = await getPreferences();
  if (sourceKey && preferences.excludedFileKeys.includes(sourceKey)) return 'skipped';

  const previousAtSource = sourceKey ? await getTrackBySource(sourceKey) : undefined;
  const previousById = entry.trackId ? await getTrackRecord(entry.trackId) : undefined;
  const existingSource = previousAtSource ?? previousById;
  if (preferences.excludedTrackIds.includes(existingSource?.id ?? fingerprint)) return 'skipped';
  const sameContent = await getTrackByFingerprint(fingerprint);
  if (sameContent && sameContent.id !== existingSource?.id) return 'skipped';

  const existing = existingSource ?? sameContent;
  const metadata = await extractAudioMetadata(entry.file);
  if (persistBlob) await ensureBlobFits(entry.file);
  const artworkBlob = metadata.artwork ?? entry.sidecarArtwork;
  if (artworkBlob) await ensureBlobFits(artworkBlob);
  const artworkId = artworkBlob ? await digest(new Uint8Array(await artworkBlob.arrayBuffer())) : existing?.artworkId;
  if (artworkBlob && artworkId) {
    await saveArtwork({ id: artworkId, blob: artworkBlob, mimeType: artworkBlob.type || 'image/jpeg', size: artworkBlob.size });
  }

  const id = existing?.id ?? entry.trackId ?? fingerprint;
  const track: LibraryTrack = {
    id,
    uri: 'local-library://' + id,
    title: metadata.title,
    artistIds: existing?.artistIds ?? [],
    albumId: existing?.albumId,
    durationMs: metadata.durationMs,
    trackNumber: metadata.trackNumber,
    discNumber: metadata.discNumber,
    addedAt: existing?.addedAt ?? new Date().toISOString(),
    artworkUri: undefined,
    fingerprint,
    sourceKey: sourceKey ?? existing?.sourceKey,
    folderId: folderId ?? existing?.folderId,
    fileName: entry.file.name,
    artist: metadata.artist,
    album: metadata.album,
    albumArtist: metadata.albumArtist,
    genre: metadata.genre,
    year: metadata.year,
    format: getAudioFormat(entry.file.name) ?? 'mp3',
    fileSize: entry.file.size,
    bitrate: metadata.bitrate,
    sampleRate: metadata.sampleRate,
    artworkId,
    isFavourite: existing?.isFavourite ?? false,
    modifiedAt: entry.file.lastModified ? new Date(entry.file.lastModified).toISOString() : undefined,
  };
  await saveTrackAndSource(track, fileSource(id, entry, folderId, persistBlob, sourceKey));
  if (metadata.embeddedLyrics?.trim() && !(await getTrackLyrics(id))) {
    await saveTrackLyrics(createTrackLyrics(id, 'embedded', parsePlainLyrics(metadata.embeddedLyrics)));
  }
  return existing ? 'updated' : 'imported';
}

function isImageFile(fileName: string): boolean {
  return /\.(jpe?g|png|webp|avif)$/i.test(fileName);
}

function isSidecarName(fileName: string): boolean {
  return /^(cover|folder|front|album|artwork|albumart)\.(jpe?g|png|webp|avif)$/i.test(fileName);
}

function withSidecarArtwork(entries: ScanEntry[]): ScanEntry[] {
  const covers = new Map<string, Blob>();
  for (const entry of entries) {
    if (!isImageFile(entry.file.name) || !isSidecarName(entry.file.name)) continue;
    const directory = entry.relativePath.split('/').slice(0, -1).join('/').toLowerCase();
    if (!covers.has(directory)) covers.set(directory, entry.file);
  }
  return entries.map((entry) => {
    if (!isSupportedAudioFile(entry.file) || entry.sidecarArtwork) return entry;
    const directory = entry.relativePath.split('/').slice(0, -1).join('/').toLowerCase();
    return { ...entry, sidecarArtwork: covers.get(directory) };
  });
}

export async function scanEntries(
  entries: ScanEntry[],
  options: { folderId?: string; persistBlobs: boolean },
  onProgress: ScanProgress = () => undefined,
): Promise<ScanStats> {
  const stats = emptyStats();
  stats.discovered = entries.length;
  onProgress({ ...stats });
  const enrichedEntries = withSidecarArtwork(entries);

  for (const entry of enrichedEntries) {
    stats.currentFile = entry.relativePath || entry.file.name;
    try {
      const outcome = await storeEntry(entry, options.folderId, options.persistBlobs);
      if (outcome === 'imported') stats.imported += 1;
      else if (outcome === 'updated') stats.updated += 1;
      else stats.skipped += 1;
    } catch (error) {
      stats.failed += 1;
      const reason = error instanceof Error ? error.message : 'Unknown file error';
      stats.errors.push(entry.file.name + ': ' + reason);
    }
    stats.processed += 1;
    onProgress({ ...stats, errors: stats.errors.slice(-8) });
    await delayUi();
  }

  await rebuildCollections();
  stats.currentFile = '';
  onProgress({ ...stats });
  return stats;
}

export async function collectDirectoryEntries(
  directory: FileSystemDirectoryHandle,
  prefix = '',
): Promise<ScanEntry[]> {
  const entries: ScanEntry[] = [];
  const iterable = directory as DirectoryHandleWithEntries;
  for await (const [name, handle] of iterable.entries()) {
    const relativePath = prefix ? prefix + '/' + name : name;
    if (handle.kind === 'directory') {
      entries.push(...await collectDirectoryEntries(handle as FileSystemDirectoryHandle, relativePath));
    } else if (handle.kind === 'file') {
      const fileHandle = handle as FileSystemFileHandle;
      entries.push({ file: await fileHandle.getFile(), relativePath, handle: fileHandle });
    }
  }
  return entries;
}

export async function scanDirectoryHandle(
  folder: LibraryFolder,
  onProgress: ScanProgress = () => undefined,
): Promise<ScanStats> {
  if (!folder.handle) throw new Error('This browser did not retain a folder handle. Select the folder again to refresh it.');
  const handle = folder.handle;
  const permission = await requestReadPermission(handle);
  if (permission !== 'granted') throw new Error('Folder access was not granted. Re-select the folder to continue.');
  const entries = await collectDirectoryEntries(handle);
  const stats = await scanEntries(entries, { folderId: folder.id, persistBlobs: false }, onProgress);
  await updateFolderScan(folder.id, new Date().toISOString());
  return stats;
}

export async function createFolderRecord(
  name: string,
  accessMode: LibraryFolder['accessMode'],
  handle?: FileSystemDirectoryHandle,
): Promise<LibraryFolder> {
  const folder: LibraryFolder = {
    id: makeId('folder'),
    name,
    accessMode,
    handle,
    excluded: false,
    addedAt: new Date().toISOString(),
  };
  await saveFolder(folder);
  return folder;
}

export async function scanAllAvailableFolders(onProgress: ScanProgress = () => undefined): Promise<{ stats: ScanStats; needsReselection: LibraryFolder[] }> {
  const folders = (await getFolders()).filter((folder) => !folder.excluded);
  const combined = emptyStats();
  const needsReselection: LibraryFolder[] = [];
  for (const folder of folders) {
    if (folder.accessMode === 'reselect' || !folder.handle) {
      needsReselection.push(folder);
      continue;
    }
    try {
      const result = await scanDirectoryHandle(folder, (partial) => onProgress({
        ...combined,
        discovered: combined.discovered + partial.discovered,
        processed: combined.processed + partial.processed,
        imported: combined.imported + partial.imported,
        updated: combined.updated + partial.updated,
        skipped: combined.skipped + partial.skipped,
        failed: combined.failed + partial.failed,
        currentFile: partial.currentFile,
        errors: [...combined.errors, ...partial.errors].slice(-8),
      }));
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
      combined.errors.push(folder.name + ': ' + message);
      await updateFolderScan(folder.id, new Date().toISOString(), message);
    }
  }
  const individualSources = (await getStoredAudioSources()).filter(
    (source): source is StoredAudioSource & { handle: FileSystemFileHandle } => source.kind === 'handle' && !source.folderId && Boolean(source.handle),
  );
  for (const source of individualSources) {
    try {
      const handle = source.handle;
      const permission = await requestReadPermission(handle);
      if (permission !== 'granted') throw new Error('File access was not granted. Select the file again to continue.');
      const file = await handle.getFile();
      const result = await scanEntries([{ file, relativePath: source.relativePath ?? source.fileName, handle, trackId: source.id, sourceKey: source.sourceKey }], { persistBlobs: false }, onProgress);
      combined.discovered += result.discovered;
      combined.processed += result.processed;
      combined.imported += result.imported;
      combined.updated += result.updated;
      combined.skipped += result.skipped;
      combined.failed += result.failed;
      combined.errors.push(...result.errors);
    } catch (error) {
      combined.failed += 1;
      combined.errors.push(source.fileName + ': ' + (error instanceof Error ? error.message : 'File refresh failed'));
    }
  }
  onProgress({ ...combined, errors: combined.errors.slice(-8) });
  return { stats: combined, needsReselection };
}

export async function scanReselectedFolder(
  folderId: string,
  files: File[],
  onProgress: ScanProgress = () => undefined,
): Promise<ScanStats> {
  const folder = (await getFolders()).find((item) => item.id === folderId);
  if (!folder) throw new Error('The selected music folder no longer exists in the library.');
  const entries = files.map((file) => {
    const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? file.name;
    const path = relative.includes('/') ? relative.slice(relative.indexOf('/') + 1) : relative;
    return { file, relativePath: path };
  });
  const result = await scanEntries(entries, { folderId, persistBlobs: true }, onProgress);
  await updateFolderScan(folderId, new Date().toISOString());
  return result;
}

export async function importAudioFiles(
  entries: ScanEntry[],
  onProgress: ScanProgress = () => undefined,
): Promise<ScanStats> {
  const result = await scanEntries(entries, { persistBlobs: entries.some((entry) => !entry.handle) }, onProgress);
  return result;
}

export async function refreshFolderRecordsAfterScan(): Promise<void> {
  const folders = await getFolders();
  await Promise.all(folders.map((folder) => folder.excluded ? Promise.resolve() : saveFolder(folder)));
}

export function isSupportedEntry(entry: ScanEntry): boolean {
  return isSupportedAudioFile(entry.file);
}

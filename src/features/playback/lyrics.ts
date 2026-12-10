import { getFolders, getStoredAudioSource } from '../../services/library/database';

export interface LyricLine {
  readonly text: string;
  readonly timeMs?: number;
}

export interface ParsedLyrics {
  readonly synced: boolean;
  readonly lines: readonly LyricLine[];
  readonly source: 'custom' | 'sidecar' | 'embedded';
}

const CUSTOM_LYRICS_PREFIX = 'offline-music-player:lyrics:';
const TIMESTAMP_TAG_PATTERN = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG_PATTERN = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const METADATA_TAG_PATTERN = /^\[[a-zA-Z]{1,12}:[^\]]*\]$/;

const lyricsMemoryCache = new Map<string, ParsedLyrics | null>();

function toMilliseconds(minutesText: string, secondsText: string, fractionText?: string): number {
  const minutes = Number.parseInt(minutesText, 10);
  const seconds = Number.parseInt(secondsText, 10);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) return 0;

  let fractionMs = 0;
  if (fractionText) {
    const padded = fractionText.length === 1
      ? fractionText + '00'
      : fractionText.length === 2
        ? fractionText + '0'
        : fractionText.slice(0, 3);
    fractionMs = Number.parseInt(padded, 10) || 0;
  }
  return minutes * 60_000 + seconds * 1000 + fractionMs;
}

export function parseLrcText(raw: string, source: ParsedLyrics['source'] = 'embedded'): ParsedLyrics | null {
  const normalized = raw.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return null;

  let offsetMs = 0;
  const timedLines: Array<{ timeMs: number; text: string }> = [];
  const plainLines: string[] = [];

  for (const rawLine of normalized.split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const offsetMatch = trimmed.match(OFFSET_TAG_PATTERN);
    if (offsetMatch) {
      offsetMs = Number.parseInt(offsetMatch[1] ?? '0', 10) || 0;
      continue;
    }

    TIMESTAMP_TAG_PATTERN.lastIndex = 0;
    const matches = Array.from(trimmed.matchAll(TIMESTAMP_TAG_PATTERN));
    if (matches.length > 0) {
      const text = trimmed.replace(TIMESTAMP_TAG_PATTERN, '').trim();
      for (const match of matches) {
        const baseMs = toMilliseconds(match[1] ?? '0', match[2] ?? '0', match[3]);
        const timeMs = Math.max(0, baseMs - offsetMs);
        timedLines.push({ timeMs, text: text || '···' });
      }
      continue;
    }

    if (METADATA_TAG_PATTERN.test(trimmed)) continue;
    plainLines.push(trimmed);
  }

  if (timedLines.length > 0) {
    timedLines.sort((a, b) => a.timeMs - b.timeMs);
    // Drop leading/trailing filler dots if adjacent to empty lines
    return {
      synced: true,
      lines: timedLines,
      source,
    };
  }

  if (plainLines.length > 0) {
    return {
      synced: false,
      lines: plainLines.map((text) => ({ text })),
      source,
    };
  }

  return null;
}

export function findActiveLyricIndex(lines: readonly LyricLine[], positionMs: number): number {
  if (!lines.length || !Number.isFinite(positionMs)) return -1;
  const effectivePosition = positionMs + 140;
  let active = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const timeMs = lines[index]?.timeMs;
    if (typeof timeMs !== 'number') continue;
    if (timeMs <= effectivePosition) active = index;
    else break;
  }
  return active;
}

function readCustomLyrics(trackId: string): ParsedLyrics | null {
  try {
    const stored = globalThis.localStorage?.getItem(CUSTOM_LYRICS_PREFIX + trackId);
    if (!stored) return null;
    return parseLrcText(stored, 'custom');
  } catch {
    return null;
  }
}

export function saveCustomTrackLyrics(trackId: string, rawText: string): ParsedLyrics | null {
  const parsed = parseLrcText(rawText, 'custom');
  if (!parsed) return null;
  try {
    globalThis.localStorage?.setItem(CUSTOM_LYRICS_PREFIX + trackId, rawText);
  } catch {
    // Ignore storage quota errors in restricted contexts.
  }
  lyricsMemoryCache.set(trackId, parsed);
  return parsed;
}

export function clearCustomTrackLyrics(trackId: string): void {
  try {
    globalThis.localStorage?.removeItem(CUSTOM_LYRICS_PREFIX + trackId);
  } catch {
    // Ignore storage access failures.
  }
  lyricsMemoryCache.delete(trackId);
}

interface PermissionHandle {
  queryPermission?: (options: { mode: 'read' }) => Promise<PermissionState>;
}

async function readSidecarLrc(folderId: string | undefined, relativePath: string | undefined, fileName: string): Promise<ParsedLyrics | null> {
  if (!folderId) return null;
  try {
    const folders = await getFolders();
    const folder = folders.find((item) => item.id === folderId);
    const rootHandle = folder?.handle;
    if (!rootHandle) return null;

    const permissionHandle = rootHandle as unknown as PermissionHandle;
    if (typeof permissionHandle.queryPermission === 'function') {
      const state = await permissionHandle.queryPermission({ mode: 'read' });
      if (state !== 'granted') return null;
    }

    const segments = (relativePath || fileName).split('/').filter(Boolean);
    const audioFileName = segments.pop() ?? fileName;
    const baseName = audioFileName.replace(/\.[^.]+$/, '');
    const lrcName = baseName + '.lrc';

    let currentDir = rootHandle;
    for (const segment of segments) {
      currentDir = await currentDir.getDirectoryHandle(segment);
    }

    let lrcFileHandle: FileSystemFileHandle | undefined;
    try {
      lrcFileHandle = await currentDir.getFileHandle(lrcName);
    } catch {
      const lowerTarget = lrcName.toLowerCase();
      const iterable = currentDir as FileSystemDirectoryHandle & {
        entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>;
      };
      if (typeof iterable.entries === 'function') {
        for await (const [entryName, handle] of iterable.entries()) {
          if (handle.kind === 'file' && entryName.toLowerCase() === lowerTarget) {
            lrcFileHandle = handle as FileSystemFileHandle;
            break;
          }
        }
      }
    }

    if (!lrcFileHandle) return null;
    const file = await lrcFileHandle.getFile();
    return parseLrcText(await file.text(), 'sidecar');
  } catch {
    return null;
  }
}

async function readEmbeddedLyrics(blob: Blob): Promise<ParsedLyrics | null> {
  try {
    const { parseBlob, TimestampFormat } = await import('music-metadata');
    const metadata = await parseBlob(blob, { skipCovers: true });

    const lyricsTags = metadata.common.lyrics ?? [];
    for (const tag of lyricsTags) {
      if (tag.syncText?.length && tag.timeStampFormat === TimestampFormat.milliseconds) {
        const lines = tag.syncText
          .filter((entry) => typeof entry.timestamp === 'number')
          .map((entry) => ({
            timeMs: Math.max(0, entry.timestamp ?? 0),
            text: entry.text.trim() || '···',
          }))
          .sort((a, b) => a.timeMs - b.timeMs);
        if (lines.length) {
          return { synced: true, lines, source: 'embedded' };
        }
      }
      if (tag.text) {
        const parsed = parseLrcText(tag.text, 'embedded');
        if (parsed) return parsed;
      }
    }

    // Fallback check across native tag maps (e.g. Vorbis LYRICS / UNSYNCEDLYRICS, MP4 ©lyr)
    for (const nativeList of Object.values(metadata.native)) {
      for (const item of nativeList) {
        if (!/lyric|uslt|sylt|©lyr/i.test(item.id)) continue;
        if (typeof item.value === 'string') {
          const parsed = parseLrcText(item.value, 'embedded');
          if (parsed) return parsed;
        } else if (item.value && typeof item.value === 'object' && 'text' in item.value) {
          const textValue = (item.value as { text?: unknown }).text;
          if (typeof textValue === 'string') {
            const parsed = parseLrcText(textValue, 'embedded');
            if (parsed) return parsed;
          }
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function loadTrackLyrics(trackId: string): Promise<ParsedLyrics | null> {
  const custom = readCustomLyrics(trackId);
  if (custom) {
    lyricsMemoryCache.set(trackId, custom);
    return custom;
  }

  if (lyricsMemoryCache.has(trackId)) {
    return lyricsMemoryCache.get(trackId) ?? null;
  }

  try {
    const source = await getStoredAudioSource(trackId);
    if (!source) return null;

    const sidecar = await readSidecarLrc(source.folderId, source.relativePath, source.fileName);
    if (sidecar) {
      lyricsMemoryCache.set(trackId, sidecar);
      return sidecar;
    }

    let fileBlob: Blob | undefined = source.blob;
    if (!fileBlob && source.handle) {
      const permissionHandle = source.handle as unknown as PermissionHandle;
      if (typeof permissionHandle.queryPermission === 'function') {
        const state = await permissionHandle.queryPermission({ mode: 'read' });
        if (state === 'granted') fileBlob = await source.handle.getFile();
      }
    }

    if (fileBlob) {
      const embedded = await readEmbeddedLyrics(fileBlob);
      if (embedded) {
        lyricsMemoryCache.set(trackId, embedded);
        return embedded;
      }
    }
  } catch {
    return null;
  }

  lyricsMemoryCache.set(trackId, null);
  return null;
}

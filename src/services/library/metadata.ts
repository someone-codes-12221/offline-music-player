import type { MetadataResult } from '../../types/library';
import { getAudioFormat } from './audioFormats';

function cleanNamePart(value: string): string {
  return value.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseFilenameHint(fileName: string): {
  title: string;
  artist?: string;
  trackNumber?: number;
} {
  const stem = cleanNamePart(fileName.replace(/\.[^.]+$/, ''));
  if (!stem) return { title: fileName };

  // Match optional leading track index like "01 - Title" or "02. Artist - Title".
  let rest = stem;
  let trackNumber: number | undefined;
  const trackPrefixMatch = rest.match(/^(\d{1,2})\s*(?:\.|-)\s+(.+)$/);
  if (trackPrefixMatch) {
    const parsedNum = Number.parseInt(trackPrefixMatch[1] ?? '', 10);
    if (Number.isFinite(parsedNum) && parsedNum > 0 && parsedNum <= 99) {
      trackNumber = parsedNum;
      rest = trackPrefixMatch[2]?.trim() || rest;
    }
  }

  // Split "Artist - Title" only on spaced dash/em-dash so hyphenated titles like "Late_Night-Drive" stay intact.
  const artistTitleMatch = rest.match(/^(.+?)\s+(?:-|–|—)\s+(.+)$/);
  if (artistTitleMatch) {
    const artist = artistTitleMatch[1]?.trim();
    const title = artistTitleMatch[2]?.trim();
    if (artist && title) {
      return { title, artist, trackNumber };
    }
  }

  return { title: rest || fileName, trackNumber };
}

export async function extractAudioMetadata(file: File): Promise<MetadataResult> {
  const format = getAudioFormat(file.name);
  if (!format) throw new Error('Unsupported audio format');

  const { parseBlob } = await import('music-metadata');
  const metadata = await parseBlob(file, { duration: true });
  const common = metadata.common;
  const formatInfo = metadata.format;
  const preferredPicture = common.picture?.find((picture) => picture.type === 'Cover (front)') ?? common.picture?.[0];
  const pictureBytes = preferredPicture ? new Uint8Array(preferredPicture.data) : undefined;
  const pictureBuffer = pictureBytes
    ? pictureBytes.buffer.slice(pictureBytes.byteOffset, pictureBytes.byteOffset + pictureBytes.byteLength) as ArrayBuffer
    : undefined;
  const artwork = pictureBuffer
    ? new Blob([pictureBuffer], { type: preferredPicture?.format || 'image/jpeg' })
    : undefined;

  const hint = parseFilenameHint(file.name);

  return {
    title: common.title?.trim() || hint.title,
    artist: common.artist?.trim() || common.albumArtist?.trim() || hint.artist || 'Unknown Artist',
    album: common.album?.trim() || 'Unknown Album',
    albumArtist: common.albumArtist?.trim() || undefined,
    trackNumber: common.trackNumber ?? hint.trackNumber,
    discNumber: common.discNumber ?? undefined,
    genre: common.genres?.filter(Boolean).join(', ') || undefined,
    year: common.year ?? undefined,
    durationMs: Number.isFinite(formatInfo.duration) ? Math.round((formatInfo.duration ?? 0) * 1000) : undefined,
    bitrate: Number.isFinite(formatInfo.bitrate) ? Math.round(formatInfo.bitrate ?? 0) : undefined,
    sampleRate: formatInfo.sampleRate ?? undefined,
    artwork,
  };
}

export function metadataFallback(fileName: string): MetadataResult {
  const hint = parseFilenameHint(fileName);
  return {
    title: hint.title,
    artist: hint.artist || 'Unknown Artist',
    album: 'Unknown Album',
    ...(hint.trackNumber !== undefined ? { trackNumber: hint.trackNumber } : {}),
  };
}

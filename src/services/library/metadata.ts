import type { MetadataResult } from '../../types/library';
import { getAudioFormat } from './audioFormats';

function filenameTitle(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || fileName;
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

  return {
    title: common.title?.trim() || filenameTitle(file.name),
    artist: common.artist?.trim() || common.albumArtist?.trim() || 'Unknown Artist',
    album: common.album?.trim() || 'Unknown Album',
    albumArtist: common.albumArtist?.trim() || undefined,
    trackNumber: common.trackNumber ?? undefined,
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
  return {
    title: filenameTitle(fileName),
    artist: 'Unknown Artist',
    album: 'Unknown Album',
  };
}

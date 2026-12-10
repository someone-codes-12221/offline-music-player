import { describe, expect, it, vi } from 'vitest';
import { extractAudioMetadata, metadataFallback } from './metadata';

function makePcmWaveFile(name = 'ambient-demo.wav'): File {
  const samples = 4410;
  const dataSize = samples * 2;
  const bytes = new Uint8Array(44 + dataSize);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) bytes[offset + index] = text.charCodeAt(index);
  };
  write(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 44100, true);
  view.setUint32(28, 88200, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, dataSize, true);
  return new File([bytes], name, { type: 'audio/wav' });
}

describe('audio metadata extraction', () => {
  it('reads a valid local WAV and falls back when tags are absent', async () => {
    const metadata = await extractAudioMetadata(makePcmWaveFile());
    expect(metadata.title).toBe('ambient-demo');
    expect(metadata.artist).toBe('Unknown Artist');
    expect(metadata.album).toBe('Unknown Album');
    expect(metadata.durationMs).toBeGreaterThanOrEqual(90);
    expect(metadata.durationMs).toBeLessThanOrEqual(110);
  });

  it('extracts tag fields and an embedded front cover when present', async () => {
    vi.doMock('music-metadata', () => ({
      parseBlob: async () => ({
        common: {
          title: 'Tagged Song',
          artist: 'A Test Artist',
          album: 'A Test Album',
          albumArtist: 'The Album Artist',
          trackNumber: 3,
          discNumber: 1,
          genres: ['Ambient'],
          year: 2024,
          picture: [{ type: 'Cover (front)', format: 'image/png', data: new Uint8Array([1, 2, 3]) }],
        },
        format: { duration: 12.5, bitrate: 256000, sampleRate: 48000 },
      }),
    }));
    const { extractAudioMetadata: extractMocked } = await import('./metadata');
    const metadata = await extractMocked(makePcmWaveFile('tagged.wav'));
    expect(metadata.title).toBe('Tagged Song');
    expect(metadata.artist).toBe('A Test Artist');
    expect(metadata.albumArtist).toBe('The Album Artist');
    expect(metadata.trackNumber).toBe(3);
    expect(metadata.discNumber).toBe(1);
    expect(metadata.genre).toBe('Ambient');
    expect(metadata.year).toBe(2024);
    expect(metadata.durationMs).toBe(12500);
    expect(metadata.bitrate).toBe(256000);
    expect(metadata.sampleRate).toBe(48000);
    expect(metadata.artwork?.type).toBe('image/png');
    expect(metadata.artwork?.size).toBe(3);
    vi.doUnmock('music-metadata');
  });

  it('uses a clean filename fallback and parses track/artist patterns', () => {
    expect(metadataFallback('Late_Night-Drive.mp3')).toEqual({
      title: 'Late Night-Drive',
      artist: 'Unknown Artist',
      album: 'Unknown Album',
    });
    expect(metadataFallback('02. Ritviz - Aaj Na.mp3')).toEqual({
      title: 'Aaj Na',
      artist: 'Ritviz',
      album: 'Unknown Album',
      trackNumber: 2,
    });
  });

  it('rejects unsupported files instead of parsing arbitrary blobs', async () => {
    await expect(extractAudioMetadata(new File(['not audio'], 'cover.png'))).rejects.toThrow('Unsupported audio format');
  });
});

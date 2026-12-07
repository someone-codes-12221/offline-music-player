import { describe, expect, it } from 'vitest';
import { getAudioFormat, isSupportedAudioFile } from './audioFormats';

describe('audio format detection', () => {
  it.each([
    ['track.mp3', 'mp3'],
    ['album-track.FLAC', 'flac'],
    ['voice.wav', 'wav'],
    ['mix.m4a', 'm4a'],
    ['stream.aac', 'aac'],
    ['recording.ogg', 'ogg'],
  ])('recognises %s', (name, format) => {
    expect(getAudioFormat(name)).toBe(format);
    expect(isSupportedAudioFile({ name })).toBe(true);
  });

  it.each(['cover.jpg', 'notes.txt', 'movie.mp4', 'movie.mp4.exe', ''])('rejects unsupported file %s', (name) => {
    expect(getAudioFormat(name)).toBeNull();
    expect(isSupportedAudioFile({ name })).toBe(false);
  });
});

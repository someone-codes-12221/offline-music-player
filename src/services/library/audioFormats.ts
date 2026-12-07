import type { AudioFormat } from '../../types/library';

const EXTENSIONS: Record<AudioFormat, readonly string[]> = {
  mp3: ['.mp3'],
  flac: ['.flac'],
  wav: ['.wav'],
  m4a: ['.m4a'],
  aac: ['.aac', '.adts'],
  ogg: ['.ogg', '.oga', '.opus'],
};

const FORMATS = Object.keys(EXTENSIONS) as AudioFormat[];

export function getAudioFormat(fileName: string): AudioFormat | null {
  const lowerName = fileName.toLowerCase();
  return FORMATS.find((format) => EXTENSIONS[format].some((extension) => lowerName.endsWith(extension))) ?? null;
}

export function isSupportedAudioFile(file: Pick<File, 'name'>): boolean {
  return getAudioFormat(file.name) !== null;
}

export const SUPPORTED_AUDIO_ACCEPT = FORMATS.flatMap((format) => EXTENSIONS[format]).join(',');

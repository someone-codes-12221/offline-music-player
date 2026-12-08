import { describe, expect, it } from 'vitest';
import {
  activeLyricIndex,
  createTrackLyrics,
  parseLrc,
  parseLyricsFile,
  parsePlainLyrics,
} from './lyrics';

describe('local lyrics parsing', () => {
  it('reads LRC metadata, offsets and stable timestamp order', () => {
    const parsed = parseLrc([
      '[ti: Night Signal]',
      '[ar: North Window]',
      '[al: Long Way Home]',
      '[by: Anuj]',
      '[offset:100]',
      '[00:12.50]Second line',
      '[00:03.00]First line',
      '[00:12.50]Second line, same time',
    ].join('\n'));

    expect(parsed.synced).toBe(true);
    expect(parsed.metadata).toEqual({ title: 'Night Signal', artist: 'North Window', album: 'Long Way Home', by: 'Anuj' });
    expect(parsed.lines.map((line) => [line.timeMs, line.text])).toEqual([
      [3100, 'First line'],
      [12600, 'Second line'],
      [12600, 'Second line, same time'],
    ]);
  });

  it('expands multiple timestamps into separate ordered lines', () => {
    const parsed = parseLrc('[00:01.20][00:05.40][00:09.00]A repeated phrase');
    expect(parsed.lines).toEqual([
      { timeMs: 1200, text: 'A repeated phrase' },
      { timeMs: 5400, text: 'A repeated phrase' },
      { timeMs: 9000, text: 'A repeated phrase' },
    ]);
  });

  it('retains invalid and untimed lines, and supports a blank timed line', () => {
    const parsed = parseLrc([
      '[00:99.00]Invalid time',
      '[00:02.00]',
      'An untimed note',
      '',
    ].join('\n'));

    expect(parsed.invalidTimestamps).toBe(1);
    expect(parsed.lines).toEqual([
      { timeMs: 2000, text: '' },
      { timeMs: null, text: 'Invalid time' },
      { timeMs: null, text: 'An untimed note' },
      { timeMs: null, text: '' },
    ]);
  });

  it('keeps plain text explicitly unsynchronised and preserves blank lines', () => {
    const parsed = parsePlainLyrics('First line\n\nThird line');
    expect(parsed.synced).toBe(false);
    expect(parsed.lines).toEqual([
      { timeMs: null, text: 'First line' },
      { timeMs: null, text: '' },
      { timeMs: null, text: 'Third line' },
    ]);
    expect(parseLyricsFile('Hello', 'words.TXT').synced).toBe(false);
  });

  it('selects the line active at the current playback position after a seek', () => {
    const lines = parseLrc('[00:02.00]One\n[00:07.50]Two\n[00:12.00]Three').lines;
    expect(activeLyricIndex(lines, 0)).toBe(-1);
    expect(activeLyricIndex(lines, 7500)).toBe(1);
    expect(activeLyricIndex(lines, 13_000)).toBe(2);
    expect(activeLyricIndex(lines, 3000)).toBe(0);
  });

  it('stores the original lyrics text with its track association', () => {
    const raw = '[00:01.00]A line\n[00:02.00]Another line';
    const record = createTrackLyrics('track-lyric', 'lrc', parseLrc(raw), raw);
    expect(record.trackId).toBe('track-lyric');
    expect(record.source).toBe('lrc');
    expect(record.rawText).toBe(raw);
    expect(record.synced).toBe(true);
  });
});

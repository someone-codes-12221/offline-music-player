import type { LyricsLine, TrackLyricsRecord } from '../../types/experience';

export interface ParsedLyrics {
  lines: LyricsLine[];
  synced: boolean;
  metadata: TrackLyricsRecord['metadata'];
  invalidTimestamps: number;
}

function timestampToMs(minutes: string, seconds: string, fraction?: string): number | null {
  const minuteValue = Number(minutes);
  const secondValue = Number(seconds);
  if (!Number.isInteger(minuteValue) || minuteValue < 0 || !Number.isInteger(secondValue) || secondValue < 0 || secondValue >= 60) {
    return null;
  }
  const fractionValue = fraction ? Number('0.' + fraction) * 1000 : 0;
  if (fraction && !/^\d{1,3}$/.test(fraction)) return null;
  return minuteValue * 60_000 + secondValue * 1000 + Math.round(fractionValue);
}

export function parseLrc(content: string): ParsedLyrics {
  const source = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const metadata: ParsedLyrics['metadata'] = {};
  const timed: Array<{ line: LyricsLine; order: number }> = [];
  const untimed: Array<{ line: LyricsLine; order: number }> = [];
  let offsetMs = 0;
  let invalidTimestamps = 0;
  let order = 0;

  for (const rawLine of source.split('\n')) {
    const meta = rawLine.match(/^\s*\[(ar|ti|al|by):\s*(.*?)\]\s*$/i);
    if (meta) {
      const value = meta[2]?.trim();
      const key = meta[1]?.toLowerCase();
      if (value && key === 'ar') metadata.artist = value;
      else if (value && key === 'ti') metadata.title = value;
      else if (value && key === 'al') metadata.album = value;
      else if (value && key === 'by') metadata.by = value;
      continue;
    }
    const offset = rawLine.match(/^\s*\[offset:\s*(-?\d+)\]\s*$/i);
    if (offset) {
      offsetMs = Number(offset[1]) || 0;
      continue;
    }

    const matches = [...rawLine.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (matches.length > 0 && rawLine.trimStart().startsWith('[')) {
      const text = rawLine.replace(/^\s*(?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*)+/, '');
      for (const match of matches) {
        const time = timestampToMs(match[1] ?? '', match[2] ?? '', match[3]);
        if (time === null) {
          invalidTimestamps += 1;
          untimed.push({ line: { timeMs: null, text }, order: order++ });
        } else {
          timed.push({ line: { timeMs: Math.max(0, time + offsetMs), text }, order: order++ });
        }
      }
      continue;
    }

    if (/^\s*\[[a-z]+:.*\]\s*$/i.test(rawLine)) continue;
    if (rawLine.length > 0) untimed.push({ line: { timeMs: null, text: rawLine }, order: order++ });
  }

  timed.sort((a, b) => (a.line.timeMs ?? 0) - (b.line.timeMs ?? 0) || a.order - b.order);
  return {
    lines: [...timed, ...untimed].map((entry) => entry.line),
    synced: timed.length > 0,
    metadata,
    invalidTimestamps,
  };
}

export function parsePlainLyrics(content: string): ParsedLyrics {
  return {
    lines: content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').map((text) => ({ timeMs: null, text })),
    synced: false,
    metadata: {},
    invalidTimestamps: 0,
  };
}

export function parseLyricsFile(content: string, fileName: string): ParsedLyrics {
  return /\.lrc$/i.test(fileName) ? parseLrc(content) : parsePlainLyrics(content);
}

export function activeLyricIndex(lines: LyricsLine[], positionMs: number): number {
  let active = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const time = lines[index]?.timeMs;
    if (time === null || time === undefined) continue;
    if (time <= positionMs) active = index;
    else break;
  }
  return active;
}

export function createTrackLyrics(
  trackId: string,
  source: TrackLyricsRecord['source'],
  parsed: ParsedLyrics,
  rawText = parsed.lines.map((line) => line.text).join('\n'),
): TrackLyricsRecord {
  return {
    trackId,
    source,
    synced: parsed.synced,
    lines: parsed.lines,
    rawText,
    metadata: parsed.metadata,
    updatedAt: new Date().toISOString(),
  };
}

import { describe, expect, it } from 'vitest';
import { moveQueueItem, smartShuffle, shuffleUpcoming } from './queue';

describe('playback queue algorithms', () => {
  it('shuffles without losing or duplicating tracks', () => {
    const result = shuffleUpcoming(['a', 'b', 'c', 'd'], () => 0.2);
    expect(result).toHaveLength(4);
    expect(new Set(result)).toEqual(new Set(['a', 'b', 'c', 'd']));
  });

  it('avoids putting the immediately previous track first', () => {
    const result = shuffleUpcoming(['last', 'next', 'later'], () => 0, 'last');
    expect(result[0]).not.toBe('last');
  });

  it('prioritises tracks with lighter listening history in smart shuffle', () => {
    const stats = new Map([
      ['often', { playCount: 80, lastPlayedAt: new Date().toISOString() }],
      ['unheard', { playCount: 0 }],
    ]);
    const result = smartShuffle(['often', 'unheard'], stats, () => 0.5);
    expect(result[0]).toBe('unheard');
  });

  it('moves an upcoming track to a new queue position', () => {
    expect(moveQueueItem(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
  });
});
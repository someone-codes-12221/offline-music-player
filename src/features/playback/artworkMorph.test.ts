import { describe, expect, it } from 'vitest';
import { calculateFlipTransform } from './artworkMorph';

describe('calculateFlipTransform', () => {
  it('uses the measured position and size of both artwork elements', () => {
    const result = calculateFlipTransform(
      { left: 12, top: 640, width: 42, height: 42 },
      { left: 88, top: 330, width: 350, height: 350 },
    );

    expect(result.scaleX).toBeCloseTo(350 / 42);
    expect(result.scaleY).toBeCloseTo(350 / 42);
    expect(result.from).toBe('translate(0px, 0px) scale(1, 1)');
    expect(result.to).toBe('translate(76px, -310px) scale(8.333, 8.333)');
  });

  it('supports a destination with a different aspect ratio without using screen constants', () => {
    const result = calculateFlipTransform(
      { left: 8, top: 500, width: 40, height: 40 },
      { left: 24, top: 120, width: 280, height: 320 },
    );

    expect(result.scaleX).toBe(7);
    expect(result.scaleY).toBe(8);
    expect(result.to).toBe('translate(16px, -380px) scale(7, 8)');
  });
});

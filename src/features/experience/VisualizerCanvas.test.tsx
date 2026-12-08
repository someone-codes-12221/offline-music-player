import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_VISUALIZER_SETTINGS, type VisualizerStyle } from '../../types/experience';
import { VisualizerCanvas } from './VisualizerCanvas';

const styles: VisualizerStyle[] = [
  'spectrum-bars',
  'waveform',
  'oscilloscope',
  'radial',
  'particles',
  'fluid',
  'album-reactive',
];

function createCanvasContext() {
  const calls = new Map<string, ReturnType<typeof vi.fn>>();
  const gradient = { addColorStop: vi.fn() };
  const context = new Proxy({
    createRadialGradient: vi.fn(() => gradient),
  }, {
    get(target, property) {
      if (property in target) return target[property as keyof typeof target];
      if (typeof property !== 'string') return undefined;
      if (!calls.has(property)) calls.set(property, vi.fn());
      return calls.get(property);
    },
    set(target, property, value) {
      Reflect.set(target, property, value);
      return true;
    },
  });
  return { context: context as unknown as CanvasRenderingContext2D, calls, gradient };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('VisualizerCanvas', () => {
  it.each(styles)('draws the %s mode from real analyser buffers', (style) => {
    const { context, calls } = createCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 320, height: 180, top: 0, right: 320, bottom: 180, left: 0,
      toJSON: () => ({}),
    } as DOMRect);

    const analyser = {
      frequencyBinCount: 16,
      fftSize: 32,
      getByteFrequencyData: vi.fn((data: Uint8Array) => data.fill(72)),
      getByteTimeDomainData: vi.fn((data: Uint8Array) => data.fill(128)),
    } as unknown as AnalyserNode;

    const { getByLabelText } = render(
      <VisualizerCanvas
        analyser={analyser}
        style={style}
        settings={DEFAULT_VISUALIZER_SETTINGS}
        playing={false}
      />,
    );

    expect(getByLabelText(style + ' real-time audio visualizer')).toBeInTheDocument();
    expect(analyser.getByteFrequencyData).toHaveBeenCalledTimes(1);
    expect(analyser.getByteTimeDomainData).toHaveBeenCalledTimes(1);

    if (style === 'spectrum-bars') expect(calls.get('roundRect')).toBeDefined();
    if (style === 'waveform' || style === 'oscilloscope' || style === 'fluid') {
      expect(calls.get('lineTo')).toBeDefined();
    }
    if (style === 'radial' || style === 'particles') expect(calls.get('arc')).toBeDefined();
  });

  it('does not manufacture audio data when the analyser is unavailable', () => {
    const { context, calls } = createCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 320, height: 180, top: 0, right: 320, bottom: 180, left: 0,
      toJSON: () => ({}),
    } as DOMRect);

    render(
      <VisualizerCanvas
        analyser={null}
        style="spectrum-bars"
        settings={DEFAULT_VISUALIZER_SETTINGS}
        playing
      />,
    );

    expect(calls.get('roundRect')).toBeUndefined();
  });
});

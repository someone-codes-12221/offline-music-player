import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { ArtworkProgressCanvas } from './ArtworkProgressCanvas';

type DrawPoint = { x: number; y: number };

class MockResizeObserver {
  static instances: MockResizeObserver[] = [];
  readonly observe = vi.fn();
  readonly disconnect = vi.fn();

  constructor(private readonly callback: ResizeObserverCallback) {
    MockResizeObserver.instances.push(this);
  }

  trigger(): void {
    this.callback([], this as unknown as ResizeObserver);
  }
}

let bounds: DOMRect;
let activePath: DrawPoint[];
let drawnPaths: DrawPoint[][];
let context: CanvasRenderingContext2D;

beforeEach(() => {
  bounds = {
    width: 360,
    height: 360,
    top: 0,
    right: 360,
    bottom: 360,
    left: 0,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect;
  activePath = [];
  drawnPaths = [];
  MockResizeObserver.instances = [];

  context = {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(() => { activePath = []; }),
    moveTo: vi.fn((x: number, y: number) => { activePath.push({ x, y }); }),
    lineTo: vi.fn((x: number, y: number) => { activePath.push({ x, y }); }),
    stroke: vi.fn(() => { drawnPaths.push([...activePath]); }),
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    strokeStyle: '',
    shadowColor: '',
    shadowBlur: 0,
  } as unknown as CanvasRenderingContext2D;

  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: vi.fn(() => context),
  });
  Object.defineProperty(HTMLCanvasElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => bounds,
  });
  vi.stubGlobal('ResizeObserver', MockResizeObserver);
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ArtworkProgressCanvas', () => {
  it('draws the background track but no active stroke at zero progress', () => {
    const { container } = render(<ArtworkProgressCanvas progress={0} />);
    const canvas = container.querySelector('canvas');

    expect(canvas).toHaveAttribute('data-progress', '0');
    expect(canvas).toHaveAttribute('aria-hidden', 'true');
    expect(drawnPaths).toHaveLength(1);
    expect(drawnPaths[0]![0]!).toEqual({ x: 20, y: 20 });
    expect(drawnPaths[0]![drawnPaths[0]!.length - 1]!).toEqual({ x: 340, y: 20 });
  });

  it('draws the complete active path at 100 percent', () => {
    render(<ArtworkProgressCanvas progress={1} />);

    expect(drawnPaths).toHaveLength(2);
    expect(drawnPaths[1]![0]!).toEqual({ x: 20, y: 20 });
    expect(drawnPaths[1]![drawnPaths[1]!.length - 1]!).toEqual({ x: 340, y: 20 });
  });

  it('redraws with the new supplied progress and keeps the active path on the sampled geometry', () => {
    const { container, rerender } = render(<ArtworkProgressCanvas progress={0.25} />);
    expect(container.querySelector('canvas')).toHaveAttribute('data-progress', '0.25');
    expect(drawnPaths).toHaveLength(2);

    rerender(<ArtworkProgressCanvas progress={0.6} />);
    expect(container.querySelector('canvas')).toHaveAttribute('data-progress', '0.6');
    expect(drawnPaths).toHaveLength(4);
    expect(drawnPaths[3]![drawnPaths[3]!.length - 1]!.x).toBeGreaterThan(20);
  });

  it('uses CSS bounds and device pixel ratio for its backing-store size and redraws on resize', () => {
    bounds = { ...bounds, width: 300, height: 200, right: 300, bottom: 200 };
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 });

    const { container } = render(<ArtworkProgressCanvas progress={0.5} />);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;

    expect(canvas.width).toBe(600);
    expect(canvas.height).toBe(400);
    expect(context.setTransform).toHaveBeenCalledWith(
      2 * (200 / 360), 0, 0, 2 * (200 / 360),
      2 * ((300 - 360 * (200 / 360)) / 2),
      0,
    );

    const clearCount = vi.mocked(context.clearRect).mock.calls.length;
    MockResizeObserver.instances[0]!.trigger();
    expect(vi.mocked(context.clearRect).mock.calls.length).toBe(clearCount + 1);
    expect(canvas.width).toBe(600);
    expect(canvas.height).toBe(400);
  });

  it('disconnects its ResizeObserver on unmount', () => {
    const { unmount } = render(<ArtworkProgressCanvas progress={0.4} />);
    const observer = MockResizeObserver.instances[0]!;

    expect(observer.observe).toHaveBeenCalledOnce();
    unmount();
    expect(observer.disconnect).toHaveBeenCalledOnce();
  });
});

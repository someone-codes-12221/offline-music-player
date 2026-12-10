interface ArtworkRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ArtworkVisual {
  border: string;
  borderTopLeftRadius: string;
  boxShadow: string;
  backgroundColor: string;
  objectFit: string;
  clipPathData?: string;
}

interface ArtworkTarget {
  element: HTMLElement;
  rect: ArtworkRect;
  visual: ArtworkVisual;
}

interface ArtworkSource extends ArtworkTarget {
  src?: string;
  fallbackIcon?: SVGSVGElement;
  naturalWidth: number;
  naturalHeight: number;
}

interface TextSnapshot {
  element: HTMLElement;
  text: string;
  rect: ArtworkRect;
  fontFamily: string;
  fontSize: string;
  fontWeight: string;
  letterSpacing: string;
  lineHeight: string;
  color: string;
  whiteSpace: string;
  webkitLineClamp: string;
  webkitBoxOrient: string;
  display: string;
}

interface TextMorphPair {
  from: TextSnapshot;
  to: TextSnapshot;
}

interface ControlSnapshot {
  element: HTMLElement;
  rect: ArtworkRect;
  backgroundColor: string;
  color: string;
  boxShadow: string;
  borderRadius: string;
  icon?: SVGSVGElement;
  iconSize: number;
}

interface ControlMorphPair {
  from: ControlSnapshot;
  to: ControlSnapshot;
}

interface ProgressSnapshot {
  element: HTMLElement;
  rect: ArtworkRect;
  progress: number;
  fillColor: string;
  trackColor: string;
}

interface ProgressMorphPair {
  from: ProgressSnapshot;
  to: ProgressSnapshot;
}

interface ContainerSnapshot {
  element: HTMLElement;
  rect: ArtworkRect;
  backgroundColor: string;
  border: string;
  borderRadius: string;
  boxShadow: string;
}

interface ContainerMorphPair {
  from: ContainerSnapshot;
  to: ContainerSnapshot;
}

interface PendingOpen {
  trackId: string;
  source: ArtworkSource;
  title?: TextSnapshot;
  artist?: TextSnapshot;
  playButton?: ControlSnapshot;
  progressBar?: ProgressSnapshot;
  container?: ContainerSnapshot;
  version: number;
}

interface ActiveTransition {
  token: number;
  direction: 'open' | 'close';
  overlays: HTMLElement[];
  clipFrame: HTMLDivElement;
  clipPathFrame: number | null;
  animations: Animation[];
  restoreVisibility: Array<() => void>;
  resizeHandler: () => void;
  onClose?: () => void;
}

export interface MorphCurve {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

const MORPH_DURATION = 760;
const MORPH_EASING_X1 = 0.36;
const MORPH_EASING_Y1 = 0.08;
const MORPH_EASING_X2 = 0.2;
const MORPH_EASING_Y2 = 1;
const DEFAULT_MORPH_CURVE: MorphCurve = {
  x1: MORPH_EASING_X1,
  y1: MORPH_EASING_Y1,
  x2: MORPH_EASING_X2,
  y2: MORPH_EASING_Y2,
};
export const SWIPE_MORPH_CURVE: MorphCurve = {
  x1: 0.16,
  y1: 1,
  x2: 0.3,
  y2: 1,
};

function formatCurve(curve: MorphCurve): string {
  return `cubic-bezier(${curve.x1}, ${curve.y1}, ${curve.x2}, ${curve.y2})`;
}
const PATH_NUMBER_PATTERN = /[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi;
const PATH_TOKEN_PATTERN = /([a-zA-Z])|([-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?)/g;
const SUPPORTING_UI_SELECTOR = [
  '.now-playing-header',
  '.np-playing-track__copy > span',
  '.np-playing-track__album',
  '.np-playing-track .playback-favourite',
  '.np-playing-timeline > div',
  '.np-playing-controls > *:not(.playback-main-control)',
  '.now-playing-utility-actions',
  '.np-album-view .np-album-hero__copy',
  '.np-album-view .np-tracklist-heading',
  '.np-album-view .np-tracklist',
  '.np-album-view .np-album-controls',
  '.np-album-view .np-album-footer-actions',
  '.np-lyrics-header__actions',
  '.np-lyrics-sync-pill',
  '.np-lyrics-scroll',
  '.np-lyrics-controls__buttons > *:not(.playback-main-control)',
].join(', ');

let pendingOpen: PendingOpen | null = null;
let pendingVersion = 0;
let activeAttemptVersion: number | null = null;
let activeTransition: ActiveTransition | null = null;
let transitionToken = 0;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function formatNumber(value: number): string {
  return String(Number(value.toFixed(3)));
}

function readRect(element: Element): ArtworkRect | null {
  const rect = element.getBoundingClientRect();
  if (!Number.isFinite(rect.width) || !Number.isFinite(rect.height) || rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function readObjectFit(surface: HTMLElement): string {
  const image = surface.querySelector('img');
  if (image) return window.getComputedStyle(image).objectFit || 'cover';
  return 'cover';
}

function readClipPath(element: HTMLElement): string | undefined {
  return element.querySelector<SVGPathElement>('.np-playing-artwork-defs path')?.getAttribute('d') ?? undefined;
}

function captureTarget(element: HTMLElement, surface: HTMLElement): ArtworkTarget | null {
  const rect = readRect(element);
  if (!rect || !element.isConnected || !surface.isConnected) return null;
  const style = window.getComputedStyle(surface);
  return {
    element,
    rect,
    visual: {
      border: style.border,
      borderTopLeftRadius: style.borderTopLeftRadius || style.borderRadius,
      boxShadow: style.boxShadow,
      backgroundColor: style.backgroundColor,
      objectFit: readObjectFit(surface),
      clipPathData: readClipPath(element),
    },
  };
}

function captureSource(element: HTMLElement, surface: HTMLElement): ArtworkSource | null {
  const target = captureTarget(element, surface);
  if (!target) return null;

  const image = surface.querySelector<HTMLImageElement>('img');
  if (image && image.src && image.naturalWidth > 0 && image.naturalHeight > 0) {
    return {
      ...target,
      src: image.currentSrc || image.src,
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
      visual: { ...target.visual, objectFit: window.getComputedStyle(image).objectFit || target.visual.objectFit },
    };
  }

  const icon = surface.querySelector<SVGSVGElement>('svg');
  if (!icon) return null;
  const fallbackIcon = icon.cloneNode(true) as SVGSVGElement;
  return {
    ...target,
    fallbackIcon,
    naturalWidth: target.rect.width,
    naturalHeight: target.rect.height,
  };
}

function captureText(element: HTMLElement | null): TextSnapshot | undefined {
  if (!element || !element.isConnected) return undefined;
  const text = element.textContent?.trim();
  const rect = readRect(element);
  if (!text || !rect) return undefined;
  const style = window.getComputedStyle(element);
  return {
    element,
    text,
    rect,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    letterSpacing: style.letterSpacing,
    lineHeight: style.lineHeight,
    color: style.color,
    whiteSpace: style.whiteSpace,
    webkitLineClamp: style.getPropertyValue('-webkit-line-clamp'),
    webkitBoxOrient: style.getPropertyValue('-webkit-box-orient'),
    display: style.display,
  };
}

function captureControl(element: HTMLElement | null): ControlSnapshot | undefined {
  if (!element || !element.isConnected) return undefined;
  const rect = readRect(element);
  if (!rect) return undefined;
  const style = window.getComputedStyle(element);
  const svg = element.querySelector<SVGSVGElement>('svg');
  const attrWidth = svg ? Number.parseFloat(svg.getAttribute('width') ?? '') : Number.NaN;
  const svgRect = svg ? readRect(svg) : null;
  return {
    element,
    rect,
    backgroundColor: style.backgroundColor,
    color: style.color,
    boxShadow: style.boxShadow,
    borderRadius: style.borderRadius || '50%',
    icon: svg ? (svg.cloneNode(true) as SVGSVGElement) : undefined,
    iconSize: Number.isFinite(attrWidth) && attrWidth > 0 ? attrWidth : (svgRect?.width ?? 20),
  };
}

function resolveColorFromComputed(element: HTMLElement, cssValue: string, fallback: string): string {
  const probe = document.createElement('span');
  probe.style.color = cssValue;
  probe.style.display = 'none';
  element.appendChild(probe);
  const resolved = window.getComputedStyle(probe).color;
  probe.remove();
  return resolved || fallback;
}

function captureMiniProgress(element: HTMLElement | null): ProgressSnapshot | undefined {
  if (!element || !element.isConnected) return undefined;
  const rect = readRect(element);
  if (!rect) return undefined;
  const fill = element.querySelector<HTMLElement>('span');
  const style = window.getComputedStyle(element);
  const fillStyle = fill ? window.getComputedStyle(fill) : null;
  const widthPercent = Number.parseFloat(fill?.style.width ?? '0');
  return {
    element,
    rect,
    progress: Number.isFinite(widthPercent) ? Math.min(100, Math.max(0, widthPercent)) : 0,
    fillColor: fillStyle?.backgroundColor || resolveColorFromComputed(element, 'var(--player-artwork-accent, var(--color-accent))', 'rgb(212, 161, 125)'),
    trackColor: style.backgroundColor || 'rgba(226, 235, 229, 0.14)',
  };
}

function captureContainer(element: HTMLElement | null): ContainerSnapshot | undefined {
  if (!element || !element.isConnected) return undefined;
  const rect = readRect(element);
  if (!rect) return undefined;
  const style = window.getComputedStyle(element);
  return {
    element,
    rect,
    backgroundColor: style.backgroundColor,
    border: style.border,
    borderRadius: style.borderRadius || '0px',
    boxShadow: style.boxShadow,
  };
}

function captureTimelineProgress(input: HTMLInputElement | null): ProgressSnapshot | undefined {
  if (!input || !input.isConnected) return undefined;
  const rect = readRect(input);
  if (!rect) return undefined;
  const max = Number.parseFloat(input.max) || 1;
  const value = Number.parseFloat(input.value) || 0;
  const progress = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const trackHeight = 5;
  return {
    element: input,
    rect: {
      left: rect.left,
      top: rect.top + (rect.height - trackHeight) / 2,
      width: rect.width,
      height: trackHeight,
    },
    progress,
    fillColor: resolveColorFromComputed(input, 'var(--player-artwork-accent, var(--color-accent))', 'rgb(212, 161, 125)'),
    trackColor: resolveColorFromComputed(input, 'var(--color-border-strong)', 'rgba(226, 235, 229, 0.18)'),
  };
}

function hideElement(element: HTMLElement): () => void {
  const previous = element.style.visibility;
  element.style.visibility = 'hidden';
  return () => {
    if (element.isConnected) element.style.visibility = previous;
  };
}

function cleanupTransition(current: ActiveTransition): void {
  if (activeTransition !== current) return;
  activeTransition = null;
  if (current.clipPathFrame !== null) {
    window.cancelAnimationFrame(current.clipPathFrame);
    current.clipPathFrame = null;
  }
  current.animations.forEach((animation) => animation.cancel());
  window.removeEventListener('resize', current.resizeHandler);
  current.restoreVisibility.forEach((restore) => restore());
  current.overlays.forEach((element) => element.remove());
}

function cancelActiveTransition(): void {
  const current = activeTransition;
  if (current) cleanupTransition(current);
}

/**
 * Returns viewport-space geometry for the travelling artwork.
 * Animating the actual rectangle makes its upward movement and two-axis growth
 * explicit, instead of relying on a transform that can make the artwork appear
 * to travel as a thumbnail-sized rectangle before the final scale is apparent.
 */
export function calculateArtworkGeometry(from: ArtworkRect, to: ArtworkRect): {
  from: { left: string; top: string; width: string; height: string };
  to: { left: string; top: string; width: string; height: string };
} {
  const frame = (rect: ArtworkRect) => ({
    left: formatNumber(rect.left) + 'px',
    top: formatNumber(rect.top) + 'px',
    width: formatNumber(rect.width) + 'px',
    height: formatNumber(rect.height) + 'px',
  });
  return { from: frame(from), to: frame(to) };
}

function parseRadius(value: string, width: number, height: number): { x: number; y: number } {
  const parts = value.trim().split(/\s+/);
  const read = (part: string | undefined, size: number) => {
    if (!part) return 0;
    const number = Number.parseFloat(part);
    if (!Number.isFinite(number)) return 0;
    return part.endsWith('%') ? number * size / 100 : number;
  };
  return {
    x: Math.max(0, read(parts[0], width)),
    y: Math.max(0, read(parts[1] || parts[0], height)),
  };
}

export function roundedSquarePath(width: number, height: number, radiusX: number, radiusY: number): string {
  const rx = Math.min(Math.max(radiusX, 0), width / 2);
  const ry = Math.min(Math.max(radiusY, 0), height / 2);
  const k = 0.5522847498;
  const n = formatNumber;
  return [
    'M ' + n(rx) + ' 0',
    'H ' + n(width - rx),
    'C ' + n(width - rx * (1 - k)) + ' 0 ' + n(width) + ' ' + n(ry * (1 - k)) + ' ' + n(width) + ' ' + n(ry),
    'V ' + n(height - ry),
    'C ' + n(width) + ' ' + n(height - ry * (1 - k)) + ' ' + n(width - rx * (1 - k)) + ' ' + n(height) + ' ' + n(width / 2) + ' ' + n(height),
    'C ' + n(width / 2) + ' ' + n(height) + ' ' + n(rx * (1 - k)) + ' ' + n(height) + ' 0 ' + n(height - ry),
    'C 0 ' + n(ry) + ' 0 0 ' + n(rx) + ' 0',
    'Z',
  ].join(' ');
}

/**
 * Builds a rounded-square clip path in objectBoundingBox coordinates.
 * Keeping every point between 0 and 1 means the same shape scales with the
 * travelling element instead of being tied to its original FLIP dimensions.
 */
export function normalizedRoundedSquarePath(
  width: number,
  height: number,
  radiusX: number,
  radiusY: number,
): string {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 1;
  return roundedSquarePath(1, 1, radiusX / safeWidth, radiusY / safeHeight);
}

export function expandedDestinationPath(pathData: string, width: number, height: number): string | null {
  const values = pathData.match(/[-+]?(?:\d*\.?\d+)/g)?.map(Number);
  if (!values || values.length !== 16) return null;
  const [x0, y0, x1, y1, c1x, c1y, c2x, c2y, end1x, end1y, c3x, c3y, c4x, c4y, end2x, end2y] = values as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
  const x = (value: number) => formatNumber(value * width);
  const y = (value: number) => formatNumber(value * height);
  return [
    'M ' + x(x0) + ' ' + y(y0),
    'H ' + x(x1),
    'C ' + x(x1) + ' ' + y(y0) + ' ' + x(x1) + ' ' + y(y0) + ' ' + x(x1) + ' ' + y(y0),
    'V ' + y(y1),
    'C ' + x(c1x) + ' ' + y(c1y) + ' ' + x(c2x) + ' ' + y(c2y) + ' ' + x(end1x) + ' ' + y(end1y),
    'C ' + x(c3x) + ' ' + y(c3y) + ' ' + x(c4x) + ' ' + y(c4y) + ' ' + x(end2x) + ' ' + y(end2y),
    'C ' + x(x0) + ' ' + y(y0) + ' ' + x(x0) + ' ' + y(y0) + ' ' + x(x0) + ' ' + y(y0),
    'Z',
  ].join(' ');
}



/**
 * Expands the destination objectBoundingBox path to the same command topology
 * as roundedSquarePath without rounding away its original normalized values.
 */
export function expandedNormalizedClipPath(pathData: string): string | null {
  const values = pathData.match(PATH_NUMBER_PATTERN)?.map(Number);
  if (!values || values.length !== 16) return null;
  const [x0, y0, x1, y1, c1x, c1y, c2x, c2y, end1x, end1y, c3x, c3y, c4x, c4y, end2x, end2y] =
    values as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
  const n = (value: number) => String(Number(value.toFixed(5)));
  return [
    'M ' + n(x0) + ' ' + n(y0),
    'H ' + n(x1),
    'C ' + n(x1) + ' ' + n(y0) + ' ' + n(x1) + ' ' + n(y0) + ' ' + n(x1) + ' ' + n(y0),
    'V ' + n(y1),
    'C ' + n(c1x) + ' ' + n(c1y) + ' ' + n(c2x) + ' ' + n(c2y) + ' ' + n(end1x) + ' ' + n(end1y),
    'C ' + n(c3x) + ' ' + n(c3y) + ' ' + n(c4x) + ' ' + n(c4y) + ' ' + n(end2x) + ' ' + n(end2y),
    'C ' + n(x0) + ' ' + n(y0) + ' ' + n(x0) + ' ' + n(y0) + ' ' + n(x0) + ' ' + n(y0),
    'Z',
  ].join(' ');
}

function pathCommandSignature(pathData: string): string {
  return pathData.replace(PATH_NUMBER_PATTERN, '').replace(/[\s,]+/g, '').toUpperCase();
}

/**
 * Interpolates matching SVG path command sequences by updating their coordinates.
 * Returning null is intentional: an incompatible path must never silently lose its clip.
 */
export function interpolateClipPathData(
  startPath: string,
  endPath: string,
  progress: number,
): string | null {
  const startValues = startPath.match(PATH_NUMBER_PATTERN)?.map(Number) ?? [];
  const endValues = endPath.match(PATH_NUMBER_PATTERN)?.map(Number) ?? [];
  if (
    startValues.length === 0 ||
    startValues.length !== endValues.length ||
    pathCommandSignature(startPath) !== pathCommandSignature(endPath)
  ) {
    return null;
  }

  const amount = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  if (amount === 0) return startPath;
  if (amount === 1) return endPath;

  let valueIndex = 0;
  return startPath.replace(PATH_NUMBER_PATTERN, () => {
    const startValue = startValues[valueIndex] ?? 0;
    const endValue = endValues[valueIndex] ?? startValue;
    valueIndex += 1;
    return formatNumber(startValue + (endValue - startValue) * amount);
  });
}

/**
 * Scales a normalized (0..1) SVG path into pixel coordinates for CSS clip-path
 * at the current travelling frame size.
 */
export function scaleNormalizedClipPath(
  normalizedPath: string,
  width: number,
  height: number,
): string | null {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 0;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 0;
  if (safeWidth <= 0 || safeHeight <= 0) return null;

  const parts: string[] = [];
  let currentCommand = '';
  let coordIndex = 0;

  for (const match of normalizedPath.matchAll(PATH_TOKEN_PATTERN)) {
    const command = match[1];
    const numberToken = match[2];
    if (command) {
      currentCommand = command.toUpperCase();
      coordIndex = 0;
      parts.push(currentCommand);
      continue;
    }
    if (!numberToken) continue;

    const value = Number(numberToken);
    if (!Number.isFinite(value)) return null;

    if (currentCommand === 'H') {
      parts.push(formatNumber(value * safeWidth));
    } else if (currentCommand === 'V') {
      parts.push(formatNumber(value * safeHeight));
    } else {
      const axisSize = coordIndex % 2 === 0 ? safeWidth : safeHeight;
      parts.push(formatNumber(value * axisSize));
      coordIndex += 1;
    }
  }

  return parts.length > 0 ? parts.join(' ') : null;
}

function bezierCoordinate(progress: number, firstControl: number, secondControl: number): number {
  const inverse = 1 - progress;
  return 3 * inverse * inverse * progress * firstControl +
    3 * inverse * progress * progress * secondControl +
    progress * progress * progress;
}

/** Mirrors the cubic-bezier timing used by the FLIP and image animations. */
function easedMorphProgress(progress: number, curve: MorphCurve = DEFAULT_MORPH_CURVE): number {
  const amount = Math.min(1, Math.max(0, progress));
  if (amount === 0 || amount === 1) return amount;

  let lower = 0;
  let upper = 1;
  for (let iteration = 0; iteration < 18; iteration += 1) {
    const middle = (lower + upper) / 2;
    if (bezierCoordinate(middle, curve.x1, curve.x2) < amount) lower = middle;
    else upper = middle;
  }
  const parameter = (lower + upper) / 2;
  return bezierCoordinate(parameter, curve.y1, curve.y2);
}

function applyMorphShapeFrame(
  clipFrame: HTMLDivElement,
  normalizedPath: string,
  width: number,
  height: number,
): void {
  const pixelPath = scaleNormalizedClipPath(normalizedPath, width, height);
  if (!pixelPath) return;

  const cssPath = `path("${pixelPath}")`;
  clipFrame.style.clipPath = cssPath;
  clipFrame.style.setProperty('-webkit-clip-path', cssPath);
}

function animateClipPath(
  current: ActiveTransition,
  animation: Animation,
  startPath: string,
  endPath: string,
  fromRect: ArtworkRect,
  toRect: ArtworkRect,
  durationMs: number,
  curve: MorphCurve,
): void {
  const startedAt = window.performance.now();

  const update = (timestamp: number) => {
    if (activeTransition !== current) return;

    const rawTime = animation.currentTime;
    const animationTime = typeof rawTime === 'number'
      ? rawTime
      : Math.max(0, timestamp - startedAt);
    const linearProgress = Math.min(1, Math.max(0, animationTime / durationMs));
    const easedProgress = easedMorphProgress(linearProgress, curve);
    const nextNormalizedPath = interpolateClipPathData(startPath, endPath, easedProgress);
    const currentWidth = fromRect.width + (toRect.width - fromRect.width) * easedProgress;
    const currentHeight = fromRect.height + (toRect.height - fromRect.height) * easedProgress;

    if (nextNormalizedPath) {
      applyMorphShapeFrame(
        current.clipFrame,
        nextNormalizedPath,
        currentWidth,
        currentHeight,
      );
    }

    if (linearProgress < 1) {
      current.clipPathFrame = window.requestAnimationFrame(update);
    } else {
      applyMorphShapeFrame(
        current.clipFrame,
        endPath,
        toRect.width,
        toRect.height,
      );
      current.clipPathFrame = null;
    }
  };

  current.clipPathFrame = window.requestAnimationFrame(update);
}

function clipPathFor(target: ArtworkTarget): string {
  // Convert the real objectBoundingBox mask to the same cubic-command topology
  // as the rounded-square source. The inserted curves are degenerate, so the
  // endpoint silhouette stays identical while every coordinate remains normalized.
  if (target.visual.clipPathData) {
    return expandedNormalizedClipPath(target.visual.clipPathData) ?? target.visual.clipPathData;
  }

  const radius = parseRadius(target.visual.borderTopLeftRadius, target.rect.width, target.rect.height);
  return normalizedRoundedSquarePath(target.rect.width, target.rect.height, radius.x, radius.y);
}

function animateSupportingUi(
  screen: HTMLElement,
  direction: 'open' | 'close',
  animations: Animation[],
  durationMs: number,
  easing: string,
  momentumClose: boolean,
): void {
  const elements = Array.from(screen.querySelectorAll<HTMLElement>(SUPPORTING_UI_SELECTOR));
  const scale = durationMs / MORPH_DURATION;
  elements.forEach((element) => {
    const opacity = Number.parseFloat(window.getComputedStyle(element).opacity);
    const frames: Keyframe[] = direction === 'open'
      ? [{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'translateY(0px)' }]
      : [{ opacity: Number.isFinite(opacity) ? opacity : 1 }, { opacity: 0, transform: 'translateY(7px)' }];
    try {
      animations.push(element.animate(frames, {
        duration: momentumClose
          ? Math.max(140, Math.round(durationMs * 0.55))
          : Math.round((direction === 'open' ? 520 : 420) * scale),
        delay: direction === 'open' ? Math.round(110 * scale) : 0,
        easing: direction === 'open' ? easing : momentumClose ? easing : 'cubic-bezier(0.4, 0, 1, 1)',
        fill: 'both',
      }));
    } catch {
      // The artwork transition remains usable if an individual UI animation is unsupported.
    }
  });

  const progressOutline = screen.querySelector<HTMLElement>('.np-playing-progress-canvas');
  if (progressOutline && typeof progressOutline.animate === 'function') {
    const opacity = Number.parseFloat(window.getComputedStyle(progressOutline).opacity);
    try {
      const outlineAnimation = progressOutline.animate(
        direction === 'open'
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [{ opacity: Number.isFinite(opacity) ? opacity : 1 }, { opacity: 0 }],
        {
          duration: Math.round((direction === 'open' ? 320 : 220) * scale),
          delay: direction === 'open' ? Math.max(0, durationMs - 140) : 0,
          easing: direction === 'open' ? 'cubic-bezier(0.22, 1, 0.36, 1)' : 'ease-out',
          fill: direction === 'open' ? 'backwards' : 'both',
        },
      );
      if (direction === 'close') animations.push(outlineAnimation);
    } catch {
      // Ignore unsupported outline fade.
    }
  }
}

function finishTransition(token: number): void {
  const current = activeTransition;
  if (!current || current.token !== token) return;

  if (current.direction === 'open') {
    // Swap visibility and remove overlays in the same animation frame so the
    // real elements and morph clones are never composited on top of each other.
    window.requestAnimationFrame(() => cleanupTransition(current));
    return;
  }

  current.onClose?.();
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => cleanupTransition(current));
  });
}

function finishForResize(token: number): void {
  const current = activeTransition;
  if (!current || current.token !== token) return;
  if (current.direction === 'close') current.onClose?.();
  cleanupTransition(current);
}

function createTextClone(snapshot: TextSnapshot, left: number, top: number): HTMLDivElement {
  const clone = document.createElement('div');
  clone.setAttribute('aria-hidden', 'true');
  clone.textContent = snapshot.text;
  Object.assign(clone.style, {
    position: 'fixed',
    left: formatNumber(left) + 'px',
    top: formatNumber(top) + 'px',
    width: formatNumber(snapshot.rect.width) + 'px',
    margin: '0',
    padding: '0',
    zIndex: '10002',
    pointerEvents: 'none',
    transformOrigin: 'left top',
    fontFamily: snapshot.fontFamily,
    fontSize: snapshot.fontSize,
    fontWeight: snapshot.fontWeight,
    letterSpacing: snapshot.letterSpacing,
    lineHeight: snapshot.lineHeight,
    color: snapshot.color,
    whiteSpace: snapshot.whiteSpace,
    overflow: snapshot.whiteSpace === 'nowrap' || snapshot.display === '-webkit-box' ? 'hidden' : 'visible',
    textOverflow: snapshot.whiteSpace === 'nowrap' ? 'ellipsis' : 'clip',
    willChange: 'transform, opacity',
  });
  if (snapshot.display === '-webkit-box' && snapshot.webkitLineClamp && snapshot.webkitLineClamp !== 'none') {
    clone.style.display = '-webkit-box';
    clone.style.setProperty('-webkit-box-orient', snapshot.webkitBoxOrient || 'vertical');
    clone.style.setProperty('-webkit-line-clamp', snapshot.webkitLineClamp);
  }
  return clone;
}

function animateTextPair(
  pair: TextMorphPair | undefined,
  overlays: HTMLElement[],
  animations: Animation[],
  restoreVisibility: Array<() => void>,
  durationMs: number,
  easing: string,
): void {
  if (!pair) return;
  const { from, to } = pair;
  const fromSize = Number.parseFloat(from.fontSize) || 12;
  const toSize = Number.parseFloat(to.fontSize) || 12;
  const ratio = toSize / fromSize;
  const fromEndScale = ratio >= 1 ? Math.min(1.18, ratio) : Math.max(0.84, ratio);
  const toStartScale = ratio >= 1 ? Math.max(0.86, 1 / ratio) : Math.min(1.16, 1 / ratio);
  const dx = to.rect.left - from.rect.left;
  const dy = to.rect.top - from.rect.top;

  const fromClone = createTextClone(from, from.rect.left, from.rect.top);
  const toClone = createTextClone(to, from.rect.left, from.rect.top);
  if (typeof fromClone.animate !== 'function' || typeof toClone.animate !== 'function') return;

  restoreVisibility.push(hideElement(from.element), hideElement(to.element));
  document.body.appendChild(fromClone);
  document.body.appendChild(toClone);
  overlays.push(fromClone, toClone);

  const timing: KeyframeAnimationOptions = {
    duration: durationMs,
    easing,
    fill: 'both',
  };
  animations.push(fromClone.animate(
    [
      { transform: 'translate3d(0px, 0px, 0) scale(1)', opacity: 1, offset: 0 },
      {
        transform: `translate3d(${formatNumber(dx * 0.45)}px, ${formatNumber(dy * 0.45)}px, 0) scale(${formatNumber(1 + (fromEndScale - 1) * 0.65)})`,
        opacity: 0,
        offset: 0.45,
      },
      { transform: `translate3d(${formatNumber(dx)}px, ${formatNumber(dy)}px, 0) scale(${formatNumber(fromEndScale)})`, opacity: 0, offset: 1 },
    ],
    timing,
  ));
  animations.push(toClone.animate(
    [
      { transform: `translate3d(0px, 0px, 0) scale(${formatNumber(toStartScale)})`, opacity: 0, offset: 0 },
      {
        transform: `translate3d(${formatNumber(dx * 0.22)}px, ${formatNumber(dy * 0.22)}px, 0) scale(${formatNumber(toStartScale + (1 - toStartScale) * 0.22)})`,
        opacity: 0,
        offset: 0.22,
      },
      { transform: `translate3d(${formatNumber(dx)}px, ${formatNumber(dy)}px, 0) scale(1)`, opacity: 1, offset: 1 },
    ],
    timing,
  ));
}

function animateControlPair(
  pair: ControlMorphPair | undefined,
  overlays: HTMLElement[],
  animations: Animation[],
  restoreVisibility: Array<() => void>,
  durationMs: number,
  easing: string,
): void {
  if (!pair) return;
  const { from, to } = pair;
  const clone = document.createElement('div');
  if (typeof clone.animate !== 'function') return;

  clone.setAttribute('aria-hidden', 'true');
  Object.assign(clone.style, {
    position: 'fixed',
    left: formatNumber(from.rect.left) + 'px',
    top: formatNumber(from.rect.top) + 'px',
    width: formatNumber(from.rect.width) + 'px',
    height: formatNumber(from.rect.height) + 'px',
    display: 'grid',
    placeItems: 'center',
    border: '0',
    borderRadius: to.borderRadius,
    backgroundColor: from.backgroundColor,
    color: from.color,
    boxShadow: from.boxShadow,
    zIndex: '10002',
    pointerEvents: 'none',
    willChange: 'left, top, width, height, background-color, color, box-shadow',
  });

  const icon = to.icon ?? from.icon;
  if (icon) {
    Object.assign(icon.style, {
      display: 'block',
      width: formatNumber(from.iconSize) + 'px',
      height: formatNumber(from.iconSize) + 'px',
      pointerEvents: 'none',
    });
    clone.appendChild(icon);
  }

  restoreVisibility.push(hideElement(from.element), hideElement(to.element));
  document.body.appendChild(clone);
  overlays.push(clone);

  const timing: KeyframeAnimationOptions = {
    duration: durationMs,
    easing,
    fill: 'both',
  };
  const fromGeom = calculateArtworkGeometry(from.rect, to.rect);
  animations.push(clone.animate(
    [
      {
        ...fromGeom.from,
        backgroundColor: from.backgroundColor,
        color: from.color,
        boxShadow: from.boxShadow,
      },
      {
        ...fromGeom.to,
        backgroundColor: to.backgroundColor,
        color: to.color,
        boxShadow: to.boxShadow,
      },
    ],
    timing,
  ));
  if (icon) {
    animations.push(icon.animate(
      [
        { width: formatNumber(from.iconSize) + 'px', height: formatNumber(from.iconSize) + 'px' },
        { width: formatNumber(to.iconSize) + 'px', height: formatNumber(to.iconSize) + 'px' },
      ],
      timing,
    ));
  }
}

function animateProgressPair(
  pair: ProgressMorphPair | undefined,
  overlays: HTMLElement[],
  animations: Animation[],
  restoreVisibility: Array<() => void>,
  durationMs: number,
  easing: string,
): void {
  if (!pair) return;
  const { from, to } = pair;
  const clone = document.createElement('div');
  const fill = document.createElement('span');
  if (typeof clone.animate !== 'function') return;

  const progress = to.progress || from.progress;
  const thumb = document.createElement('span');
  clone.setAttribute('aria-hidden', 'true');
  Object.assign(clone.style, {
    position: 'fixed',
    left: formatNumber(from.rect.left) + 'px',
    top: formatNumber(from.rect.top) + 'px',
    width: formatNumber(from.rect.width) + 'px',
    height: formatNumber(from.rect.height) + 'px',
    overflow: 'visible',
    borderRadius: '999px',
    backgroundColor: from.trackColor,
    zIndex: '10002',
    pointerEvents: 'none',
    willChange: 'left, top, width, height, background-color',
  });
  Object.assign(fill.style, {
    display: 'block',
    height: '100%',
    width: formatNumber(progress) + '%',
    borderRadius: '999px',
    backgroundColor: from.fillColor,
  });
  const isOpening = to.rect.height >= from.rect.height;
  const thumbLeft = `calc(${formatNumber(progress)}% + ${formatNumber(7 - progress * 0.14)}px)`;
  Object.assign(thumb.style, {
    position: 'absolute',
    left: thumbLeft,
    top: '50%',
    width: '14px',
    height: '14px',
    transform: isOpening ? 'translate(-50%, -50%) scale(0.5)' : 'translate(-50%, -50%) scale(1)',
    borderRadius: '50%',
    border: '2px solid var(--color-background)',
    backgroundColor: isOpening ? to.fillColor : from.fillColor,
    boxSizing: 'border-box',
    opacity: isOpening ? '0' : '1',
  });
  clone.appendChild(fill);
  clone.appendChild(thumb);

  restoreVisibility.push(hideElement(from.element), hideElement(to.element));
  document.body.appendChild(clone);
  overlays.push(clone);

  const timing: KeyframeAnimationOptions = {
    duration: durationMs,
    easing,
    fill: 'both',
  };
  const geom = calculateArtworkGeometry(from.rect, to.rect);
  animations.push(clone.animate(
    [
      { ...geom.from, backgroundColor: from.trackColor },
      { ...geom.to, backgroundColor: to.trackColor },
    ],
    timing,
  ));
  animations.push(fill.animate(
    [
      { backgroundColor: from.fillColor },
      { backgroundColor: to.fillColor },
    ],
    timing,
  ));
  animations.push(thumb.animate(
    isOpening
      ? [
          { opacity: 0, transform: 'translate(-50%, -50%) scale(0.5)', offset: 0 },
          { opacity: 0, transform: 'translate(-50%, -50%) scale(0.5)', offset: 0.3 },
          { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 0.95 },
          { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 1 },
        ]
      : [
          { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 0 },
          { opacity: 0, transform: 'translate(-50%, -50%) scale(0.5)', offset: 0.45 },
          { opacity: 0, transform: 'translate(-50%, -50%) scale(0.5)', offset: 1 },
        ],
    timing,
  ));
}

function animateContainerPair(
  pair: ContainerMorphPair | undefined,
  _overlays: HTMLElement[],
  animations: Animation[],
  durationMs: number,
): void {
  if (!pair) return;
  const { from, to } = pair;
  const isOpening = to.rect.height >= from.rect.height;
  const target = isOpening ? from.element : to.element;
  if (typeof target.animate !== 'function') return;

  const containerDuration = isOpening
    ? Math.round(240 * (durationMs / MORPH_DURATION))
    : Math.min(320, Math.round(durationMs * 0.48));
  animations.push(target.animate(
    isOpening
      ? [
          { opacity: 1, transform: 'translateY(0px) scale(1)' },
          { opacity: 0, transform: 'translateY(6px) scale(0.985)' },
        ]
      : [
          { opacity: 0, transform: 'translateY(6px) scale(0.985)' },
          { opacity: 1, transform: 'translateY(0px) scale(1)' },
        ],
    {
      duration: containerDuration,
      delay: isOpening ? 0 : Math.max(0, durationMs - containerDuration),
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'both',
    },
  ));
}

function startMorph(
  direction: 'open' | 'close',
  from: ArtworkSource,
  to: ArtworkTarget,
  screen: HTMLElement,
  onClose?: () => void,
  textPairs: Array<TextMorphPair | undefined> = [],
  controlPair?: ControlMorphPair,
  progressPair?: ProgressMorphPair,
  containerPair?: ContainerMorphPair,
  durationMs = MORPH_DURATION,
  curve: MorphCurve = DEFAULT_MORPH_CURVE,
): void {
  const overlay = document.createElement('div');
  const clipFrame = document.createElement('div');
  const shade = document.createElement('div');
  if (typeof overlay.animate !== 'function' || typeof screen.animate !== 'function') {
    onClose?.();
    return;
  }

  const geometry = calculateArtworkGeometry(from.rect, to.rect);
  const startPath = clipPathFor(from);
  const endPath = clipPathFor(to);
  const compatibleStartPath = interpolateClipPathData(startPath, endPath, 0);
  if (!compatibleStartPath) {
    // Do not create an unmasked overlay if the two source shapes cannot be interpolated.
    if (direction === 'close') onClose?.();
    return;
  }

  overlay.setAttribute('aria-hidden', 'true');
  Object.assign(overlay.style, {
    position: 'fixed',
    left: geometry.from.left,
    top: geometry.from.top,
    width: geometry.from.width,
    height: geometry.from.height,
    boxSizing: 'border-box',
    overflow: 'visible',
    padding: '0',
    margin: '0',
    zIndex: '10001',
    pointerEvents: 'none',
    willChange: 'left, top, width, height',
    // Keep the outer overlay completely transparent and borderless so no rectangular
    // box, border, or box-shadow ever appears around the morphing U-shape.
    border: '0',
    borderRadius: '0px',
    boxShadow: 'none',
    backgroundColor: 'transparent',
  });

  Object.assign(clipFrame.style, {
    position: 'absolute',
    inset: '0',
    display: 'grid',
    placeItems: 'center',
    overflow: 'hidden',
    pointerEvents: 'none',
    backgroundColor: from.visual.backgroundColor || 'var(--color-surface)',
    backgroundImage: 'linear-gradient(145deg, var(--color-surface-elevated), var(--color-surface))',
    color: 'var(--color-accent)',
  });

  if (from.src) {
    const image = document.createElement('img');
    image.alt = '';
    image.draggable = false;
    image.decoding = 'async';
    image.src = from.src;
    Object.assign(image.style, {
      display: 'block',
      width: '100%',
      height: '100%',
      objectFit: to.visual.objectFit === 'contain' ? 'contain' : 'cover',
      objectPosition: 'center',
      pointerEvents: 'none',
    });
    clipFrame.appendChild(image);
  } else if (from.fallbackIcon) {
    Object.assign(from.fallbackIcon.style, {
      width: '28%',
      height: '28%',
      maxWidth: '48px',
      maxHeight: '48px',
      pointerEvents: 'none',
    });
    clipFrame.appendChild(from.fallbackIcon);
  }

  Object.assign(shade.style, {
    position: 'absolute',
    inset: '0',
    pointerEvents: 'none',
    background: 'linear-gradient(180deg, transparent 48%, rgb(4 6 6 / 9%) 72%, rgb(4 6 6 / 54%) 100%)',
    opacity: direction === 'open' ? '0' : '1',
  });
  clipFrame.appendChild(shade);

  // Set the exact initial clip-path synchronously before appending so frame 0 is never rectangular.
  applyMorphShapeFrame(
    clipFrame,
    startPath,
    from.rect.width,
    from.rect.height,
  );

  overlay.appendChild(clipFrame);
  document.body.appendChild(overlay);

  const token = ++transitionToken;
  const overlays: HTMLElement[] = [overlay];
  const targetSurface = to.element.querySelector<HTMLElement>('.np-playing-artwork, .np-album-artwork');
  const targetShade = to.element.querySelector<HTMLElement>('.np-playing-artwork__shade');
  const restoreVisibility = targetSurface
    ? [
        hideElement(from.element),
        hideElement(targetSurface),
        ...(targetShade ? [hideElement(targetShade)] : []),
      ]
    : [hideElement(from.element), hideElement(to.element)];
  const current: ActiveTransition = {
    token,
    direction,
    overlays,
    clipFrame,
    clipPathFrame: null,
    animations: [],
    restoreVisibility,
    resizeHandler: () => finishForResize(token),
    onClose,
  };
  activeTransition = current;

  try {
    const easing = formatCurve(curve);
    const momentumClose = direction === 'close' && curve !== DEFAULT_MORPH_CURVE;
    const opacity = Number.parseFloat(window.getComputedStyle(screen).opacity);
    current.animations.push(screen.animate(
      direction === 'open'
        ? [{ opacity: Number.isFinite(opacity) ? opacity : 0 }, { opacity: 1 }]
        : [{ opacity: Number.isFinite(opacity) ? opacity : 1 }, { opacity: 0 }],
      { duration: durationMs, easing, fill: 'both' },
    ));
    current.animations.push(shade.animate(
      direction === 'open' ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }],
      { duration: durationMs, easing, fill: 'both' },
    ));
    animateContainerPair(containerPair, current.overlays, current.animations, durationMs);
    textPairs.forEach((pair) => animateTextPair(pair, current.overlays, current.animations, current.restoreVisibility, durationMs, easing));
    animateControlPair(controlPair, current.overlays, current.animations, current.restoreVisibility, durationMs, easing);
    animateProgressPair(progressPair, current.overlays, current.animations, current.restoreVisibility, durationMs, easing);
    const artworkAnimation = overlay.animate(
      [
        geometry.from,
        geometry.to,
      ],
      {
        duration: durationMs,
        easing,
        fill: 'both',
      },
    );
    current.animations.push(artworkAnimation);
    animateClipPath(current, artworkAnimation, startPath, endPath, from.rect, to.rect, durationMs, curve);
    animateSupportingUi(screen, direction, current.animations, durationMs, easing, momentumClose);
    artworkAnimation.onfinish = () => {
      applyMorphShapeFrame(
        current.clipFrame,
        endPath,
        to.rect.width,
        to.rect.height,
      );
      finishTransition(token);
    };
    window.addEventListener('resize', current.resizeHandler, { once: true });
  } catch {
    if (direction === 'close') onClose?.();
    cleanupTransition(current);
  }
}

export function openNowPlayingWithMorph(trackId: string, onOpen: () => void): void {
  if (activeTransition?.direction === 'open') return;
  cancelActiveTransition();
  pendingOpen = null;
  pendingVersion += 1;
  activeAttemptVersion = null;

  if (!prefersReducedMotion()) {
    const miniArtwork = document.querySelector<HTMLElement>('.mini-player__artwork');
    const miniButton = miniArtwork?.closest<HTMLElement>('.mini-player__open');
    if (miniArtwork && miniButton?.dataset.trackId === trackId) {
      const source = captureSource(miniArtwork, miniArtwork);
      if (source) {
        const miniPlayer = miniButton.closest<HTMLElement>('.mini-player');
        pendingOpen = {
          trackId,
          source,
          title: captureText(miniButton.querySelector<HTMLElement>('.mini-player__title')),
          artist: captureText(miniButton.querySelector<HTMLElement>('.mini-player__artist')),
          playButton: captureControl(miniPlayer?.querySelector<HTMLElement>('.mini-player__toggle') ?? null),
          progressBar: captureMiniProgress(miniPlayer?.querySelector<HTMLElement>('.mini-player__progress') ?? null),
          container: captureContainer(miniPlayer),
          version: pendingVersion,
        };
      }
    }
  }
  onOpen();
}

export function beginPendingArtworkMorph(trackId: string): void {
  const pending = pendingOpen;
  if (!pending || pending.trackId !== trackId || prefersReducedMotion()) return;
  if (activeAttemptVersion === pending.version) return;
  activeAttemptVersion = pending.version;

  const attempt = (framesRemaining: number) => {
    if (pendingOpen !== pending || pending.version !== pendingVersion) return;
    const screen = document.querySelector<HTMLElement>('.now-playing-overlay');
    const destination = document.querySelector<HTMLElement>('.np-playing-artwork-wrap');
    const surface = destination?.querySelector<HTMLElement>('.np-playing-artwork');
    const target = screen && destination && surface ? captureTarget(destination, surface) : null;

    if (screen && target) {
      const toTitle = captureText(screen.querySelector<HTMLElement>('.np-playing-track__copy h1'));
      const toArtist = captureText(screen.querySelector<HTMLElement>('.np-playing-track__copy p'));
      const toPlayButton = captureControl(screen.querySelector<HTMLElement>('.np-playing-controls .playback-main-control'));
      const toProgressBar = captureTimelineProgress(screen.querySelector<HTMLInputElement>('.np-playing-timeline input[type="range"]'));
      const toContainer = captureContainer(screen.querySelector<HTMLElement>('.now-playing-screen'));
      const textPairs: Array<TextMorphPair | undefined> = [
        pending.title && toTitle ? { from: pending.title, to: toTitle } : undefined,
        pending.artist && toArtist ? { from: pending.artist, to: toArtist } : undefined,
      ];
      const controlPair = pending.playButton && toPlayButton
        ? { from: pending.playButton, to: toPlayButton }
        : undefined;
      const progressPair = pending.progressBar && toProgressBar
        ? { from: pending.progressBar, to: toProgressBar }
        : undefined;
      const containerPair = pending.container && toContainer
        ? { from: pending.container, to: toContainer }
        : undefined;
      pendingOpen = null;
      pendingVersion += 1;
      activeAttemptVersion = null;
      startMorph('open', pending.source, target, screen, undefined, textPairs, controlPair, progressPair, containerPair);
      return;
    }

    if (framesRemaining > 0) {
      window.requestAnimationFrame(() => attempt(framesRemaining - 1));
      return;
    }

    pendingOpen = null;
    pendingVersion += 1;
    activeAttemptVersion = null;
  };

  attempt(12);
}

export function closeNowPlayingWithMorph(
  trackId: string,
  onClose: () => void,
  options?: { durationMs?: number; curve?: MorphCurve },
): void {
  if (activeTransition?.direction === 'close') return;
  if (activeTransition?.direction === 'open') cancelActiveTransition();

  pendingOpen = null;
  pendingVersion += 1;
  activeAttemptVersion = null;

  if (prefersReducedMotion()) {
    onClose();
    return;
  }

  const screen = document.querySelector<HTMLElement>('.now-playing-overlay');
  const source = document.querySelector<HTMLElement>('.np-playing-artwork-wrap, .np-album-hero, .np-lyrics-header__art');
  const surface = source?.classList.contains('np-lyrics-header__art')
    ? source
    : source?.querySelector<HTMLElement>('.np-playing-artwork, .np-album-artwork');
  const destination = document.querySelector<HTMLElement>('.mini-player__artwork');
  const miniButton = destination?.closest<HTMLElement>('.mini-player__open');

  if (!screen || !source || !surface || !destination || miniButton?.dataset.trackId !== trackId) {
    onClose();
    return;
  }

  const from = captureSource(source, surface);
  const to = captureTarget(destination, destination);
  if (!from || !to) {
    onClose();
    return;
  }
  const miniPlayer = miniButton.closest<HTMLElement>('.mini-player');
  const fromTitle = captureText(screen.querySelector<HTMLElement>('.np-playing-track__copy h1, .np-lyrics-header__copy strong'));
  const fromArtist = captureText(screen.querySelector<HTMLElement>('.np-playing-track__copy p, .np-lyrics-header__copy span'));
  const toTitle = captureText(miniButton.querySelector<HTMLElement>('.mini-player__title'));
  const toArtist = captureText(miniButton.querySelector<HTMLElement>('.mini-player__artist'));
  const fromPlayButton = captureControl(screen.querySelector<HTMLElement>('.np-playing-controls .playback-main-control, .np-lyrics-controls .playback-main-control'));
  const toPlayButton = captureControl(miniPlayer?.querySelector<HTMLElement>('.mini-player__toggle') ?? null);
  const fromProgressBar = captureTimelineProgress(screen.querySelector<HTMLInputElement>('.np-playing-timeline input[type="range"]'));
  const toProgressBar = captureMiniProgress(miniPlayer?.querySelector<HTMLElement>('.mini-player__progress') ?? null);
  const fromContainer = captureContainer(screen.querySelector<HTMLElement>('.now-playing-screen'));
  const toContainer = captureContainer(miniPlayer);
  const textPairs: Array<TextMorphPair | undefined> = [
    fromTitle && toTitle ? { from: fromTitle, to: toTitle } : undefined,
    fromArtist && toArtist ? { from: fromArtist, to: toArtist } : undefined,
  ];
  const controlPair = fromPlayButton && toPlayButton
    ? { from: fromPlayButton, to: toPlayButton }
    : undefined;
  const progressPair = fromProgressBar && toProgressBar
    ? { from: fromProgressBar, to: toProgressBar }
    : undefined;
  const containerPair = fromContainer && toContainer
    ? { from: fromContainer, to: toContainer }
    : undefined;
  startMorph(
    'close',
    from,
    to,
    screen,
    onClose,
    textPairs,
    controlPair,
    progressPair,
    containerPair,
    options?.durationMs,
    options?.curve,
  );
}

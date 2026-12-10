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
  src: string;
  naturalWidth: number;
  naturalHeight: number;
}

interface PendingOpen {
  trackId: string;
  source: ArtworkSource;
  version: number;
}

interface ActiveTransition {
  token: number;
  direction: 'open' | 'close';
  overlay: HTMLDivElement;
  clipDefinitions: SVGSVGElement;
  clipPathElement: SVGPathElement;
  clipPathFrame: number | null;
  animations: Animation[];
  restoreVisibility: Array<() => void>;
  resizeHandler: () => void;
  onClose?: () => void;
}

interface ImageFrame {
  left: number;
  top: number;
  width: number;
  height: number;
}

const MORPH_DURATION = 640;
const MORPH_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const PATH_NUMBER_PATTERN = /[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi;
const SUPPORTING_UI_SELECTOR = [
  '.now-playing-header',
  '.np-playing-track',
  '.np-playing-timeline',
  '.np-playing-controls',
  '.now-playing-utility-actions',
  '.np-album-view .np-album-hero__copy',
  '.np-album-view .np-tracklist-heading',
  '.np-album-view .np-tracklist',
  '.np-album-view .np-album-controls',
  '.np-album-view .np-album-footer-actions',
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

function readRect(element: HTMLElement): ArtworkRect | null {
  const rect = element.getBoundingClientRect();
  if (!Number.isFinite(rect.width) || !Number.isFinite(rect.height) || rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function readObjectFit(surface: HTMLElement): string {
  const image = surface.querySelector('img');
  if (image) return window.getComputedStyle(image).objectFit || 'cover';
  return surface.classList.contains('np-playing-artwork') ||
    surface.classList.contains('np-album-artwork') ? 'contain' : 'cover';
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
  const image = surface.querySelector<HTMLImageElement>('img');
  if (!target || !image || !image.src || image.naturalWidth <= 0 || image.naturalHeight <= 0) return null;
  return {
    ...target,
    src: image.currentSrc || image.src,
    naturalWidth: image.naturalWidth,
    naturalHeight: image.naturalHeight,
    visual: { ...target.visual, objectFit: window.getComputedStyle(image).objectFit || target.visual.objectFit },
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
  current.overlay.remove();
  current.clipDefinitions.remove();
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

function bezierCoordinate(progress: number, firstControl: number, secondControl: number): number {
  const inverse = 1 - progress;
  return 3 * inverse * inverse * progress * firstControl +
    3 * inverse * progress * progress * secondControl +
    progress * progress * progress;
}

/** Mirrors the cubic-bezier timing used by the FLIP and image animations. */
function easedMorphProgress(progress: number): number {
  const amount = Math.min(1, Math.max(0, progress));
  if (amount === 0 || amount === 1) return amount;

  let lower = 0;
  let upper = 1;
  for (let iteration = 0; iteration < 18; iteration += 1) {
    const middle = (lower + upper) / 2;
    if (bezierCoordinate(middle, 0.22, 0.36) < amount) lower = middle;
    else upper = middle;
  }
  const parameter = (lower + upper) / 2;
  return bezierCoordinate(parameter, 1, 1);
}

function animateClipPath(
  current: ActiveTransition,
  animation: Animation,
  startPath: string,
  endPath: string,
): void {
  const startedAt = window.performance.now();

  const update = (timestamp: number) => {
    if (activeTransition !== current) return;

    const animationTime = typeof animation.currentTime === 'number'
      ? animation.currentTime
      : timestamp - startedAt;
    const linearProgress = Math.min(1, Math.max(0, animationTime / MORPH_DURATION));
    const easedProgress = easedMorphProgress(linearProgress);
    const nextPath = interpolateClipPathData(startPath, endPath, easedProgress);

    // Keep the last valid clip in place if a browser frame is delayed; never clear the mask.
    if (nextPath) current.clipPathElement.setAttribute('d', nextPath);

    if (linearProgress < 1) {
      current.clipPathFrame = window.requestAnimationFrame(update);
    } else {
      current.clipPathElement.setAttribute('d', endPath);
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

function measureImageFrame(naturalWidth: number, naturalHeight: number, rect: ArtworkRect, fit: string): ImageFrame {
  const scale = fit === 'contain' || fit === 'scale-down'
    ? Math.min(rect.width / naturalWidth, rect.height / naturalHeight)
    : Math.max(rect.width / naturalWidth, rect.height / naturalHeight);
  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  return { left: (rect.width - width) / 2, top: (rect.height - height) / 2, width, height };
}

function animateSupportingUi(screen: HTMLElement, direction: 'open' | 'close', animations: Animation[]): void {
  const elements = Array.from(screen.querySelectorAll<HTMLElement>(SUPPORTING_UI_SELECTOR));
  elements.forEach((element) => {
    const opacity = Number.parseFloat(window.getComputedStyle(element).opacity);
    const frames: Keyframe[] = direction === 'open'
      ? [{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'translateY(0px)' }]
      : [{ opacity: Number.isFinite(opacity) ? opacity : 1 }, { opacity: 0, transform: 'translateY(7px)' }];
    try {
      animations.push(element.animate(frames, {
        duration: direction === 'open' ? 470 : 390,
        delay: direction === 'open' ? 70 : 0,
        easing: direction === 'open' ? MORPH_EASING : 'cubic-bezier(0.4, 0, 1, 1)',
        fill: 'both',
      }));
    } catch {
      // The artwork transition remains usable if an individual UI animation is unsupported.
    }
  });
}

function finishTransition(token: number): void {
  const current = activeTransition;
  if (!current || current.token !== token) return;

  if (current.direction === 'open') {
    cleanupTransition(current);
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

function startMorph(
  direction: 'open' | 'close',
  from: ArtworkSource,
  to: ArtworkTarget,
  screen: HTMLElement,
  onClose?: () => void,
): void {
  const overlay = document.createElement('div');
  const image = document.createElement('img');
  if (typeof overlay.animate !== 'function' || typeof screen.animate !== 'function') {
    onClose?.();
    return;
  }

  const geometry = calculateArtworkGeometry(from.rect, to.rect);
  const startPath = clipPathFor(from);
  const endPath = clipPathFor(to);
  const startImage = measureImageFrame(from.naturalWidth, from.naturalHeight, from.rect, from.visual.objectFit);
  // Image coordinates are relative to the overlay's current box. Because the
  // overlay itself animates to the measured destination width and height, the
  // destination image frame must stay in destination-local pixels (not FLIP-scaled
  // source coordinates).
  const endImage = measureImageFrame(from.naturalWidth, from.naturalHeight, to.rect, to.visual.objectFit);

  overlay.setAttribute('aria-hidden', 'true');
  Object.assign(overlay.style, {
    position: 'fixed',
    left: geometry.from.left,
    top: geometry.from.top,
    width: geometry.from.width,
    height: geometry.from.height,
    boxSizing: 'border-box',
    overflow: 'hidden',
    padding: '0',
    margin: '0',
    zIndex: '10001',
    pointerEvents: 'none',
    willChange: 'left, top, width, height',
    border: from.visual.border,
    // The SVG clip path owns the silhouette; a second border-radius clip would
    // compound with the U-shape and distort it as FLIP scales the overlay.
    borderRadius: '0px',
    boxShadow: from.visual.boxShadow,
    backgroundColor: from.visual.backgroundColor,
  });

  image.alt = '';
  image.draggable = false;
  image.decoding = 'async';
  image.src = from.src;
  Object.assign(image.style, {
    position: 'absolute',
    display: 'block',
    maxWidth: 'none',
    maxHeight: 'none',
    left: startImage.left + 'px',
    top: startImage.top + 'px',
    width: startImage.width + 'px',
    height: startImage.height + 'px',
    objectFit: 'fill',
    pointerEvents: 'none',
  });
  overlay.appendChild(image);

  const compatibleStartPath = interpolateClipPathData(startPath, endPath, 0);
  if (!compatibleStartPath) {
    // Do not create an unmasked overlay if the two source shapes cannot be interpolated.
    if (direction === 'close') onClose?.();
    return;
  }

  const token = ++transitionToken;
  const clipPathId = 'artwork-morph-clip-' + token;
  const clipDefinitions = document.createElementNS(SVG_NAMESPACE, 'svg');
  const definitions = document.createElementNS(SVG_NAMESPACE, 'defs');
  const clipPath = document.createElementNS(SVG_NAMESPACE, 'clipPath');
  const clipPathElement = document.createElementNS(SVG_NAMESPACE, 'path');
  clipDefinitions.setAttribute('width', '0');
  clipDefinitions.setAttribute('height', '0');
  clipDefinitions.setAttribute('aria-hidden', 'true');
  clipDefinitions.setAttribute('focusable', 'false');
  Object.assign(clipDefinitions.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: '0',
    height: '0',
    overflow: 'hidden',
    pointerEvents: 'none',
  });
  clipPath.setAttribute('id', clipPathId);
  // The source and destination paths are normalized, so the mask follows the
  // overlay's changing bounds without needing to be rescaled with the FLIP transform.
  clipPath.setAttribute('clipPathUnits', 'objectBoundingBox');
  clipPathElement.setAttribute('d', startPath);
  clipPath.appendChild(clipPathElement);
  definitions.appendChild(clipPath);
  clipDefinitions.appendChild(definitions);

  // Use the same SVG clip-path mechanism as the real Now Playing artwork.
  // Only the path's coordinates change; the travelling image is clipped on every frame.
  overlay.style.clipPath = 'url(#' + clipPathId + ')';
  overlay.style.setProperty('-webkit-clip-path', 'url(#' + clipPathId + ')');
  document.body.appendChild(clipDefinitions);
  document.body.appendChild(overlay);

  const restoreVisibility = [hideElement(from.element), hideElement(to.element)];
  const current: ActiveTransition = {
    token,
    direction,
    overlay,
    clipDefinitions,
    clipPathElement,
    clipPathFrame: null,
    animations: [],
    restoreVisibility,
    resizeHandler: () => finishForResize(token),
    onClose,
  };
  activeTransition = current;

  try {
    const opacity = Number.parseFloat(window.getComputedStyle(screen).opacity);
    current.animations.push(screen.animate(
      direction === 'open'
        ? [{ opacity: Number.isFinite(opacity) ? opacity : 0 }, { opacity: 1 }]
        : [{ opacity: Number.isFinite(opacity) ? opacity : 1 }, { opacity: 0 }],
      { duration: MORPH_DURATION, easing: MORPH_EASING, fill: 'both' },
    ));
    current.animations.push(image.animate(
      [
        { left: startImage.left + 'px', top: startImage.top + 'px', width: startImage.width + 'px', height: startImage.height + 'px' },
        { left: endImage.left + 'px', top: endImage.top + 'px', width: endImage.width + 'px', height: endImage.height + 'px' },
      ],
      { duration: MORPH_DURATION, easing: MORPH_EASING, fill: 'both' },
    ));

    const artworkAnimation = overlay.animate(
      [
        { ...geometry.from, border: from.visual.border, boxShadow: from.visual.boxShadow, backgroundColor: from.visual.backgroundColor },
        { ...geometry.to, border: to.visual.border, boxShadow: to.visual.boxShadow, backgroundColor: to.visual.backgroundColor },
      ],
      {
        duration: MORPH_DURATION,
        easing: MORPH_EASING,
        fill: 'both',
      },
    );
    current.animations.push(artworkAnimation);
    animateClipPath(current, artworkAnimation, startPath, endPath);
    animateSupportingUi(screen, direction, current.animations);
    artworkAnimation.onfinish = () => {
      current.clipPathElement.setAttribute('d', endPath);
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
      if (source) pendingOpen = { trackId, source, version: pendingVersion };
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
      pendingOpen = null;
      pendingVersion += 1;
      activeAttemptVersion = null;
      startMorph('open', pending.source, target, screen);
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

export function closeNowPlayingWithMorph(trackId: string, onClose: () => void): void {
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
  const source = document.querySelector<HTMLElement>('.np-playing-artwork-wrap, .np-album-hero');
  const surface = source?.querySelector<HTMLElement>('.np-playing-artwork, .np-album-artwork');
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
  startMorph('close', from, to, screen, onClose);
}

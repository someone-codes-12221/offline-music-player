import { getArtwork } from '../../services/library/database';
import { DEFAULT_ARTWORK_ACCENT, type ArtworkAccent } from './artworkAccent';

export interface ArtworkAuroraPalette {
  readonly blobA: string;
  readonly blobB: string;
  readonly blobC: string;
}

const auroraCache = new Map<string, Promise<ArtworkAuroraPalette>>();

export function deriveAuroraFromAccent(accent: ArtworkAccent): ArtworkAuroraPalette {
  const h1 = accent.hue;
  const h2 = (accent.hue + 44) % 360;
  const h3 = (accent.hue + 312) % 360;
  const s = Math.max(46, Math.min(82, accent.saturation + 10));
  return {
    blobA: `hsl(${h1} ${s}% 52% / 0.34)`,
    blobB: `hsl(${h2} ${Math.max(40, s - 8)}% 48% / 0.24)`,
    blobC: `hsl(${h3} ${Math.max(42, s - 6)}% 44% / 0.22)`,
  };
}

export const DEFAULT_AURORA_PALETTE: ArtworkAuroraPalette = deriveAuroraFromAccent(DEFAULT_ARTWORK_ACCENT);

function extractColors(pixels: ArrayLike<number>): ArtworkAuroraPalette {
  const quadrants = [
    { r: 0, g: 0, b: 0, count: 0 },
    { r: 0, g: 0, b: 0, count: 0 },
    { r: 0, g: 0, b: 0, count: 0 },
  ];
  const pixelCount = Math.floor(pixels.length / 4);
  const step = Math.max(1, Math.floor(pixelCount / 160));
  for (let i = 0; i < pixelCount; i += step) {
    const offset = i * 4;
    const alpha = pixels[offset + 3] ?? 255;
    if (alpha < 150) continue;
    const bucket = quadrants[i % 3]!;
    bucket.r += pixels[offset] ?? 0;
    bucket.g += pixels[offset + 1] ?? 0;
    bucket.b += pixels[offset + 2] ?? 0;
    bucket.count += 1;
  }

  const toColor = (bucket: { r: number; g: number; b: number; count: number }, fallback: string, opacity: number) => {
    if (!bucket.count) return fallback;
    const r = Math.round(bucket.r / bucket.count);
    const g = Math.round(bucket.g / bucket.count);
    const b = Math.round(bucket.b / bucket.count);
    // Avoid ultra-dark muddy blobs by lifting channels slightly.
    const lift = Math.max(0, 68 - Math.max(r, g, b));
    return `rgb(${Math.min(245, r + lift)} ${Math.min(245, g + lift)} ${Math.min(245, b + lift)} / ${opacity})`;
  };

  return {
    blobA: toColor(quadrants[0]!, DEFAULT_AURORA_PALETTE.blobA, 0.36),
    blobB: toColor(quadrants[1]!, DEFAULT_AURORA_PALETTE.blobB, 0.28),
    blobC: toColor(quadrants[2]!, DEFAULT_AURORA_PALETTE.blobC, 0.24),
  };
}

async function sampleAurora(blob: Blob): Promise<ArtworkAuroraPalette> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    return DEFAULT_AURORA_PALETTE;
  }
  let bitmap: ImageBitmap | undefined;
  const canvas = document.createElement('canvas');
  canvas.width = 24;
  canvas.height = 24;
  try {
    bitmap = await createImageBitmap(blob);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return DEFAULT_AURORA_PALETTE;
    ctx.drawImage(bitmap, 0, 0, 24, 24);
    return extractColors(ctx.getImageData(0, 0, 24, 24).data);
  } catch {
    return DEFAULT_AURORA_PALETTE;
  } finally {
    bitmap?.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function getArtworkAuroraColors(artworkId: string): Promise<ArtworkAuroraPalette> {
  const cached = auroraCache.get(artworkId);
  if (cached) return cached;

  const pending = getArtwork(artworkId)
    .then((record) => record ? sampleAurora(record.blob) : DEFAULT_AURORA_PALETTE)
    .catch(() => DEFAULT_AURORA_PALETTE);

  auroraCache.set(artworkId, pending);
  if (auroraCache.size > 96) {
    const oldest = auroraCache.keys().next().value;
    if (oldest !== undefined) auroraCache.delete(oldest);
  }
  return pending;
}

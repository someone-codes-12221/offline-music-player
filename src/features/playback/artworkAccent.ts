import { getArtwork } from '../../services/library/database';

export interface ArtworkAccent {
  hue: number;
  saturation: number;
}

export const DEFAULT_ARTWORK_ACCENT: ArtworkAccent = Object.freeze({
  hue: 25,
  saturation: 63,
});

const SAMPLE_SIZE = 32;
const HUE_BIN_COUNT = 24;
const artworkAccentCache = new Map<string, Promise<ArtworkAccent>>();

interface HueBin {
  weight: number;
  hueX: number;
  hueY: number;
  saturationWeight: number;
}

function rgbToHsl(red: number, green: number, blue: number): [number, number, number] {
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  const lightness = (max + min) / 2;

  if (delta === 0) return [0, 0, lightness];

  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  let hue = 0;

  if (max === red) hue = 60 * (((green - blue) / delta) % 6);
  else if (max === green) hue = 60 * ((blue - red) / delta + 2);
  else hue = 60 * ((red - green) / delta + 4);

  if (hue < 0) hue += 360;
  return [hue, saturation, lightness];
}

/**
 * Selects a representative, visible hue from sampled RGBA pixels.
 * Neutral, almost-black and almost-white samples are ignored so grayscale
 * covers use the application's regular accent instead of a muddy average.
 */
export function selectArtworkAccent(pixels: ArrayLike<number>): ArtworkAccent {
  const bins: HueBin[] = Array.from({ length: HUE_BIN_COUNT }, () => ({
    weight: 0,
    hueX: 0,
    hueY: 0,
    saturationWeight: 0,
  }));

  const pixelCount = Math.floor(pixels.length / 4);
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const offset = pixel * 4;
    const alpha = Number(pixels[offset + 3] ?? 255) / 255;
    if (alpha < 0.65) continue;

    const red = Number(pixels[offset] ?? 0) / 255;
    const green = Number(pixels[offset + 1] ?? 0) / 255;
    const blue = Number(pixels[offset + 2] ?? 0) / 255;
    const [hue, saturation, lightness] = rgbToHsl(red, green, blue);

    if (saturation < 0.18 || lightness < 0.09 || lightness > 0.94) continue;

    const tonalWeight = 1 - Math.min(0.75, Math.abs(lightness - 0.56) * 1.2);
    const weight = saturation * tonalWeight;
    const binIndex = Math.min(HUE_BIN_COUNT - 1, Math.floor(hue / 15));
    const bin = bins[binIndex];
    if (!bin) continue;

    const angle = hue * Math.PI / 180;
    bin.weight += weight;
    bin.hueX += Math.cos(angle) * weight;
    bin.hueY += Math.sin(angle) * weight;
    bin.saturationWeight += saturation * weight;
  }

  const winner = bins.reduce<HueBin | undefined>(
    (best, bin) => !best || bin.weight > best.weight ? bin : best,
    undefined,
  );
  if (!winner || winner.weight < 0.25) return DEFAULT_ARTWORK_ACCENT;

  const hue = (Math.round((Math.atan2(winner.hueY, winner.hueX) * 180 / Math.PI + 360) % 360) + 360) % 360;
  const averageSaturation = winner.saturationWeight / winner.weight;
  const saturation = Math.round(Math.min(68, Math.max(42, averageSaturation * 90)));

  return { hue, saturation };
}

type ArtworkDrawable = HTMLImageElement | ImageBitmap;

async function loadDrawable(blob: Blob): Promise<{ image: ArtworkDrawable; dispose: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return { image: bitmap, dispose: () => bitmap.close() };
    } catch {
      // Fall back to an object URL when ImageBitmap decoding is unavailable for this file.
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Album artwork could not be decoded.'));
      image.src = objectUrl;
    });
    return { image, dispose: () => URL.revokeObjectURL(objectUrl) };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

async function sampleArtwork(blob: Blob): Promise<ArtworkAccent> {
  const drawable = await loadDrawable(blob);
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_SIZE;
  canvas.height = SAMPLE_SIZE;

  try {
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return DEFAULT_ARTWORK_ACCENT;

    const scale = Math.max(SAMPLE_SIZE / drawable.image.width, SAMPLE_SIZE / drawable.image.height);
    const width = drawable.image.width * scale;
    const height = drawable.image.height * scale;
    context.drawImage(
      drawable.image,
      (SAMPLE_SIZE - width) / 2,
      (SAMPLE_SIZE - height) / 2,
      width,
      height,
    );

    return selectArtworkAccent(context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data);
  } finally {
    drawable.dispose();
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Reads local artwork and extracts its accent asynchronously.
 * Results are cached by artwork ID; failures and missing covers use the app accent.
 */
export function getArtworkAccent(artworkId: string): Promise<ArtworkAccent> {
  const cached = artworkAccentCache.get(artworkId);
  if (cached) return cached;

  const pending = getArtwork(artworkId)
    .then((record) => record ? sampleArtwork(record.blob) : DEFAULT_ARTWORK_ACCENT)
    .catch(() => DEFAULT_ARTWORK_ACCENT);

  artworkAccentCache.set(artworkId, pending);
  if (artworkAccentCache.size > 128) {
    const oldestKey = artworkAccentCache.keys().next().value;
    if (oldestKey !== undefined) artworkAccentCache.delete(oldestKey);
  }

  return pending;
}

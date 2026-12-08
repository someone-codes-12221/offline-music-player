import { useEffect, useRef, useState } from 'react';
import { getArtwork } from '../../services/library/database';
import type { VisualizerPalette, VisualizerSettings, VisualizerStyle } from '../../types/experience';

interface VisualizerCanvasProps {
  analyser: AnalyserNode | null;
  style: VisualizerStyle;
  settings: VisualizerSettings;
  playing: boolean;
  artworkId?: string;
  compact?: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
}

const PALETTES: Record<Exclude<VisualizerPalette, 'artwork' | 'custom'>, [string, string, string]> = {
  copper: ['#d4a17d', '#f0cfad', '#775542'],
  ocean: ['#79b8c4', '#b4e1e4', '#3b6979'],
  forest: ['#9db89c', '#d5dfb5', '#4f7465'],
  sunset: ['#df987d', '#e9c18e', '#9b6275'],
  neon: ['#8ee9d1', '#c5a4ff', '#4d75a4'],
  monochrome: ['#f0f0eb', '#aeb7b0', '#65706d'],
};

function paletteFor(settings: VisualizerSettings, artworkColors: [string, string] | null): [string, string, string] {
  if (settings.monochrome || settings.palette === 'monochrome') return PALETTES.monochrome;
  if (settings.palette === 'custom') return [settings.customPrimary, settings.customSecondary, settings.customPrimary];
  if (settings.palette === 'artwork' && artworkColors) return [artworkColors[0], artworkColors[1], '#59615c'];
  if (settings.palette === 'artwork') return ['#d4a17d', '#78978b', '#586d65'];
  return PALETTES[settings.palette];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function sampleBand(data: Uint8Array, start: number, end: number): number {
  const from = clamp(Math.floor(start), 0, data.length - 1);
  const to = clamp(Math.max(from + 1, Math.floor(end)), from + 1, data.length);
  let total = 0;
  for (let index = from; index < to; index += 1) total += data[index] ?? 0;
  return total / ((to - from) * 255);
}

function drawSpectrum(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: Uint8Array,
  settings: VisualizerSettings,
  colors: [string, string, string],
): void {
  const count = Math.round(clamp(settings.elementCount, 12, 144));
  const gap = clamp(settings.spacing, 0.1, 1.8) * Math.max(1, width / count) * 0.3;
  const barWidth = Math.max(1, (width - gap * (count - 1)) / count);
  const mid = height * (settings.position === 'upper' ? 0.72 : settings.position === 'lower' ? 0.34 : 0.5);
  const maxHeight = height * 0.44 * settings.scale;
  for (let index = 0; index < count; index += 1) {
    const start = Math.pow(index / count, 1.65) * data.length * 0.82;
    const end = Math.pow((index + 1) / count, 1.65) * data.length * 0.82 + 1;
    const amount = clamp(sampleBand(data, start, end) * settings.sensitivity, 0.025, 1);
    const barHeight = Math.max(1, amount * maxHeight);
    const x = index * (barWidth + gap);
    const hue = index / count;
    context.fillStyle = hue < 0.5 ? colors[0] : colors[1];
    context.globalAlpha = clamp(settings.transparency * settings.brightness, 0.1, 1);
    const radius = Math.min(barWidth / 2, 5);
    if (settings.mirror) {
      context.beginPath();
      context.roundRect(x, mid - barHeight, barWidth, barHeight, radius);
      context.roundRect(x, mid, barWidth, barHeight, radius);
      context.fill();
    } else {
      context.beginPath();
      context.roundRect(x, mid - barHeight, barWidth, barHeight, radius);
      context.fill();
    }
  }
  context.globalAlpha = 1;
}

function drawWaveform(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  samples: Uint8Array,
  settings: VisualizerSettings,
  colors: [string, string, string],
  technical = false,
): void {
  const mid = height * (settings.position === 'upper' ? 0.7 : settings.position === 'lower' ? 0.32 : 0.5);
  const amplitude = height * 0.4 * settings.scale * settings.sensitivity;
  if (technical) {
    context.strokeStyle = 'rgba(220,230,222,0.12)';
    context.lineWidth = 1;
    for (let x = 0; x <= width; x += width / 12) {
      context.beginPath(); context.moveTo(x, 0); context.lineTo(x, height); context.stroke();
    }
    for (let y = 0; y <= height; y += height / 6) {
      context.beginPath(); context.moveTo(0, y); context.lineTo(width, y); context.stroke();
    }
    context.strokeStyle = 'rgba(212,161,125,0.2)';
    context.beginPath(); context.moveTo(0, mid); context.lineTo(width, mid); context.stroke();
  }
  context.beginPath();
  for (let index = 0; index < samples.length; index += 1) {
    const x = (index / (samples.length - 1)) * width;
    const sample = ((samples[index] ?? 128) - 128) / 128;
    const y = mid + sample * amplitude;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.strokeStyle = colors[0];
  context.lineWidth = settings.lineThickness * (technical ? 1.25 : 1);
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.shadowBlur = technical ? 6 : 12;
  context.shadowColor = colors[0];
  context.globalAlpha = clamp(settings.brightness * settings.transparency, 0.15, 1);
  context.stroke();
  if (settings.mirror && !technical) {
    context.save();
    context.translate(0, mid * 2);
    context.scale(1, -1);
    context.globalAlpha *= 0.34;
    context.stroke();
    context.restore();
  }
  context.shadowBlur = 0;
  context.globalAlpha = 1;
}

function drawRadial(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: Uint8Array,
  settings: VisualizerSettings,
  colors: [string, string, string],
): void {
  const count = Math.round(clamp(settings.elementCount, 18, 160));
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.2 * settings.scale;
  const outer = Math.min(width, height) * 0.4 * settings.scale;
  context.lineCap = 'round';
  for (let index = 0; index < count; index += 1) {
    const value = sampleBand(data, index * data.length / count, (index + 1) * data.length / count);
    const length = Math.max(1, value * (outer - radius) * settings.sensitivity);
    const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
    const x1 = cx + Math.cos(angle) * radius;
    const y1 = cy + Math.sin(angle) * radius;
    const x2 = cx + Math.cos(angle) * (radius + length);
    const y2 = cy + Math.sin(angle) * (radius + length);
    context.strokeStyle = index % 2 ? colors[0] : colors[1];
    context.lineWidth = settings.lineThickness * clamp(0.65 + value, 0.7, 2.2);
    context.globalAlpha = clamp(settings.brightness * settings.transparency, 0.18, 1);
    context.beginPath(); context.moveTo(x1, y1); context.lineTo(x2, y2); context.stroke();
    if (settings.radialSymmetry && index % 2 === 0) {
      const opposite = angle + Math.PI;
      context.beginPath();
      context.moveTo(cx + Math.cos(opposite) * radius, cy + Math.sin(opposite) * radius);
      context.lineTo(cx + Math.cos(opposite) * (radius + length), cy + Math.sin(opposite) * (radius + length));
      context.stroke();
    }
  }
  context.globalAlpha = 1;
  context.fillStyle = colors[2];
  context.beginPath(); context.arc(cx, cy, radius * 0.62, 0, Math.PI * 2); context.fill();
}

function drawParticles(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: Uint8Array,
  settings: VisualizerSettings,
  colors: [string, string, string],
  particles: Particle[],
  elapsed: number,
): void {
  const count = Math.round(clamp(settings.elementCount * settings.density, 12, 180));
  while (particles.length < count) {
    const index = particles.length;
    const angle = index * 2.399963;
    const radius = 0.08 + ((index * 37) % 100) / 145;
    particles.push({
      x: 0.5 + Math.cos(angle) * radius * 0.8,
      y: 0.5 + Math.sin(angle) * radius * 0.8,
      vx: Math.cos(angle) * 0.0007,
      vy: Math.sin(angle) * 0.0007,
      radius: 1.1 + ((index * 19) % 18) / 10,
    });
  }
  if (particles.length > count) particles.length = count;
  const centerX = width / 2;
  const centerY = height / 2;
  for (let index = 0; index < particles.length; index += 1) {
    const particle = particles[index];
    if (!particle) continue;
    const intensity = sampleBand(data, index * data.length / count, (index + 1) * data.length / count);
    const push = (0.15 + intensity * settings.sensitivity) * 0.00045 * settings.speed;
    const dx = particle.x - 0.5;
    const dy = particle.y - 0.5;
    const length = Math.max(0.05, Math.hypot(dx, dy));
    particle.vx += (dx / length) * push;
    particle.vy += (dy / length) * push;
    particle.vx += Math.sin(elapsed * 0.0002 + index) * 0.000025;
    particle.vy += Math.cos(elapsed * 0.00017 + index * 0.7) * 0.000025;
    particle.vx *= 0.985;
    particle.vy *= 0.985;
    particle.x += particle.vx;
    particle.y += particle.vy;
    if (particle.x < 0.03 || particle.x > 0.97) particle.vx *= -0.9;
    if (particle.y < 0.06 || particle.y > 0.94) particle.vy *= -0.9;
    context.beginPath();
    context.arc(centerX + (particle.x - 0.5) * width * settings.scale, centerY + (particle.y - 0.5) * height * settings.scale, particle.radius * (0.65 + intensity * settings.sensitivity), 0, Math.PI * 2);
    context.fillStyle = index % 3 === 0 ? colors[1] : colors[0];
    context.globalAlpha = clamp((0.22 + intensity) * settings.brightness * settings.transparency, 0.1, 0.95);
    context.shadowBlur = 6 + intensity * 15;
    context.shadowColor = colors[0];
    context.fill();
  }
  context.shadowBlur = 0;
  context.globalAlpha = 1;
}

function drawFluid(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: Uint8Array,
  samples: Uint8Array,
  settings: VisualizerSettings,
  colors: [string, string, string],
  elapsed: number,
): void {
  const energy = sampleBand(data, 0, data.length) * settings.sensitivity;
  const gradient = context.createRadialGradient(width * 0.5, height * 0.5, 0, width * 0.5, height * 0.5, Math.max(width, height) * 0.6);
  gradient.addColorStop(0, colors[0]);
  gradient.addColorStop(0.45, colors[2]);
  gradient.addColorStop(1, 'rgba(8,10,10,0)');
  context.fillStyle = gradient;
  context.globalAlpha = clamp((0.12 + energy * 0.22) * settings.brightness * settings.transparency, 0.04, 0.5);
  context.fillRect(0, 0, width, height);
  context.globalAlpha = 1;
  for (let layer = 0; layer < 5; layer += 1) {
    context.beginPath();
    const base = height * (0.33 + layer * 0.085);
    for (let x = 0; x <= width; x += Math.max(4, width / 110)) {
      const sampleIndex = Math.floor((x / width) * (samples.length - 1));
      const wave = ((samples[sampleIndex] ?? 128) - 128) / 128;
      const low = sampleBand(data, layer * data.length / 5, (layer + 1) * data.length / 5);
      const y = base + wave * height * (0.08 + low * 0.16) * settings.sensitivity * settings.scale
        + Math.sin((x / width) * 8 + elapsed * 0.00035 * settings.speed + layer) * height * 0.018;
      if (x === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.strokeStyle = layer % 2 ? colors[1] : colors[0];
    context.lineWidth = settings.lineThickness * (1.1 - layer * 0.11);
    context.globalAlpha = clamp(settings.transparency * (0.32 + energy * 0.42) * settings.brightness, 0.1, 0.85);
    context.stroke();
  }
  context.globalAlpha = 1;
}

function drawAlbumReactive(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: Uint8Array,
  settings: VisualizerSettings,
  colors: [string, string, string],
  image: HTMLImageElement | null,
): void {
  const energy = clamp(sampleBand(data, 0, data.length) * settings.sensitivity, 0, 1);
  if (image?.complete && image.naturalWidth > 0) {
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight) * (1.01 + energy * 0.035);
    const drawWidth = image.naturalWidth * scale;
    const drawHeight = image.naturalHeight * scale;
    context.globalAlpha = clamp(0.25 + settings.transparency * 0.4, 0.15, 0.68);
    context.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
    context.globalAlpha = 1;
  }
  const glow = context.createRadialGradient(width * 0.5, height * 0.5, height * 0.04, width * 0.5, height * 0.5, height * (0.36 + energy * 0.23));
  glow.addColorStop(0, colors[0]);
  glow.addColorStop(0.55, colors[1]);
  glow.addColorStop(1, 'rgba(9,11,11,0)');
  context.fillStyle = glow;
  context.globalAlpha = clamp((0.12 + energy * 0.5) * settings.brightness, 0.06, 0.55);
  context.fillRect(0, 0, width, height);
  context.globalAlpha = 1;
  if (settings.showSpectrumOverlay) drawSpectrum(context, width, height, data, settings, colors);
}

export function VisualizerCanvas({
  analyser,
  style,
  settings,
  playing,
  artworkId,
  compact = false,
}: VisualizerCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<Particle[]>([]);
  const artworkRef = useRef<HTMLImageElement | null>(null);
  const [artworkColors, setArtworkColors] = useState<{ artworkId: string; colors: [string, string] } | null>(null);

  useEffect(() => {
    let url: string | undefined;
    let cancelled = false;
    artworkRef.current = null;
    if (!artworkId) return () => { cancelled = true; };
    void getArtwork(artworkId).then((record) => {
      if (!record || cancelled) return;
      url = URL.createObjectURL(record.blob);
      const image = new Image();
      image.onload = () => {
        if (cancelled) return;
        artworkRef.current = image;
        try {
          const sample = document.createElement('canvas');
          sample.width = 8; sample.height = 8;
          const sampleContext = sample.getContext('2d', { willReadFrequently: true });
          if (!sampleContext) return;
          sampleContext.drawImage(image, 0, 0, 8, 8);
          const pixels = sampleContext.getImageData(0, 0, 8, 8).data;
          let r = 0; let g = 0; let b = 0; let count = 0;
          for (let i = 0; i < pixels.length; i += 4) {
            r += pixels[i] ?? 0; g += pixels[i + 1] ?? 0; b += pixels[i + 2] ?? 0; count += 1;
          }
          const main = 'rgb(' + Math.round(r / count) + ',' + Math.round(g / count) + ',' + Math.round(b / count) + ')';
          setArtworkColors({ artworkId, colors: [main, 'rgba(212,161,125,0.9)'] });
        } catch { /* Retain the neutral fallback palette. */ }
      };
      image.src = url;
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      artworkRef.current = null;
      if (url) URL.revokeObjectURL(url);
    };
  }, [artworkId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    let frame = 0;
    let visible = document.visibilityState !== 'hidden';
    let width = 0;
    let height = 0;
    let lastFrameTime = 0;
    const frequency = analyser ? new Uint8Array(analyser.frequencyBinCount) : new Uint8Array(0);
    const waveform = analyser ? new Uint8Array(analyser.fftSize) : new Uint8Array(0);
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const sampledColors = artworkColors && artworkColors.artworkId === artworkId ? artworkColors.colors : null;
    const colors = paletteFor(settings, sampledColors);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, compact ? 1.25 : 1.6);
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw(performance.now());
    };

    const draw = (time: number) => {
      if (!context || !width || !height) return;
      const elapsed = time || performance.now();
      context.clearRect(0, 0, width, height);
      if (!analyser) return;
      analyser.getByteFrequencyData(frequency);
      analyser.getByteTimeDomainData(waveform);
      context.save();
      const scale = settings.scale;
      if (scale !== 1) {
        context.translate(width / 2, height / 2);
        context.scale(scale, scale);
        context.translate(-width / 2, -height / 2);
      }
      if (style === 'spectrum-bars') drawSpectrum(context, width, height, frequency, settings, colors);
      else if (style === 'waveform') drawWaveform(context, width, height, waveform, settings, colors);
      else if (style === 'oscilloscope') drawWaveform(context, width, height, waveform, settings, colors, true);
      else if (style === 'radial') drawRadial(context, width, height, frequency, settings, colors);
      else if (style === 'particles') drawParticles(context, width, height, frequency, settings, colors, particlesRef.current, elapsed);
      else if (style === 'fluid') drawFluid(context, width, height, frequency, waveform, settings, colors, elapsed);
      else drawAlbumReactive(context, width, height, frequency, settings, colors, artworkRef.current);
      if (settings.showSpectrumOverlay && style !== 'spectrum-bars' && style !== 'album-reactive') {
        drawSpectrum(context, width, height, frequency, { ...settings, brightness: settings.brightness * 0.62 }, colors);
      }
      context.restore();
    };

    const stop = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
    const animate = (time: number) => {
      if (!visible || document.visibilityState === 'hidden' || !playing || !settings.enabled || !settings.audioReactive) {
        stop();
        return;
      }
      const targetFrameMs = compact ? 1000 / 30 : 1000 / 45;
      if (!lastFrameTime || time - lastFrameTime >= targetFrameMs) {
        draw(time);
        lastFrameTime = time;
      }
      frame = requestAnimationFrame(animate);
    };
    const onVisibility = () => {
      visible = document.visibilityState !== 'hidden';
      if (!visible) stop();
      else if (playing && !reducedMotion) { lastFrameTime = 0; frame = requestAnimationFrame(animate); }
    };
    const observer = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        if (!visible) stop();
        else if (playing && !reducedMotion && !frame) frame = requestAnimationFrame(animate);
      }, { threshold: 0.01 })
      : undefined;
    observer?.observe(canvas);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('resize', resize, { passive: true });
    resize();

    if (reducedMotion || !settings.audioReactive) {
      draw(performance.now());
    } else if (playing && analyser) {
      frame = requestAnimationFrame(animate);
    }

    return () => {
      stop();
      observer?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', resize);
    };
  }, [analyser, artworkColors, compact, playing, settings, style, artworkId]);

  return <canvas ref={canvasRef} className={'visualizer-canvas' + (compact ? ' visualizer-canvas--compact' : '')} aria-label={style + ' real-time audio visualizer'} />;
}

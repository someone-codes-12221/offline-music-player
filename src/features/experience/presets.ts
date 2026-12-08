import {
  DEFAULT_LYRICS_SETTINGS,
  DEFAULT_VISUALIZER_SETTINGS,
  type ExperiencePreset,
  type LyricsSettings,
  type VisualizerSettings,
} from '../../types/experience';

export const VISUALIZER_PRESETS: Array<{ id: string; name: string; settings: VisualizerSettings }> = [
  { id: 'atmospheric', name: 'Atmospheric', settings: { ...DEFAULT_VISUALIZER_SETTINGS, style: 'fluid', palette: 'artwork', density: 0.72, brightness: 0.72, background: 'soft-gradient', scale: 1.08 } },
  { id: 'minimal', name: 'Minimal', settings: { ...DEFAULT_VISUALIZER_SETTINGS, style: 'waveform', palette: 'monochrome', monochrome: true, elementCount: 52, lineThickness: 1.5, brightness: 0.65, background: 'transparent' } },
  { id: 'retro', name: 'Retro', settings: { ...DEFAULT_VISUALIZER_SETTINGS, style: 'oscilloscope', palette: 'neon', elementCount: 72, lineThickness: 2.5, background: 'obsidian', showSpectrumOverlay: true } },
  { id: 'spectrum', name: 'Spectrum', settings: { ...DEFAULT_VISUALIZER_SETTINGS, style: 'spectrum-bars', palette: 'copper', elementCount: 64, spacing: 0.35, mirror: true, showSpectrumOverlay: false } },
  { id: 'organic', name: 'Organic', settings: { ...DEFAULT_VISUALIZER_SETTINGS, style: 'particles', palette: 'forest', elementCount: 92, density: 0.86, sensitivity: 1.3, background: 'soft-gradient' } },
  { id: 'neon', name: 'Neon', settings: { ...DEFAULT_VISUALIZER_SETTINGS, style: 'radial', palette: 'neon', elementCount: 72, radialSymmetry: true, brightness: 1.2, scale: 1.12 } },
  { id: 'monochrome', name: 'Monochrome', settings: { ...DEFAULT_VISUALIZER_SETTINGS, style: 'album-reactive', palette: 'monochrome', monochrome: true, showSpectrumOverlay: true, brightness: 0.68 } },
  { id: 'experimental', name: 'Experimental', settings: { ...DEFAULT_VISUALIZER_SETTINGS, style: 'radial', palette: 'sunset', elementCount: 112, radialSymmetry: false, scale: 1.28, sensitivity: 1.5, transparency: 0.7 } },
];

export const LYRICS_PRESETS: Array<{ id: string; name: string; settings: LyricsSettings }> = [
  { id: 'lyrics-cinematic', name: 'Cinematic', settings: { ...DEFAULT_LYRICS_SETTINGS, style: 'cinematic', fontFamily: 'display', fontSize: 48, position: 'center', background: 'artwork' } },
  { id: 'lyrics-paper', name: 'Quiet Paper', settings: { ...DEFAULT_LYRICS_SETTINGS, style: 'minimal', fontFamily: 'serif', fontSize: 32, fontWeight: 400, textColor: '#e6e3dc', highlightColor: '#d4a17d', effects: false, background: 'solid' } },
  { id: 'lyrics-kinetic', name: 'Kinetic', settings: { ...DEFAULT_LYRICS_SETTINGS, style: 'kinetic', fontFamily: 'sans', fontSize: 52, fontWeight: 750, transitionIntensity: 1.1, position: 'lower' } },
  { id: 'lyrics-drift', name: 'Drift', settings: { ...DEFAULT_LYRICS_SETTINGS, style: 'floating', fontFamily: 'display', fontSize: 40, lineSpacing: 1.7, position: 'center', transitionIntensity: 0.6 } },
  { id: 'lyrics-experimental', name: 'Afterimage', settings: { ...DEFAULT_LYRICS_SETTINGS, style: 'experimental', fontFamily: 'mono', fontSize: 34, fontWeight: 600, position: 'upper', transitionIntensity: 1.25 } },
];

export function isCustomPreset(preset: ExperiencePreset): boolean {
  return preset.id.startsWith('custom-');
}

export function makePresetId(): string {
  return 'custom-' + (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2));
}

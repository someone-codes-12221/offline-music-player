export type VisualizerStyle =
  | 'spectrum-bars'
  | 'waveform'
  | 'oscilloscope'
  | 'radial'
  | 'particles'
  | 'fluid'
  | 'album-reactive';

export type VisualizerPalette = 'artwork' | 'copper' | 'ocean' | 'forest' | 'sunset' | 'neon' | 'monochrome' | 'custom';
export type VisualizerBackground = 'obsidian' | 'transparent' | 'artwork' | 'soft-gradient';
export type LyricsStyle = 'kinetic' | 'floating' | 'cinematic' | 'particles' | 'minimal' | 'experimental';
export type LyricsSelectionMode = 'manual' | 'random';
export type LyricsFont = 'display' | 'sans' | 'mono' | 'serif';
export type LyricsBackground = 'atmosphere' | 'solid' | 'artwork' | 'transparent';

export interface VisualizerSettings {
  enabled: boolean;
  style: VisualizerStyle;
  palette: VisualizerPalette;
  customPrimary: string;
  customSecondary: string;
  monochrome: boolean;
  brightness: number;
  sensitivity: number;
  speed: number;
  density: number;
  elementCount: number;
  lineThickness: number;
  spacing: number;
  position: 'center' | 'lower' | 'upper';
  scale: number;
  background: VisualizerBackground;
  transparency: number;
  mirror: boolean;
  radialSymmetry: boolean;
  showSpectrumOverlay: boolean;
  audioReactive: boolean;
  showInNowPlaying: boolean;
}

export interface LyricsSettings {
  selectionMode: LyricsSelectionMode;
  style: LyricsStyle;
  lockedStyle: LyricsStyle | null;
  recentStyles: LyricsStyle[];
  fontFamily: LyricsFont;
  fontSize: number;
  fontWeight: number;
  textColor: string;
  highlightColor: string;
  lineSpacing: number;
  animationSpeed: number;
  transitionIntensity: number;
  position: 'center' | 'upper' | 'lower';
  background: LyricsBackground;
  effects: boolean;
  audioReactive: boolean;
}

export interface ExperienceSettings {
  id: 'main';
  visualizer: VisualizerSettings;
  lyrics: LyricsSettings;
  visualEffectsEnabled: boolean;
}

export interface LyricsLine {
  /** Null marks an unsynchronised line. */
  timeMs: number | null;
  text: string;
}

export interface TrackLyricsRecord {
  trackId: string;
  source: 'embedded' | 'lrc' | 'text';
  synced: boolean;
  lines: LyricsLine[];
  rawText: string;
  metadata: {
    title?: string;
    artist?: string;
    album?: string;
    by?: string;
  };
  updatedAt: string;
}

export type ExperiencePreset =
  | {
      id: string;
      name: string;
      kind: 'visualizer';
      settings: VisualizerSettings;
      createdAt: string;
    }
  | {
      id: string;
      name: string;
      kind: 'lyrics';
      settings: LyricsSettings;
      createdAt: string;
    };

export const DEFAULT_VISUALIZER_SETTINGS: VisualizerSettings = {
  enabled: true,
  style: 'spectrum-bars',
  palette: 'artwork',
  customPrimary: '#d4a17d',
  customSecondary: '#78978b',
  monochrome: false,
  brightness: 0.9,
  sensitivity: 1.15,
  speed: 1,
  density: 0.72,
  elementCount: 56,
  lineThickness: 2,
  spacing: 0.55,
  position: 'center',
  scale: 1,
  background: 'obsidian',
  transparency: 0.88,
  mirror: false,
  radialSymmetry: false,
  showSpectrumOverlay: false,
  audioReactive: true,
  showInNowPlaying: false,
};

export const DEFAULT_LYRICS_SETTINGS: LyricsSettings = {
  selectionMode: 'manual',
  style: 'cinematic',
  lockedStyle: null,
  recentStyles: [],
  fontFamily: 'display',
  fontSize: 42,
  fontWeight: 500,
  textColor: '#f1f0eb',
  highlightColor: '#e5b18c',
  lineSpacing: 1.35,
  animationSpeed: 1,
  transitionIntensity: 0.7,
  position: 'center',
  background: 'atmosphere',
  effects: true,
  audioReactive: true,
};

export const DEFAULT_EXPERIENCE_SETTINGS: ExperienceSettings = {
  id: 'main',
  visualizer: DEFAULT_VISUALIZER_SETTINGS,
  lyrics: DEFAULT_LYRICS_SETTINGS,
  visualEffectsEnabled: true,
};

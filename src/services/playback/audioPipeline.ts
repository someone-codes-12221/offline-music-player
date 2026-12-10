import type { EqualizerPresetId } from '../../types/music';

export interface EqualizerBandSpec {
  readonly frequency: number;
  readonly label: string;
  readonly type: BiquadFilterType;
}

export const EQUALIZER_BANDS: readonly EqualizerBandSpec[] = [
  { frequency: 60, label: '60Hz', type: 'lowshelf' },
  { frequency: 230, label: '230Hz', type: 'peaking' },
  { frequency: 910, label: '910Hz', type: 'peaking' },
  { frequency: 3600, label: '3.6kHz', type: 'peaking' },
  { frequency: 14000, label: '14kHz', type: 'highshelf' },
];

export const EQUALIZER_PRESETS: Readonly<Record<Exclude<EqualizerPresetId, 'custom'>, readonly [number, number, number, number, number]>> = {
  flat: [0, 0, 0, 0, 0],
  'bass-boost': [6, 4, 0, -1, -1],
  vocal: [-2, 1, 4.5, 3.5, 0],
  'treble-boost': [-1, 0, 1, 4, 6],
  warm: [3.5, 2, 0, -1, -2],
};

export const EQUALIZER_PRESET_LABELS: Readonly<Record<EqualizerPresetId, string>> = {
  flat: 'Flat',
  'bass-boost': 'Bass Boost',
  vocal: 'Vocal',
  'treble-boost': 'Treble',
  warm: 'Warm',
  custom: 'Custom',
};

type BrowserAudioContextCtor = typeof AudioContext;

function getAudioContextConstructor(): BrowserAudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const candidate = window.AudioContext
    ?? (window as Window & { webkitAudioContext?: BrowserAudioContextCtor }).webkitAudioContext;
  return typeof candidate === 'function' ? candidate : null;
}

/**
 * Manages the optional Web Audio API graph:
 * per-deck gain nodes -> 5-band equalizer -> master volume ramp -> analyser.
 */
export class WebAudioPipeline {
  readonly context: AudioContext;
  private readonly deckGains: [GainNode, GainNode];
  private readonly filters: BiquadFilterNode[];
  private readonly masterGain: GainNode;
  private readonly analyser: AnalyserNode;
  private readonly frequencyBuffer: Uint8Array<ArrayBuffer>;
  private smoothedEnergy = 0;

  private constructor(
    context: AudioContext,
    deckGains: [GainNode, GainNode],
    filters: BiquadFilterNode[],
    masterGain: GainNode,
    analyser: AnalyserNode,
  ) {
    this.context = context;
    this.deckGains = deckGains;
    this.filters = filters;
    this.masterGain = masterGain;
    this.analyser = analyser;
    this.frequencyBuffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
  }

  static tryCreate(elements: [HTMLAudioElement, HTMLAudioElement]): WebAudioPipeline | null {
    const Ctor = getAudioContextConstructor();
    if (!Ctor) return null;

    let context: AudioContext | undefined;
    try {
      context = new Ctor();
      if (typeof context.createMediaElementSource !== 'function') {
        void context.close().catch(() => undefined);
        return null;
      }

      const deckGain0 = context.createGain();
      const deckGain1 = context.createGain();
      deckGain0.gain.value = 1;
      deckGain1.gain.value = 0;

      const filters = EQUALIZER_BANDS.map((spec) => {
        const filter = context!.createBiquadFilter();
        filter.type = spec.type;
        filter.frequency.value = spec.frequency;
        filter.Q.value = spec.type === 'peaking' ? 1.1 : 0.707;
        filter.gain.value = 0;
        return filter;
      });

      const masterGain = context.createGain();
      const analyser = context.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;

      const source0 = context.createMediaElementSource(elements[0]);
      const source1 = context.createMediaElementSource(elements[1]);
      source0.connect(deckGain0);
      source1.connect(deckGain1);

      const firstFilter = filters[0]!;
      deckGain0.connect(firstFilter);
      deckGain1.connect(firstFilter);

      for (let index = 0; index < filters.length - 1; index += 1) {
        filters[index]!.connect(filters[index + 1]!);
      }
      filters[filters.length - 1]!.connect(masterGain);
      masterGain.connect(analyser);
      analyser.connect(context.destination);

      // Keep element hardware gain at unity while Web Audio drives fade envelopes.
      elements[0].volume = 1;
      elements[1].volume = 1;

      return new WebAudioPipeline(context, [deckGain0, deckGain1], filters, masterGain, analyser);
    } catch {
      if (context) void context.close().catch(() => undefined);
      return null;
    }
  }

  resume(): void {
    if (this.context.state === 'suspended') {
      void this.context.resume().catch(() => undefined);
    }
  }

  applyEqualizer(enabled: boolean, bands: readonly number[]): void {
    const now = this.context.currentTime;
    this.filters.forEach((filter, index) => {
      const targetGain = enabled ? Math.max(-12, Math.min(12, bands[index] ?? 0)) : 0;
      filter.gain.setTargetAtTime(targetGain, now, 0.025);
    });
  }

  setDeckGain(deckIndex: 0 | 1, gain: number): void {
    const safeGain = Math.max(0, Math.min(1, gain));
    const gainParam = this.deckGains[deckIndex].gain;
    const now = this.context.currentTime;
    gainParam.cancelScheduledValues(now);
    gainParam.setValueAtTime(safeGain, now);
  }

  setMasterVolume(targetVolume: number, rampSeconds = 0, startFrom?: number): void {
    const safeTarget = Math.max(0, Math.min(1, targetVolume));
    const gainParam = this.masterGain.gain;
    const now = this.context.currentTime;
    gainParam.cancelScheduledValues(now);
    if (rampSeconds > 0) {
      const initial = startFrom !== undefined ? Math.max(0, Math.min(1, startFrom)) : gainParam.value;
      gainParam.setValueAtTime(initial, now);
      gainParam.linearRampToValueAtTime(safeTarget, now + rampSeconds);
    } else {
      gainParam.setValueAtTime(safeTarget, now);
    }
  }

  getAudioEnergy(): number {
    this.analyser.getByteFrequencyData(this.frequencyBuffer);
    const len = this.frequencyBuffer.length;
    if (!len) return 0;

    // Emphasize low-mid kick/bass + vocal clarity bins for a musical pulse.
    const focusBins = Math.min(len, 24);
    let weightedSum = 0;
    let totalWeight = 0;
    for (let i = 0; i < focusBins; i += 1) {
      const weight = i < 8 ? 1.35 : 1;
      weightedSum += ((this.frequencyBuffer[i] ?? 0) / 255) * weight;
      totalWeight += weight;
    }
    const instant = totalWeight > 0 ? weightedSum / totalWeight : 0;
    this.smoothedEnergy = this.smoothedEnergy * 0.65 + instant * 0.35;
    return Math.min(1, Math.max(0, this.smoothedEnergy * 1.35));
  }

  destroy(): void {
    try {
      this.masterGain.disconnect();
      this.analyser.disconnect();
      void this.context.close().catch(() => undefined);
    } catch {
      // Closing an unstarted AudioContext can throw in some browsers.
    }
  }
}

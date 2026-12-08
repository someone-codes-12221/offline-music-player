import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Maximize2, Minimize2, Music2, Pause, Play, SkipBack, SkipForward, SlidersHorizontal, Sparkles, Volume2 } from 'lucide-react';
import { usePlayback } from '../playback/PlaybackContext';
import {
  DEFAULT_VISUALIZER_SETTINGS,
  type ExperiencePreset,
  type VisualizerSettings,
  type VisualizerStyle,
} from '../../types/experience';
import { getExperiencePresets, getExperienceSettings, saveExperiencePreset, saveExperienceSettings, deleteExperiencePreset } from '../../services/experience/experienceStore';
import { makePresetId, VISUALIZER_PRESETS } from './presets';
import { VisualizerCanvas } from './VisualizerCanvas';
import './experience.css';

const STYLE_LABELS: Record<VisualizerStyle, string> = {
  'spectrum-bars': 'Spectrum bars',
  waveform: 'Waveform',
  oscilloscope: 'Oscilloscope',
  radial: 'Circular / radial',
  particles: 'Particle field',
  fluid: 'Fluid / abstract',
  'album-reactive': 'Album art reactive',
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'The setting could not be saved locally.';
}

export function VisualizerStudio() {
  const { service, state, currentTrack, openNowPlaying } = usePlayback();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [settings, setSettings] = useState<VisualizerSettings>(DEFAULT_VISUALIZER_SETTINGS);
  const [visualEffectsEnabled, setVisualEffectsEnabled] = useState(true);
  const [customPresets, setCustomPresets] = useState<ExperiencePreset[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState('atmospheric');
  const [presetName, setPresetName] = useState('');
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [analysisMessage, setAnalysisMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isImmersive, setIsImmersive] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    void Promise.all([getExperienceSettings(), getExperiencePresets()]).then(([saved, presets]) => {
      if (!active) return;
      setSettings(saved.visualizer);
      setVisualEffectsEnabled(saved.visualEffectsEnabled);
      setCustomPresets(presets);
      const requestedSettings = searchParams.get('view') === 'settings';
      setSelectedPresetId(requestedSettings ? '' : 'atmospheric');
      setLoading(false);
    }).catch((error: unknown) => {
      if (active) {
        setMessage(errorText(error));
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [searchParams]);

  useEffect(() => {
    const onFullscreenChange = () => setIsImmersive(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const presets = useMemo(() => [
    ...VISUALIZER_PRESETS.map((preset) => ({ ...preset, kind: 'builtin' as const })),
    ...customPresets.filter((preset): preset is Extract<ExperiencePreset, { kind: 'visualizer' }> => preset.kind === 'visualizer')
      .map((preset) => ({ id: preset.id, name: preset.name, settings: preset.settings, kind: 'custom' as const })),
  ], [customPresets]);

  const updateSettings = async (patch: Partial<VisualizerSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    setSaving(true);
    try {
      const experience = await getExperienceSettings();
      await saveExperienceSettings({ ...experience, visualizer: next });
      setMessage('');
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const applyPreset = (id: string) => {
    const selected = presets.find((preset) => preset.id === id);
    if (!selected) return;
    setSelectedPresetId(id);
    void updateSettings(selected.settings);
    setPresetName(selected.name);
  };

  const enableAnalysis = async () => {
    setAnalysisMessage('Connecting the existing player to the audio analyser…');
    try {
      const result = await service.resumeAudioAnalysis();
      setAnalyser(result);
      setAnalysisMessage(result
        ? 'Live audio analysis is active. The same player continues to output sound.'
        : 'Real-time analysis is not available in this browser. Music playback is unaffected.');
    } catch {
      setAnalyser(null);
      setAnalysisMessage('The browser could not start audio analysis. Music playback is unaffected.');
    }
  };

  const savePreset = async () => {
    const name = presetName.trim();
    if (!name) { setMessage('Enter a name for this preset first.'); return; }
    const preset: ExperiencePreset = {
      id: makePresetId(),
      name,
      kind: 'visualizer',
      settings: { ...settings },
      createdAt: new Date().toISOString(),
    };
    try {
      await saveExperiencePreset(preset);
      const next = await getExperiencePresets();
      setCustomPresets(next);
      setSelectedPresetId(preset.id);
      setMessage('Preset saved on this device.');
    } catch (error) { setMessage(errorText(error)); }
  };

  const renamePreset = async () => {
    const existing = customPresets.find((preset) => preset.id === selectedPresetId && preset.kind === 'visualizer');
    const name = presetName.trim();
    if (!existing || !name) return;
    const renamed: ExperiencePreset = { ...existing, name };
    try {
      await saveExperiencePreset(renamed);
      setCustomPresets(await getExperiencePresets());
      setMessage('Preset renamed.');
    } catch (error) { setMessage(errorText(error)); }
  };

  const removePreset = async () => {
    const existing = customPresets.find((preset) => preset.id === selectedPresetId && preset.kind === 'visualizer');
    if (!existing) return;
    try {
      await deleteExperiencePreset(existing.id);
      setCustomPresets(await getExperiencePresets());
      setSelectedPresetId('atmospheric');
      setPresetName('Atmospheric');
      await updateSettings(VISUALIZER_PRESETS[0]?.settings ?? DEFAULT_VISUALIZER_SETTINGS);
      setMessage('Custom preset deleted.');
    } catch (error) { setMessage(errorText(error)); }
  };

  const toggleImmersive = async () => {
    if (isImmersive) {
      if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen().catch(() => undefined);
      setIsImmersive(false);
      return;
    }
    setIsImmersive(true);
    const target = document.documentElement as HTMLElement & { requestFullscreen?: () => Promise<void> };
    if (target.requestFullscreen) await target.requestFullscreen().catch(() => undefined);
  };

  const selectedCustom = customPresets.some((preset) => preset.id === selectedPresetId && preset.kind === 'visualizer');
  if (loading) return <div className="experience-page"><p className="eyebrow">VISUALIZER STUDIO</p><p>Opening your local visual settings…</p></div>;

  return (
    <section className={'experience-page visualizer-studio' + (isImmersive ? ' is-immersive' : '')}>
      <header className="experience-header">
        <button type="button" className="experience-back" onClick={() => navigate(-1)} aria-label="Go back"><ArrowLeft size={19} /></button>
        <div><p className="eyebrow">AUDIO EXPERIENCE / 01</p><h1>Visualizer Studio</h1></div>
        <button type="button" className="experience-icon-action" onClick={() => void toggleImmersive()} aria-label={isImmersive ? 'Exit full screen visualizer' : 'Enter full screen visualizer'}>
          {isImmersive ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
        </button>
      </header>

      <div className={'visualizer-stage visualizer-stage--' + settings.background}>
        {settings.enabled && visualEffectsEnabled ? (
          <VisualizerCanvas analyser={analyser} style={settings.style} settings={settings} playing={state.status === 'playing'} artworkId={currentTrack?.artworkId} />
        ) : (
          <div className="visualizer-stage__empty"><Sparkles size={28} /><strong>Visual effects are disabled</strong><span>Turn them back on in the controls below.</span></div>
        )}
        <div className="visualizer-stage__metadata">
          <span className="eyebrow">{STYLE_LABELS[settings.style].toUpperCase()}</span>
          <strong>{currentTrack?.title ?? 'No track selected'}</strong>
          <small>{currentTrack?.artist || 'Start a track to see real audio response'}</small>
        </div>
        {!analyser ? (
          <div className="visualizer-stage__analysis">
            <span>Audio analysis is not connected yet.</span>
            <button type="button" onClick={() => void enableAnalysis()}><Volume2 size={15} /> Enable live analysis</button>
          </div>
        ) : null}
        {analysisMessage ? <p className="experience-status" role="status">{analysisMessage}</p> : null}
      </div>

      <div className="visualizer-transport">
        <span className="visualizer-transport__track">{currentTrack?.title ?? 'Nothing playing'}</span>
        <div>
          <button type="button" aria-label="Previous track" disabled={!currentTrack} onClick={() => void service.skipToPrevious()}><SkipBack size={17} /></button>
          <button type="button" aria-label={state.status === 'playing' ? 'Pause' : 'Play'} disabled={!currentTrack} onClick={() => void (state.status === 'playing' ? service.pause() : service.play())}>
            {state.status === 'playing' ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <button type="button" aria-label="Next track" disabled={!currentTrack} onClick={() => void service.skipToNext()}><SkipForward size={17} /></button>
          <button type="button" aria-label="Open now playing" disabled={!currentTrack} onClick={() => { navigate('/'); openNowPlaying(); }}><Music2 size={17} /></button>
        </div>
      </div>

      <section className="experience-controls" aria-label="Visualizer settings">
        <div className="experience-controls__heading">
          <div><p className="eyebrow">SHAPE THE RESPONSE</p><h2>Presentation</h2></div>
          <label className="experience-switch"><input type="checkbox" checked={settings.enabled} onChange={(event) => void updateSettings({ enabled: event.target.checked })} /><span>Visuals on</span></label>
        </div>
        <label className="experience-check-row"><input type="checkbox" checked={visualEffectsEnabled} onChange={(event) => {
          const enabled = event.target.checked;
          setVisualEffectsEnabled(enabled);
          void getExperienceSettings().then((experience) => saveExperienceSettings({ ...experience, visualEffectsEnabled: enabled })).catch((error: unknown) => setMessage(errorText(error)));
        }} /><span>Allow all visual effects</span></label>

        <div className="experience-field-grid">
          <label className="experience-field"><span>Visualizer</span><select value={settings.style} onChange={(event) => void updateSettings({ style: event.target.value as VisualizerStyle })}>
            {Object.entries(STYLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label className="experience-field"><span>Preset</span><select value={presets.some((preset) => preset.id === selectedPresetId) ? selectedPresetId : ''} onChange={(event) => applyPreset(event.target.value)}>
            <option value="" disabled>Choose preset</option>
            {presets.map((preset) => <option value={preset.id} key={preset.id}>{preset.name}{preset.kind === 'custom' ? ' · Saved' : ''}</option>)}
          </select></label>
          <label className="experience-field"><span>Colour palette</span><select value={settings.palette} onChange={(event) => void updateSettings({ palette: event.target.value as VisualizerSettings['palette'] })}>
            {['artwork', 'copper', 'ocean', 'forest', 'sunset', 'neon', 'monochrome', 'custom'].map((value) => <option value={value} key={value}>{value === 'artwork' ? 'Album artwork' : value[0]?.toUpperCase() + value.slice(1)}</option>)}
          </select></label>
          <label className="experience-field"><span>Background</span><select value={settings.background} onChange={(event) => void updateSettings({ background: event.target.value as VisualizerSettings['background'] })}>
            <option value="obsidian">Obsidian</option><option value="soft-gradient">Soft gradient</option><option value="artwork">Artwork</option><option value="transparent">Transparent</option>
          </select></label>
        </div>

        {settings.palette === 'custom' ? (
          <div className="experience-field-grid experience-field-grid--colours">
            <label className="experience-field"><span>Primary colour</span><input type="color" value={settings.customPrimary} onChange={(event) => void updateSettings({ customPrimary: event.target.value })} /></label>
            <label className="experience-field"><span>Secondary colour</span><input type="color" value={settings.customSecondary} onChange={(event) => void updateSettings({ customSecondary: event.target.value })} /></label>
          </div>
        ) : null}

        <div className="experience-range-grid">
          <label className="experience-range"><span>Sensitivity <b>{settings.sensitivity.toFixed(1)}×</b></span><input type="range" min="0.4" max="2.4" step="0.1" value={settings.sensitivity} onChange={(event) => void updateSettings({ sensitivity: Number(event.target.value) })} /></label>
          <label className="experience-range"><span>Brightness <b>{Math.round(settings.brightness * 100)}%</b></span><input type="range" min="0.2" max="1.5" step="0.05" value={settings.brightness} onChange={(event) => void updateSettings({ brightness: Number(event.target.value) })} /></label>
        </div>

        <details className="experience-advanced">
          <summary><SlidersHorizontal size={16} /> Fine controls</summary>
          <div className="experience-range-grid">
            <label className="experience-range"><span>Element count <b>{settings.elementCount}</b></span><input type="range" min="12" max="144" step="4" value={settings.elementCount} onChange={(event) => void updateSettings({ elementCount: Number(event.target.value) })} /></label>
            <label className="experience-range"><span>Spacing <b>{settings.spacing.toFixed(1)}</b></span><input type="range" min="0.1" max="1.8" step="0.1" value={settings.spacing} onChange={(event) => void updateSettings({ spacing: Number(event.target.value) })} /></label>
            <label className="experience-range"><span>Line thickness <b>{settings.lineThickness.toFixed(1)}</b></span><input type="range" min="0.7" max="5" step="0.1" value={settings.lineThickness} onChange={(event) => void updateSettings({ lineThickness: Number(event.target.value) })} /></label>
            <label className="experience-range"><span>Density <b>{Math.round(settings.density * 100)}%</b></span><input type="range" min="0.2" max="1" step="0.05" value={settings.density} onChange={(event) => void updateSettings({ density: Number(event.target.value) })} /></label>
            <label className="experience-range"><span>Scale <b>{settings.scale.toFixed(1)}×</b></span><input type="range" min="0.6" max="1.5" step="0.05" value={settings.scale} onChange={(event) => void updateSettings({ scale: Number(event.target.value) })} /></label>
            <label className="experience-range"><span>Transparency <b>{Math.round(settings.transparency * 100)}%</b></span><input type="range" min="0.15" max="1" step="0.05" value={settings.transparency} onChange={(event) => void updateSettings({ transparency: Number(event.target.value) })} /></label>
            <label className="experience-range"><span>Animation speed <b>{settings.speed.toFixed(1)}×</b></span><input type="range" min="0.3" max="2" step="0.1" value={settings.speed} onChange={(event) => void updateSettings({ speed: Number(event.target.value) })} /></label>
          </div>
          <label className="experience-field"><span>Visual position</span><select value={settings.position} onChange={(event) => void updateSettings({ position: event.target.value as VisualizerSettings['position'] })}><option value="center">Centre</option><option value="lower">Lower</option><option value="upper">Upper</option></select></label>
          <div className="experience-check-grid">
            <label><input type="checkbox" checked={settings.mirror} onChange={(event) => void updateSettings({ mirror: event.target.checked })} /> Mirrored waveform / bars</label>
            <label><input type="checkbox" checked={settings.radialSymmetry} onChange={(event) => void updateSettings({ radialSymmetry: event.target.checked })} /> Radial symmetry</label>
            <label><input type="checkbox" checked={settings.monochrome} onChange={(event) => void updateSettings({ monochrome: event.target.checked })} /> Monochrome</label>
            <label><input type="checkbox" checked={settings.showSpectrumOverlay} onChange={(event) => void updateSettings({ showSpectrumOverlay: event.target.checked })} /> Spectrum overlay</label>
            <label><input type="checkbox" checked={settings.audioReactive} onChange={(event) => void updateSettings({ audioReactive: event.target.checked })} /> Audio-reactive movement</label>
            <label><input type="checkbox" checked={settings.showInNowPlaying} onChange={(event) => void updateSettings({ showInNowPlaying: event.target.checked })} /> Compact visualizer in Now Playing</label>
          </div>
        </details>
      </section>

      <section className="experience-presets">
        <div><p className="eyebrow">KEEP A LOOK</p><h2>Your presets</h2></div>
        <div className="experience-field-grid">
          <label className="experience-field"><span>Preset name</span><input value={presetName} onChange={(event) => setPresetName(event.target.value)} placeholder="Name this look" maxLength={32} /></label>
          <button type="button" className="experience-action" onClick={() => void savePreset()}>Save current preset</button>
        </div>
        {selectedCustom ? <div className="experience-preset-actions"><button type="button" onClick={() => void renamePreset()}>Rename selected</button><button type="button" onClick={() => void removePreset()}>Delete selected</button></div> : null}
      </section>
      {message ? <p className="experience-status" role="status">{message}</p> : null}
      {saving ? <span className="experience-saving" aria-live="polite">Saving locally…</span> : null}
      {isImmersive ? <button type="button" className="visualizer-exit" onClick={() => void toggleImmersive()}>Exit</button> : null}
    </section>
  );
}

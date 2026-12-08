import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, AudioLines, Lock, LockOpen, Pause, Play, SkipBack, SkipForward, Sparkles, Volume2 } from 'lucide-react';
import { usePlayback } from '../playback/PlaybackContext';
import { getArtwork, loadLibrarySnapshot } from '../../services/library/database';
import type { LibraryTrack } from '../../types/library';
import {
  DEFAULT_LYRICS_SETTINGS,
  type ExperiencePreset,
  type LyricsSettings,
  type LyricsStyle,
  type TrackLyricsRecord,
} from '../../types/experience';
import {
  getExperiencePresets,
  getExperienceSettings,
  getTrackLyrics,
  saveExperiencePreset,
  saveExperienceSettings,
  saveTrackLyrics,
  deleteExperiencePreset,
  deleteTrackLyrics,
} from '../../services/experience/experienceStore';
import {
  activeLyricIndex,
  createTrackLyrics,
  parseLyricsFile,
  parsePlainLyrics,
} from '../../services/experience/lyrics';
import { LYRICS_PRESETS, makePresetId } from './presets';
import './experience.css';

const LYRIC_STYLES: Array<{ id: LyricsStyle; label: string }> = [
  { id: 'kinetic', label: 'Kinetic typography' },
  { id: 'floating', label: 'Floating lyrics' },
  { id: 'cinematic', label: 'Cinematic' },
  { id: 'particles', label: 'Particle lyrics' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'experimental', label: 'Experimental' },
];

function readableError(error: unknown): string {
  return error instanceof Error ? error.message : 'The local lyrics could not be saved.';
}

function nextRandomStyle(current: LyricsStyle, recent: LyricsStyle[]): LyricsStyle {
  const all = LYRIC_STYLES.map((style) => style.id);
  const excluded = new Set([current, ...recent.slice(0, 2)]);
  const candidates = all.filter((style) => !excluded.has(style));
  const options = candidates.length ? candidates : all.filter((style) => style !== current);
  return options[Math.floor(Math.random() * options.length)] ?? current;
}

function wordsForLine(text: string, style: LyricsStyle, active: boolean, settings: LyricsSettings) {
  if (!active || (style !== 'kinetic' && style !== 'floating')) return text || '\u00a0';
  const words = text.split(/\s+/).filter(Boolean);
  return words.map((word, index) => (
    <span className="lyrics-word" key={index} style={{ animationDelay: (index * 42 / settings.animationSpeed) + 'ms' }}>{word}{index < words.length - 1 ? ' ' : ''}</span>
  ));
}

export function LyricsExperience() {
  const { service, state, currentTrack, openNowPlaying } = usePlayback();
  const navigate = useNavigate();
  const [tracks, setTracks] = useState<LibraryTrack[]>([]);
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  const [selectionPinned, setSelectionPinned] = useState(false);
  const [lyrics, setLyrics] = useState<TrackLyricsRecord | null>(null);
  const [loadedLyricsTrackId, setLoadedLyricsTrackId] = useState<string | null>(null);
  const [editorValue, setEditorValue] = useState('');
  const [settings, setSettings] = useState<LyricsSettings>(DEFAULT_LYRICS_SETTINGS);
  const [customPresets, setCustomPresets] = useState<ExperiencePreset[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState('lyrics-cinematic');
  const [presetName, setPresetName] = useState('');
  const [settingsReady, setSettingsReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [analysisMessage, setAnalysisMessage] = useState('');
  const [artworkBackground, setArtworkBackground] = useState<{ trackId: string; url: string } | null>(null);
  const [message, setMessage] = useState('');
  const audioGlowRef = useRef<HTMLDivElement>(null);
  const lastRandomTrack = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void loadLibrarySnapshot().then((snapshot) => {
      if (!active) return;
      setTracks(snapshot.tracks);
      setLoading(false);
    }).catch((error: unknown) => {
      if (active) { setMessage(readableError(error)); setLoading(false); }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([getExperienceSettings(), getExperiencePresets()]).then(([saved, presets]) => {
      if (!active) return;
      setSettings(saved.lyrics);
      setCustomPresets(presets);
      setSettingsReady(true);
    }).catch((error: unknown) => { if (active) setMessage(readableError(error)); });
    return () => { active = false; };
  }, []);

  const effectiveTrackId = selectionPinned
    ? selectedTrackId
    : currentTrack?.id ?? selectedTrackId ?? tracks[0]?.id ?? null;

  useEffect(() => {
    if (!effectiveTrackId) return;
    let active = true;
    void getTrackLyrics(effectiveTrackId).then((record) => {
      if (!active) return;
      setLyrics(record ?? null);
      setEditorValue(record?.rawText ?? '');
      setLoadedLyricsTrackId(effectiveTrackId);
    }).catch((error: unknown) => {
      if (active) { setLyrics(null); setLoadedLyricsTrackId(effectiveTrackId); setMessage(readableError(error)); }
    });
    return () => { active = false; };
  }, [effectiveTrackId]);

  const updateSettings = useCallback(async (patch: Partial<LyricsSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    setSaving(true);
    try {
      const experience = await getExperienceSettings();
      await saveExperienceSettings({ ...experience, lyrics: next });
      setMessage('');
    } catch (error) { setMessage(readableError(error)); }
    finally { setSaving(false); }
  }, [settings]);

  useEffect(() => {
    if (!settingsReady || !effectiveTrackId || lastRandomTrack.current === effectiveTrackId) return;
    lastRandomTrack.current = effectiveTrackId;
    if (settings.selectionMode === 'random' && !settings.lockedStyle) {
      const style = nextRandomStyle(settings.style, settings.recentStyles);
      queueMicrotask(() => void updateSettings({ style, recentStyles: [style, ...settings.recentStyles].slice(0, 4) }));
    } else if (settings.selectionMode === 'random' && settings.lockedStyle) {
      const lockedStyle = settings.lockedStyle;
      if (settings.style !== lockedStyle) queueMicrotask(() => void updateSettings({ style: lockedStyle }));
    }
  }, [effectiveTrackId, settingsReady, settings.selectionMode, settings.lockedStyle, settings.style, settings.recentStyles, updateSettings]);

  useEffect(() => {
    const element = audioGlowRef.current;
    if (!element || !analyser || !settings.audioReactive || state.status !== 'playing') {
      element?.style.setProperty('--lyrics-energy', '0.12');
      return;
    }
    let frame = 0;
    let visible = document.visibilityState !== 'hidden';
    const data = new Uint8Array(analyser.frequencyBinCount);
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const updateEnergy = () => {
      if (!visible || document.visibilityState === 'hidden') return;
      analyser.getByteFrequencyData(data);
      let total = 0;
      for (let index = 0; index < Math.min(data.length, 48); index += 1) total += data[index] ?? 0;
      const energy = total / (Math.min(data.length, 48) * 255);
      element.style.setProperty('--lyrics-energy', String(0.08 + energy * 0.55));
      if (!reducedMotion) frame = requestAnimationFrame(updateEnergy);
    };
    const onVisibility = () => {
      visible = document.visibilityState !== 'hidden';
      if (!visible && frame) cancelAnimationFrame(frame);
      else if (visible && !reducedMotion) frame = requestAnimationFrame(updateEnergy);
    };
    document.addEventListener('visibilitychange', onVisibility);
    if (reducedMotion) updateEnergy();
    else frame = requestAnimationFrame(updateEnergy);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', onVisibility);
      element.style.setProperty('--lyrics-energy', '0.12');
    };
  }, [analyser, settings.audioReactive, state.status]);

  const selectedTrack = useMemo(
    () => tracks.find((track) => track.id === effectiveTrackId) ?? (currentTrack?.id === effectiveTrackId ? currentTrack : null),
    [tracks, effectiveTrackId, currentTrack],
  );
  const isCurrentTrack = Boolean(currentTrack && effectiveTrackId === currentTrack.id);
  const currentIndex = lyrics?.synced && isCurrentTrack ? activeLyricIndex(lyrics.lines, state.positionMs) : -1;

  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    if (!selectedTrack?.artworkId) return () => { active = false; };
    void getArtwork(selectedTrack.artworkId).then((record) => {
      if (!record || !active) return;
      objectUrl = URL.createObjectURL(record.blob);
      setArtworkBackground({ trackId: selectedTrack.id, url: objectUrl });
    }).catch(() => undefined);
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedTrack?.id, selectedTrack?.artworkId]);
  const customLyricsPresets = customPresets.filter((preset): preset is Extract<ExperiencePreset, { kind: 'lyrics' }> => preset.kind === 'lyrics');
  const presetOptions = [
    ...LYRICS_PRESETS.map((preset) => ({ ...preset, kind: 'builtin' as const })),
    ...customLyricsPresets.map((preset) => ({ id: preset.id, name: preset.name, settings: preset.settings, kind: 'custom' as const })),
  ];
  const lyricsReady = loadedLyricsTrackId === effectiveTrackId;

  const changeTrack = (id: string) => {
    setSelectionPinned(true);
    setSelectedTrackId(id || null);
    setEditorOpen(false);
    setMessage('');
  };

  const followPlayingTrack = () => {
    setSelectionPinned(false);
    setSelectedTrackId(currentTrack?.id ?? null);
    setEditorOpen(false);
  };

  const toggleLyricsEditor = () => {
    if (!effectiveTrackId || !lyricsReady) return;
    if (!editorOpen) {
      setEditingTrackId(effectiveTrackId);
      setEditorValue(lyrics?.rawText ?? '');
    }
    setEditorOpen((open) => !open);
  };

  const changeStyle = (style: LyricsStyle) => {
    void updateSettings({ selectionMode: 'manual', style, lockedStyle: settings.lockedStyle });
  };

  const changeSelectionMode = (mode: 'manual' | 'random') => {
    if (mode === 'manual') { void updateSettings({ selectionMode: mode }); return; }
    if (settings.lockedStyle) { void updateSettings({ selectionMode: mode, style: settings.lockedStyle }); return; }
    const next = nextRandomStyle(settings.style, settings.recentStyles);
    void updateSettings({ selectionMode: mode, style: next, recentStyles: [next, ...settings.recentStyles].slice(0, 4) });
  };

  const lockStyle = (locked: boolean) => {
    void updateSettings({ lockedStyle: locked ? settings.style : null });
  };

  const applyPreset = (id: string) => {
    const preset = presetOptions.find((item) => item.id === id);
    if (!preset) return;
    setSelectedPresetId(id);
    setPresetName(preset.name);
    void updateSettings(preset.settings);
  };

  const readLyricsFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!effectiveTrackId) { setMessage('Select a library track before importing lyrics.'); return; }
    try {
      const raw = await file.text();
      const parsed = parseLyricsFile(raw, file.name);
      const source = /\.lrc$/i.test(file.name) ? 'lrc' : 'text';
      const next = createTrackLyrics(effectiveTrackId, source, parsed, raw);
      setLyrics(next);
      setLoadedLyricsTrackId(effectiveTrackId);
      setEditorValue(raw);
      setEditingTrackId(effectiveTrackId);
      setEditorOpen(true);
      setMessage(parsed.invalidTimestamps ? parsed.invalidTimestamps + ' invalid timestamp(s) were kept as untimed lines.' : parsed.synced ? 'Timestamped lyrics imported. Save to attach them to this track.' : 'Plain-text lyrics imported. These lines are not time-synchronised.');
    } catch (error) { setMessage(readableError(error)); }
  };

  const saveLyrics = async () => {
    if (!effectiveTrackId || editingTrackId !== effectiveTrackId) { setMessage('Select a track and open its lyrics editor before saving.'); return; }
    const source = lyrics?.source ?? 'text';
    const parsed = source === 'lrc' ? parseLyricsFile(editorValue, 'edit.lrc') : parsePlainLyrics(editorValue);
    const next = createTrackLyrics(effectiveTrackId, source, parsed, editorValue);
    try {
      await saveTrackLyrics(next);
      setLyrics(next);
      setLoadedLyricsTrackId(effectiveTrackId);
      setEditorOpen(false);
      setMessage(parsed.synced ? 'Synchronized lyrics saved on this device.' : 'Untimed lyrics saved on this device.');
    } catch (error) { setMessage(readableError(error)); }
  };

  const removeLyrics = async () => {
    if (!effectiveTrackId) return;
    try {
      await deleteTrackLyrics(effectiveTrackId);
      setLyrics(null);
      setEditorValue('');
      setMessage('Lyrics association removed from this track.');
    } catch (error) { setMessage(readableError(error)); }
  };

  const savePreset = async () => {
    const name = presetName.trim();
    if (!name) { setMessage('Enter a name for this lyrics preset.'); return; }
    const preset: ExperiencePreset = {
      id: makePresetId(),
      name,
      kind: 'lyrics',
      settings: { ...settings },
      createdAt: new Date().toISOString(),
    };
    try {
      await saveExperiencePreset(preset);
      setCustomPresets(await getExperiencePresets());
      setSelectedPresetId(preset.id);
      setMessage('Lyrics preset saved locally.');
    } catch (error) { setMessage(readableError(error)); }
  };

  const renamePreset = async () => {
    const existing = customLyricsPresets.find((preset) => preset.id === selectedPresetId);
    if (!existing || !presetName.trim()) return;
    try {
      await saveExperiencePreset({ ...existing, name: presetName.trim() });
      setCustomPresets(await getExperiencePresets());
      setMessage('Lyrics preset renamed.');
    } catch (error) { setMessage(readableError(error)); }
  };

  const removePreset = async () => {
    if (!customLyricsPresets.some((preset) => preset.id === selectedPresetId)) return;
    try {
      await deleteExperiencePreset(selectedPresetId);
      setCustomPresets(await getExperiencePresets());
      setSelectedPresetId('lyrics-cinematic');
      setMessage('Custom lyrics preset deleted.');
    } catch (error) { setMessage(readableError(error)); }
  };

  const enableAudioAmbience = async () => {
    const result = await service.resumeAudioAnalysis().catch(() => null);
    setAnalyser(result);
    setAnalysisMessage(result
      ? 'Audio-reactive atmosphere enabled using real playback energy.'
      : 'This browser cannot provide audio analysis. Lyric timing still follows playback.');
  };

  const style = {
    '--lyrics-font-size': settings.fontSize + 'px',
    '--lyrics-font-weight': settings.fontWeight,
    '--lyrics-line-spacing': settings.lineSpacing,
    '--lyrics-text-color': settings.textColor,
    '--lyrics-highlight-color': settings.highlightColor,
    '--lyrics-transition': Math.max(0.2, 1 / settings.animationSpeed) + 's',
    '--lyrics-transition-distance': (24 * settings.transitionIntensity) + 'px',
    '--lyrics-transition-blur': (8 * settings.transitionIntensity) + 'px',
    '--lyrics-transition-intensity': settings.transitionIntensity,
    '--lyrics-artwork-image': artworkBackground?.trackId === effectiveTrackId ? 'url("' + artworkBackground.url + '")' : 'none',
    '--lyrics-font-family': settings.fontFamily === 'display' ? 'var(--font-display)' : settings.fontFamily === 'serif' ? 'Georgia, serif' : settings.fontFamily === 'mono' ? 'var(--font-mono)' : 'var(--font-ui)',
  } as CSSProperties;

  if (loading) return <div className="experience-page"><p className="eyebrow">ANIMATED LYRICS</p><p>Opening your local lyric library…</p></div>;

  return (
    <section className={'experience-page lyrics-experience lyrics-style--' + settings.style + ' lyrics-background--' + settings.background + ' lyrics-position--' + settings.position + (settings.effects ? '' : ' lyrics-effects-off')} style={style}>
      <div className="lyrics-audio-glow" ref={audioGlowRef} aria-hidden="true" />
      <header className="experience-header lyrics-experience__header">
        <button type="button" className="experience-back" onClick={() => navigate(-1)} aria-label="Go back"><ArrowLeft size={19} /></button>
        <div><p className="eyebrow">AUDIO EXPERIENCE / 02</p><h1>Animated Lyrics</h1></div>
        <button type="button" className="experience-icon-action" onClick={() => { navigate('/'); openNowPlaying(); }} aria-label="Open now playing"><AudioLines size={18} /></button>
      </header>

      <div className="lyrics-track-picker">
        <label className="experience-field"><span>Lyrics attached to</span><select value={effectiveTrackId ?? ''} onChange={(event) => changeTrack(event.target.value)}>
          <option value="" disabled>Select a library track</option>
          {tracks.map((track) => <option key={track.id} value={track.id}>{track.title} · {track.artist || 'Unknown Artist'}</option>)}
        </select></label>
        <button type="button" className="experience-quiet-action" disabled={!currentTrack} onClick={followPlayingTrack}>Follow playing track</button>
      </div>

      <div className="lyrics-stage" aria-live="polite">
        <div className="lyrics-stage__topline">
          <span className="eyebrow">{lyrics?.synced ? 'TIMED LYRICS' : lyrics ? 'UNTIMED LYRICS' : 'LOCAL LYRIC SPACE'}</span>
          {lyrics ? <small>{lyrics.source === 'embedded' ? 'Embedded tags' : lyrics.source === 'lrc' ? 'Imported LRC' : 'Plain text'}{lyrics.synced ? ' · playback aligned' : ' · no line timing'}</small> : null}
        </div>
        {!effectiveTrackId ? (
          <div className="lyrics-empty"><Sparkles size={25} /><strong>Choose a track</strong><span>Lyrics stay attached to the library track you select.</span></div>
        ) : !lyricsReady ? (
          <div className="lyrics-empty"><span>Loading this track’s lyrics…</span></div>
        ) : !lyrics ? (
          <div className="lyrics-empty"><Sparkles size={25} /><strong>No lyrics attached</strong><span>Import an LRC file, add plain text, or edit lyrics already embedded in the audio file.</span></div>
        ) : lyrics.synced ? (
          <div className="lyrics-timed-lines">
            {lyrics.lines.slice(Math.max(0, currentIndex < 0 ? 0 : currentIndex - 2), Math.max(5, currentIndex + 4)).map((line, index) => {
              const absolute = Math.max(0, currentIndex < 0 ? 0 : currentIndex - 2) + index;
              const isActive = absolute === currentIndex;
              const distance = absolute - currentIndex;
              return <p className={'lyrics-line' + (isActive ? ' is-active' : distance < 0 ? ' is-previous' : ' is-next')} key={absolute + ':' + line.text}>{wordsForLine(line.text, settings.style, isActive, settings)}</p>;
            })}
            {currentIndex < 0 ? <span className="lyrics-stage__hint">The first timed line has not started yet.</span> : null}
            {!isCurrentTrack ? <span className="lyrics-stage__hint">These lyrics are attached to a different track; timing follows the current player only when that track is playing.</span> : null}
          </div>
        ) : (
          <div className="lyrics-untimed-composition">
            {lyrics.lines.map((line, index) => line.text ? <p className="lyrics-line" key={index}>{wordsForLine(line.text, settings.style, true, settings)}</p> : <span className="lyrics-line-break" key={index} />)}
            <span className="lyrics-stage__hint">Untimed text · the animation is expressive, not synchronised to individual lines.</span>
          </div>
        )}
      </div>

      <div className="lyrics-transport">
        <span>{selectedTrack?.title ?? 'No track selected'}{isCurrentTrack && lyrics?.synced ? ' · ' + Math.floor(state.positionMs / 1000) + 's' : ''}</span>
        <div>
          <button type="button" aria-label="Previous track" disabled={!currentTrack} onClick={() => void service.skipToPrevious()}><SkipBack size={16} /></button>
          <button type="button" aria-label={state.status === 'playing' ? 'Pause' : 'Play'} disabled={!currentTrack} onClick={() => void (state.status === 'playing' ? service.pause() : service.play())}>{state.status === 'playing' ? <Pause size={17} /> : <Play size={17} />}</button>
          <button type="button" aria-label="Next track" disabled={!currentTrack} onClick={() => void service.skipToNext()}><SkipForward size={16} /></button>
        </div>
      </div>

      <section className="experience-controls lyrics-controls" aria-label="Lyrics settings">
        <div className="experience-controls__heading"><div><p className="eyebrow">MAKE IT YOURS</p><h2>Style & rhythm</h2></div><span className="lyrics-style-current">{LYRIC_STYLES.find((item) => item.id === settings.style)?.label}</span></div>
        <div className="experience-field-grid">
          <label className="experience-field"><span>Selection mode</span><select value={settings.selectionMode} onChange={(event) => changeSelectionMode(event.target.value as LyricsSettings['selectionMode'])}><option value="manual">Manual</option><option value="random">Random on entry / track change</option></select></label>
          <label className="experience-field"><span>Animation style</span><select value={settings.style} onChange={(event) => changeStyle(event.target.value as LyricsStyle)}>{LYRIC_STYLES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          <label className="experience-field"><span>Visual preset</span><select value={presetOptions.some((item) => item.id === selectedPresetId) ? selectedPresetId : ''} onChange={(event) => applyPreset(event.target.value)}><option value="" disabled>Choose preset</option>{presetOptions.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}{preset.kind === 'custom' ? ' · Saved' : ''}</option>)}</select></label>
          <label className="experience-field"><span>Typeface</span><select value={settings.fontFamily} onChange={(event) => void updateSettings({ fontFamily: event.target.value as LyricsSettings['fontFamily'] })}><option value="display">Editorial display</option><option value="serif">System serif</option><option value="sans">System sans</option><option value="mono">Monospace</option></select></label>
        </div>
        <label className="experience-check-row"><input type="checkbox" checked={Boolean(settings.lockedStyle)} onChange={(event) => lockStyle(event.target.checked)} /><span>{settings.lockedStyle ? <><Lock size={14} /> Lock {settings.lockedStyle} while random mode is active</> : <><LockOpen size={14} /> Lock this style even in random mode</>}</span></label>
        <div className="experience-range-grid">
          <label className="experience-range"><span>Text size <b>{settings.fontSize}px</b></span><input type="range" min="20" max="72" step="1" value={settings.fontSize} onChange={(event) => void updateSettings({ fontSize: Number(event.target.value) })} /></label>
          <label className="experience-range"><span>Font weight <b>{settings.fontWeight}</b></span><input type="range" min="300" max="800" step="100" value={settings.fontWeight} onChange={(event) => void updateSettings({ fontWeight: Number(event.target.value) })} /></label>
        </div>
        <details className="experience-advanced">
          <summary>Typography, motion & atmosphere</summary>
          <div className="experience-field-grid experience-field-grid--colours">
            <label className="experience-field"><span>Text colour</span><input type="color" value={settings.textColor} onChange={(event) => void updateSettings({ textColor: event.target.value })} /></label>
            <label className="experience-field"><span>Highlight colour</span><input type="color" value={settings.highlightColor} onChange={(event) => void updateSettings({ highlightColor: event.target.value })} /></label>
          </div>
          <div className="experience-range-grid">
            <label className="experience-range"><span>Line spacing <b>{settings.lineSpacing.toFixed(1)}</b></span><input type="range" min="1" max="2.2" step="0.05" value={settings.lineSpacing} onChange={(event) => void updateSettings({ lineSpacing: Number(event.target.value) })} /></label>
            <label className="experience-range"><span>Animation speed <b>{settings.animationSpeed.toFixed(1)}×</b></span><input type="range" min="0.4" max="2" step="0.1" value={settings.animationSpeed} onChange={(event) => void updateSettings({ animationSpeed: Number(event.target.value) })} /></label>
            <label className="experience-range"><span>Transition intensity <b>{settings.transitionIntensity.toFixed(1)}</b></span><input type="range" min="0" max="1.5" step="0.1" value={settings.transitionIntensity} onChange={(event) => void updateSettings({ transitionIntensity: Number(event.target.value) })} /></label>
          </div>
          <div className="experience-field-grid">
            <label className="experience-field"><span>Text position</span><select value={settings.position} onChange={(event) => void updateSettings({ position: event.target.value as LyricsSettings['position'] })}><option value="center">Centre</option><option value="upper">Upper</option><option value="lower">Lower</option></select></label>
            <label className="experience-field"><span>Background</span><select value={settings.background} onChange={(event) => void updateSettings({ background: event.target.value as LyricsSettings['background'] })}><option value="atmosphere">Atmospheric</option><option value="artwork">Album artwork</option><option value="solid">Obsidian</option><option value="transparent">Transparent</option></select></label>
          </div>
          <div className="experience-check-grid">
            <label><input type="checkbox" checked={settings.effects} onChange={(event) => void updateSettings({ effects: event.target.checked })} /> Motion effects</label>
            <label><input type="checkbox" checked={settings.audioReactive} onChange={(event) => void updateSettings({ audioReactive: event.target.checked })} /> Audio-reactive ambience</label>
          </div>
          {settings.audioReactive ? <button className="experience-quiet-action" type="button" onClick={() => void enableAudioAmbience()}><Volume2 size={14} /> Enable audio-reactive ambience</button> : null}
          {analysisMessage ? <p className="experience-status" role="status">{analysisMessage}</p> : null}
        </details>
      </section>

      <section className="experience-controls lyrics-library-tools" aria-label="Local lyrics library">
        <div className="experience-controls__heading"><div><p className="eyebrow">DEVICE ONLY</p><h2>Lyrics for this track</h2></div><button type="button" className="experience-action" onClick={toggleLyricsEditor} disabled={!effectiveTrackId || !lyricsReady}>{editorOpen && editingTrackId === effectiveTrackId ? 'Close editor' : 'Edit / add lyrics'}</button></div>
        <input ref={fileInputRef} className="experience-hidden-input" type="file" accept=".lrc,.txt,text/plain" onChange={(event) => void readLyricsFile(event)} />
        <div className="lyrics-source-actions">
          <button type="button" className="experience-action" disabled={!effectiveTrackId} onClick={() => fileInputRef.current?.click()}>Import .lrc / .txt</button>
          <span>{lyrics ? (lyrics.synced ? 'Timed lines follow seek position' : 'Untimed text · no exact line sync') : 'No local lyrics attached'}</span>
        </div>
        {editorOpen && editingTrackId === effectiveTrackId ? (
          <div className="lyrics-editor">
            <label className="experience-field"><span>Lyrics text or LRC timestamps</span><textarea rows={8} value={editorValue} onChange={(event) => setEditorValue(event.target.value)} placeholder={'Paste plain lyrics, or LRC lines such as\n[00:12.40]First line\n[00:18.20]Next line'} /></label>
            <div className="lyrics-editor__actions"><button type="button" className="experience-action" onClick={() => void saveLyrics()}>Save lyrics to this track</button>{lyrics ? <button type="button" className="experience-quiet-action" onClick={() => void removeLyrics()}>Remove association</button> : null}</div>
          </div>
        ) : null}
      </section>

      <section className="experience-presets">
        <div><p className="eyebrow">SAVE YOUR TREATMENT</p><h2>Lyrics presets</h2></div>
        <div className="experience-field-grid">
          <label className="experience-field"><span>Preset name</span><input value={presetName} onChange={(event) => setPresetName(event.target.value)} placeholder="Name this style" maxLength={32} /></label>
          <button type="button" className="experience-action" onClick={() => void savePreset()}>Save current preset</button>
        </div>
        {customLyricsPresets.some((preset) => preset.id === selectedPresetId) ? <div className="experience-preset-actions"><button type="button" onClick={() => void renamePreset()}>Rename selected</button><button type="button" onClick={() => void removePreset()}>Delete selected</button></div> : null}
      </section>

      {message ? <p className="experience-status" role="status">{message}</p> : null}
      {saving ? <span className="experience-saving" aria-live="polite">Saving locally…</span> : null}
    </section>
  );
}

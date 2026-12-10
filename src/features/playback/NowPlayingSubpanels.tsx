import { useState } from 'react';
import { Check, ClipboardPaste, ListMusic, Plus, SlidersHorizontal, Waves, X } from 'lucide-react';
import type { EqualizerPresetId, PlaybackOptions, Playlist } from '../../types/music';
import type { LibraryTrack } from '../../types/library';
import {
  EQUALIZER_BANDS, EQUALIZER_PRESETS, EQUALIZER_PRESET_LABELS,
} from '../../services/playback/audioPipeline';
import { parseLrcText, type ParsedLyrics } from './lyrics';

interface AudioTuningProps {
  options: PlaybackOptions;
  onUpdateOptions: (patch: Partial<PlaybackOptions>) => Promise<void>;
}

const PRESET_ORDER: readonly Exclude<EqualizerPresetId, 'custom'>[] = [
  'flat',
  'bass-boost',
  'vocal',
  'treble-boost',
  'warm',
];

export function AudioTuningControls({ options, onUpdateOptions }: AudioTuningProps) {
  const bands = options.equalizerBands ?? [0, 0, 0, 0, 0];
  const preset = options.equalizerPreset ?? 'flat';
  const eqEnabled = Boolean(options.equalizerEnabled);

  const selectPreset = (nextPreset: Exclude<EqualizerPresetId, 'custom'>) => {
    const presetBands = [...EQUALIZER_PRESETS[nextPreset]] as [number, number, number, number, number];
    void onUpdateOptions({
      equalizerEnabled: true,
      equalizerPreset: nextPreset,
      equalizerBands: presetBands,
    });
  };

  const updateBand = (index: number, gainDb: number) => {
    const nextBands = [...bands] as [number, number, number, number, number];
    nextBands[index] = gainDb;
    void onUpdateOptions({
      equalizerEnabled: true,
      equalizerPreset: 'custom',
      equalizerBands: nextBands,
    });
  };

  return (
    <div className="playback-tuning">
      <div className="playback-tuning__block">
        <div className="playback-tool-row">
          <label htmlFor="gapless-toggle" className="playback-toggle-label">
            <Waves size={14} /> Gapless playback
          </label>
          <input
            id="gapless-toggle"
            type="checkbox"
            checked={Boolean(options.gaplessEnabled)}
            onChange={(event) => void onUpdateOptions({ gaplessEnabled: event.target.checked })}
          />
        </div>
        <div className="playback-tool-row">
          <label htmlFor="crossfade-toggle" className="playback-toggle-label">
            <Waves size={14} /> Smart crossfade
          </label>
          <input
            id="crossfade-toggle"
            type="checkbox"
            checked={Boolean(options.crossfadeEnabled)}
            onChange={(event) => void onUpdateOptions({ crossfadeEnabled: event.target.checked })}
          />
        </div>
        {options.crossfadeEnabled ? (
          <div className="playback-crossfade-slider">
            <label htmlFor="crossfade-seconds">Overlap duration</label>
            <input
              id="crossfade-seconds"
              type="range"
              min="1"
              max="12"
              step="1"
              value={options.crossfadeDurationSeconds}
              onChange={(event) => void onUpdateOptions({ crossfadeDurationSeconds: Number(event.target.value) })}
            />
            <span>{options.crossfadeDurationSeconds}s</span>
          </div>
        ) : null}
      </div>

      <div className="playback-tuning__block">
        <div className="playback-tool-row">
          <label htmlFor="eq-toggle" className="playback-toggle-label">
            <SlidersHorizontal size={14} /> 5-Band Equalizer
          </label>
          <input
            id="eq-toggle"
            type="checkbox"
            checked={eqEnabled}
            onChange={(event) => void onUpdateOptions({ equalizerEnabled: event.target.checked })}
          />
        </div>

        <div className="playback-eq-presets" role="group" aria-label="Equalizer presets">
          {PRESET_ORDER.map((id) => (
            <button
              key={id}
              type="button"
              className={eqEnabled && preset === id ? 'is-active' : ''}
              onClick={() => selectPreset(id)}
            >
              {EQUALIZER_PRESET_LABELS[id]}
            </button>
          ))}
        </div>

        <div className={'playback-eq-bands' + (!eqEnabled ? ' is-disabled' : '')}>
          {EQUALIZER_BANDS.map((spec, index) => {
            const gain = bands[index] ?? 0;
            return (
              <div key={spec.frequency} className="playback-eq-band">
                <small>{gain > 0 ? '+' + gain : gain}dB</small>
                <input
                  type="range"
                  min="-12"
                  max="12"
                  step="1"
                  value={gain}
                  aria-label={spec.label + ' equalizer gain'}
                  onChange={(event) => updateBand(index, Number(event.target.value))}
                />
                <span>{spec.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface PasteLyricsModalProps {
  trackTitle: string;
  initialText: string;
  onClose: () => void;
  onSave: (rawText: string) => ParsedLyrics | null;
}

export function PasteLyricsModal({
  trackTitle,
  initialText,
  onClose,
  onSave,
}: PasteLyricsModalProps) {
  const [text, setText] = useState(initialText);
  const [clipboardError, setClipboardError] = useState('');

  const preview = text.trim() ? parseLrcText(text, 'custom') : null;

  const pasteFromClipboard = async () => {
    setClipboardError('');
    try {
      const clipboardText = await navigator.clipboard?.readText?.();
      if (clipboardText) {
        setText(clipboardText);
      } else {
        setClipboardError('Clipboard is empty. Paste directly into the box below.');
      }
    } catch {
      setClipboardError('Tap inside the box below and choose Paste.');
    }
  };

  return (
    <div className="np-modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="np-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Paste lyrics"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="np-modal__header">
          <div>
            <span className="eyebrow">CUSTOM LYRICS</span>
            <h3>{trackTitle}</h3>
          </div>
          <button type="button" className="playback-icon-button" aria-label="Close paste lyrics" onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        <div className="np-modal__tools">
          <button type="button" className="np-lyrics-pill" onClick={() => void pasteFromClipboard()}>
            <ClipboardPaste size={13} /> Paste clipboard
          </button>
          {preview ? (
            <span className="np-modal__detected">
              <Check size={12} /> {preview.synced ? `Synced (${preview.lines.length} timed lines)` : `Plain (${preview.lines.length} lines)`}
            </span>
          ) : null}
        </div>
        {clipboardError ? <p className="np-modal__hint">{clipboardError}</p> : null}

        <textarea
          className="np-modal__textarea"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={'Paste .lrc lyrics here (e.g. from Lyricsify):\n[00:14.20] First line...\n[00:18.90] Second line...'}
          aria-label="Lyrics text"
          rows={9}
        />

        <div className="np-modal__actions">
          <button type="button" className="np-modal__cancel" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="np-modal__save"
            disabled={!preview}
            onClick={() => {
              const saved = onSave(text);
              if (saved) onClose();
            }}
          >
            Save lyrics
          </button>
        </div>
      </section>
    </div>
  );
}

interface AddToPlaylistModalProps {
  track: LibraryTrack;
  playlists: Playlist[];
  onClose: () => void;
  onAddToPlaylist: (playlistId: string) => Promise<void>;
  onCreatePlaylist: (name: string) => Promise<void>;
}

export function AddToPlaylistModal({
  track,
  playlists,
  onClose,
  onAddToPlaylist,
  onCreatePlaylist,
}: AddToPlaylistModalProps) {
  const [newName, setNewName] = useState('');

  return (
    <div className="np-modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="np-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Add to playlist"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="np-modal__header">
          <div>
            <span className="eyebrow">ADD TO PLAYLIST</span>
            <h3>{track.title}</h3>
          </div>
          <button type="button" className="playback-icon-button" aria-label="Close playlists" onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        <div className="np-playlist-create">
          <input
            type="text"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="New playlist name…"
            aria-label="New playlist name"
          />
          <button
            type="button"
            disabled={!newName.trim()}
            onClick={() => void onCreatePlaylist(newName.trim()).then(onClose)}
          >
            <Plus size={14} /> Create
          </button>
        </div>

        <div className="np-playlist-list">
          {playlists.length ? playlists.map((playlist) => {
            const added = playlist.trackIds.includes(track.id);
            return (
              <button
                type="button"
                key={playlist.id}
                disabled={added}
                onClick={() => void onAddToPlaylist(playlist.id).then(onClose)}
              >
                <ListMusic size={15} />
                <span>{playlist.name}</span>
                <small>{added ? 'Added' : playlist.trackIds.length + ' songs'}</small>
              </button>
            );
          }) : <p className="np-modal__hint">No playlists yet. Create one above to save this song.</p>}
        </div>
      </section>
    </div>
  );
}

import { deleteDB } from 'idb';
import { beforeEach, describe, expect, it } from 'vitest';
import { openLibraryDatabase, resetDatabaseConnectionForTests } from '../library/database';
import {
  deleteExperiencePreset,
  deleteTrackLyrics,
  getExperiencePresets,
  getExperienceSettings,
  getTrackLyrics,
  saveExperiencePreset,
  saveExperienceSettings,
  saveTrackLyrics,
} from './experienceStore';
import { DEFAULT_LYRICS_SETTINGS, DEFAULT_VISUALIZER_SETTINGS, type ExperiencePreset } from '../../types/experience';
import { createTrackLyrics, parsePlainLyrics } from './lyrics';

beforeEach(async () => {
  await resetDatabaseConnectionForTests();
  await deleteDB('local-audio-library');
  await openLibraryDatabase();
});

describe('local experience persistence', () => {
  it('merges missing defaults when loading older or partial experience preferences', async () => {
    const current = await getExperienceSettings();
    expect(current.visualizer.style).toBe(DEFAULT_VISUALIZER_SETTINGS.style);
    expect(current.lyrics.style).toBe(DEFAULT_LYRICS_SETTINGS.style);

    await saveExperienceSettings({
      ...current,
      visualizer: { ...current.visualizer, elementCount: 88 },
      lyrics: { ...current.lyrics, fontSize: 46 },
    });
    const restored = await getExperienceSettings();
    expect(restored.visualizer.elementCount).toBe(88);
    expect(restored.lyrics.fontSize).toBe(46);
  });

  it('saves, reloads and deletes a custom visual preset', async () => {
    const preset: ExperiencePreset = {
      id: 'custom-visual-one',
      name: 'Amber night',
      kind: 'visualizer',
      settings: { ...DEFAULT_VISUALIZER_SETTINGS, style: 'radial', palette: 'copper' },
      createdAt: new Date().toISOString(),
    };
    await saveExperiencePreset(preset);
    expect(await getExperiencePresets()).toEqual([preset]);
    await deleteExperiencePreset(preset.id);
    expect(await getExperiencePresets()).toEqual([]);
  });

  it('saves and removes local lyrics by track ID', async () => {
    const lyrics = createTrackLyrics('track-lyrics', 'text', parsePlainLyrics('A line\nAnother line'));
    await saveTrackLyrics(lyrics);
    expect(await getTrackLyrics('track-lyrics')).toEqual(lyrics);
    await deleteTrackLyrics('track-lyrics');
    expect(await getTrackLyrics('track-lyrics')).toBeUndefined();
  });
});

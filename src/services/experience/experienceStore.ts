import type {
  ExperiencePreset,
  ExperienceSettings,
  TrackLyricsRecord,
} from '../../types/experience';
import { DEFAULT_EXPERIENCE_SETTINGS } from '../../types/experience';
import { openLibraryDatabase } from '../library/database';

export async function getExperienceSettings(): Promise<ExperienceSettings> {
  const database = await openLibraryDatabase();
  const saved = await database.get('experienceSettings', 'main');
  if (!saved) return structuredClone(DEFAULT_EXPERIENCE_SETTINGS);
  return {
    ...structuredClone(DEFAULT_EXPERIENCE_SETTINGS),
    ...saved,
    visualizer: { ...DEFAULT_EXPERIENCE_SETTINGS.visualizer, ...saved.visualizer },
    lyrics: { ...DEFAULT_EXPERIENCE_SETTINGS.lyrics, ...saved.lyrics },
  };
}

export async function saveExperienceSettings(settings: ExperienceSettings): Promise<void> {
  const database = await openLibraryDatabase();
  await database.put('experienceSettings', { ...settings, id: 'main' });
}

export async function getExperiencePresets(): Promise<ExperiencePreset[]> {
  const database = await openLibraryDatabase();
  return database.getAll('experiencePresets');
}

export async function saveExperiencePreset(preset: ExperiencePreset): Promise<void> {
  const database = await openLibraryDatabase();
  await database.put('experiencePresets', preset);
}

export async function deleteExperiencePreset(id: string): Promise<void> {
  const database = await openLibraryDatabase();
  await database.delete('experiencePresets', id);
}

export async function getTrackLyrics(trackId: string): Promise<TrackLyricsRecord | undefined> {
  const database = await openLibraryDatabase();
  return database.get('lyrics', trackId);
}

export async function saveTrackLyrics(lyrics: TrackLyricsRecord): Promise<void> {
  const database = await openLibraryDatabase();
  await database.put('lyrics', lyrics);
}

export async function deleteTrackLyrics(trackId: string): Promise<void> {
  const database = await openLibraryDatabase();
  await database.delete('lyrics', trackId);
}

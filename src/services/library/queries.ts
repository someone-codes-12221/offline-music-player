import { openLibraryDatabase } from './database';

export async function loadAllTrackRecords() {
  const database = await openLibraryDatabase();
  return database.getAll('tracks');
}

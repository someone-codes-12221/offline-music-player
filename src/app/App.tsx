import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { HomePage } from '../features/home/HomePage';
import { LibraryPage } from '../features/library/LibraryPage';
import { PlaybackProvider } from '../features/playback/PlaybackContext';
import { VisualizerStudio } from '../features/experience/VisualizerStudio';
import { LyricsExperience } from '../features/experience/LyricsExperience';

export default function App() {
  return (
    <HashRouter>
      <PlaybackProvider>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<HomePage />} />
            <Route path="library" element={<LibraryPage />} />
            <Route path="visualizer" element={<VisualizerStudio />} />
            <Route path="lyrics" element={<LyricsExperience />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </PlaybackProvider>
    </HashRouter>
  );
}
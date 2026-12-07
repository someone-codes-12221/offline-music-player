import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { HomePage } from '../features/home/HomePage';
import { LibraryPage } from '../features/library/LibraryPage';
import { NowPlayingPage } from '../features/playback/NowPlayingPage';
import { PlaybackProvider } from '../features/playback/PlaybackContext';

export default function App() {
  return (
    <HashRouter>
      <PlaybackProvider>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<HomePage />} />
            <Route path="library" element={<LibraryPage />} />
            <Route path="now-playing" element={<NowPlayingPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </PlaybackProvider>
    </HashRouter>
  );
}

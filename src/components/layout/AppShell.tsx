import { Outlet } from 'react-router-dom';
import { BottomNavigation } from '../navigation/BottomNavigation';
import { MiniPlayer } from '../../features/playback/MiniPlayer';

export function AppShell() {
  return (
    <div className="app-shell">
      <div className="ambient-field" aria-hidden="true" />
      <div className="app-frame">
        <header className="app-topline">
          <span className="app-topline__label">PERSONAL AUDIO</span>
          <span className="privacy-note">
            <span className="privacy-note__dot" aria-hidden="true" />
            PRIVATE BY DESIGN
          </span>
        </header>

        <main className="app-content">
          <Outlet />
        </main>

        <footer className="app-footer">
          <MiniPlayer track={null} />
          <BottomNavigation />
        </footer>
      </div>
    </div>
  );
}

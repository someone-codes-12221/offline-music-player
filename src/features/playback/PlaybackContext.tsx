import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { getWebPlaybackService } from '../../services/playback/WebPlaybackService';
import type { WebPlaybackService } from '../../services/playback/WebPlaybackService';
import type { PlaybackSnapshot } from '../../services/playback/playbackTypes';

interface PlaybackContextValue {
  snapshot: PlaybackSnapshot;
  service: WebPlaybackService;
}

const PlaybackContext = createContext<PlaybackContextValue | null>(null);

export function PlaybackProvider({ children }: { children: ReactNode }) {
  const service = useMemo(() => getWebPlaybackService(), []);
  const snapshot = useSyncExternalStore(
    service.subscribeSnapshot,
    service.getSnapshot,
    service.getSnapshot,
  );

  useEffect(() => {
    void service.restore();
  }, [service]);

  const value = useMemo(() => ({ snapshot, service }), [snapshot, service]);
  return <PlaybackContext.Provider value={value}>{children}</PlaybackContext.Provider>;
}

// The provider and hook intentionally share one context module.
// eslint-disable-next-line react-refresh/only-export-components
export function usePlayback(): PlaybackContextValue {
  const context = useContext(PlaybackContext);
  if (!context) throw new Error('usePlayback must be used inside PlaybackProvider.');
  return context;
}

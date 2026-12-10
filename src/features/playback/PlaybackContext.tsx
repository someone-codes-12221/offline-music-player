import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { LibraryTrack } from '../../types/library';
import type { PlaybackOptions, PlaybackState } from '../../types/music';
import type { PlaybackService } from '../../services/playback/PlaybackService';
import { getWebPlaybackService } from '../../services/playback/WebPlaybackService';

interface PlaybackContextValue {
  service: PlaybackService;
  state: PlaybackState;
  currentTrack: LibraryTrack | null;
  queueTracks: LibraryTrack[];
  options: PlaybackOptions;
  nowPlayingOpen: boolean;
  openNowPlaying: () => void;
  closeNowPlaying: () => void;
  playContext: (tracks: LibraryTrack[], startTrackId: string) => Promise<void>;
  playShuffled?: (tracks: LibraryTrack[]) => Promise<void>;
}

const PlaybackContext = createContext<PlaybackContextValue | null>(null);

export function PlaybackProvider({ children }: { children: ReactNode }) {
  const service = useMemo(() => getWebPlaybackService(), []);
  const [state, setState] = useState<PlaybackState>(() => service.getState());
  const [options, setOptions] = useState<PlaybackOptions>(() => service.getOptions());
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const unsubscribe = service.subscribe((nextState) => {
      if (!active) return;
      setState(nextState);
      setOptions(service.getOptions());
    });
    void service.initialize().catch((error: unknown) => {
      if (active) {
        setState((current) => ({
          ...current,
          status: 'error',
          error: error instanceof Error ? error.message : 'Playback storage could not be opened.',
        }));
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [service]);

  const value = useMemo<PlaybackContextValue>(() => ({
    service,
    state,
    currentTrack: service.getCurrentTrack(),
    queueTracks: service.getQueueTracks(),
    options,
    nowPlayingOpen,
    openNowPlaying: () => setNowPlayingOpen(true),
    closeNowPlaying: () => setNowPlayingOpen(false),
    playContext: (tracks, startTrackId) => service.playContext(tracks, startTrackId),
    playShuffled: (tracks) => service.playShuffled
      ? service.playShuffled(tracks)
      : (tracks[0] ? service.playContext(tracks, tracks[0].id) : Promise.resolve()),
  }), [service, state, options, nowPlayingOpen]);

  return <PlaybackContext.Provider value={value}>{children}</PlaybackContext.Provider>;
}

export function useOptionalPlayback(): PlaybackContextValue | null {
  return useContext(PlaybackContext);
}

export function usePlayback(): PlaybackContextValue {
  const context = useContext(PlaybackContext);
  if (!context) throw new Error('usePlayback must be used inside PlaybackProvider.');
  return context;
}
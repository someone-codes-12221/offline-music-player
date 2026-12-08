import { Pause, Play } from 'lucide-react';
import { Artwork } from '../../components/common/Artwork';
import type { LibraryTrack } from '../../types/library';
import type { PlaybackState } from '../../types/music';
import type { WebPlaybackService } from '../../services/playback/WebPlaybackService';

interface MiniPlayerProps {
  track: LibraryTrack | null;
  state: PlaybackState;
  service: WebPlaybackService;
  onOpen: () => void;
}

export function MiniPlayer({ track, state, service, onOpen }: MiniPlayerProps) {
  if (!track) return null;
  const progress = state.durationMs > 0 ? Math.min(100, (state.positionMs / state.durationMs) * 100) : 0;

  return (
    <aside className="mini-player" aria-label="Now playing">
      <button className="mini-player__open" type="button" onClick={onOpen} aria-label={'Open now playing: ' + track.title}>
        <Artwork artworkId={track.artworkId} alt="" className="mini-player__artwork" />
        <span className="mini-player__metadata">
          <strong className="mini-player__title">{track.title}</strong>
          <span className="mini-player__artist">{track.artist || 'Unknown Artist'}</span>
        </span>
      </button>
      <button
        className="mini-player__toggle"
        type="button"
        aria-label={state.status === 'playing' ? 'Pause' : 'Play'}
        onClick={() => void (state.status === 'playing' ? service.pause() : service.play())}
      >
        {state.status === 'playing' ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}
      </button>
      <span className="mini-player__progress" aria-hidden="true"><span style={{ width: progress + '%' }} /></span>
      {state.isBuffering ? <span className="mini-player__loading" aria-label="Buffering" /> : null}
    </aside>
  );
}
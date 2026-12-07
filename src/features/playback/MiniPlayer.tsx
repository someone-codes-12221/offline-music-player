import { Music2 } from 'lucide-react';
import type { Track } from '../../types/music';

interface MiniPlayerProps {
  track: Track | null;
}

export function MiniPlayer({ track }: MiniPlayerProps) {
  if (!track) {
    return null;
  }

  return (
    <div className="mini-player" aria-label="Current track">
      <div className="mini-player__artwork" aria-hidden="true">
        <Music2 size={18} strokeWidth={1.5} />
      </div>
      <div className="mini-player__metadata">
        <span className="mini-player__title">{track.title}</span>
        <span className="mini-player__artist">
          {track.artistIds.length > 0 ? 'Track details' : 'Unknown artist'}
        </span>
      </div>
    </div>
  );
}

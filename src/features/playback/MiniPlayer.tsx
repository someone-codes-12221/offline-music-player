import { Pause, Play } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Artwork } from '../../components/common/Artwork';
import { usePlayback } from './PlaybackContext';
import './playback.css';

export function MiniPlayer() {
  const navigate = useNavigate();
  const { snapshot, service } = usePlayback();
  const track = snapshot.currentTrack;

  if (!track) return null;

  const progress = snapshot.durationMs > 0
    ? Math.min(100, snapshot.positionMs / snapshot.durationMs * 100)
    : 0;
  const isPlaying = snapshot.status === 'playing' || snapshot.status === 'buffering';

  return (
    <div className="mini-player" aria-label="Current track player">
      <button
        className="mini-player__open"
        type="button"
        onClick={() => navigate('/now-playing')}
        aria-label={'Open Now Playing: ' + track.title}
      >
        <Artwork artworkId={track.artworkId} alt="" className="mini-player__artwork" />
        <span className="mini-player__metadata">
          <span className="mini-player__title">{track.title}</span>
          <span className="mini-player__artist">{track.artist || 'Unknown artist'}</span>
        </span>
      </button>
      <button
        className="mini-player__toggle"
        type="button"
        onClick={() => void service.togglePlayPause()}
        aria-label={isPlaying ? 'Pause current track' : 'Play current track'}
      >
        {isPlaying ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}
      </button>
      <div className="mini-player__progress" aria-hidden="true">
        <span style={{ width: progress + '%' }} />
      </div>
    </div>
  );
}

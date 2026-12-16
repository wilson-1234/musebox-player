import React from 'react';
import { Music } from 'lucide-react';
import { Track } from '../types/music';
import { getCoverGradient } from '../utils/formatters';

interface TrackCoverProps {
  track: Pick<Track, 'id' | 'title' | 'artist' | 'coverDataUrl'> | null;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  isPlaying?: boolean;
}

export const TrackCover: React.FC<TrackCoverProps> = ({
  track,
  size = 'md',
  isPlaying = false,
}) => {
  const bg = track ? getCoverGradient(`${track.artist}-${track.title}`) : 'linear-gradient(135deg, #334155, #1e293b)';

  return (
    <div
      className={`track-cover track-cover--${size} ${isPlaying ? 'is-playing' : ''}`}
      style={!track?.coverDataUrl ? { background: bg } : undefined}
    >
      {track?.coverDataUrl ? (
        <img
          src={track.coverDataUrl}
          alt={`${track.title} 封面`}
          loading="lazy"
          className="track-cover-img"
        />
      ) : (
        <Music className="track-cover-icon" aria-hidden="true" />
      )}
    </div>
  );
};

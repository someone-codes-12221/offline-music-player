import { useEffect, useState } from 'react';
import { AudioLines } from 'lucide-react';
import { getArtwork } from '../../services/library/database';

interface ArtworkProps {
  artworkId?: string;
  alt: string;
  className?: string;
}

export function Artwork({ artworkId, alt, className = '' }: ArtworkProps) {
  const [loadedArtwork, setLoadedArtwork] = useState<{ id: string; url: string }>();

  useEffect(() => {
    let objectUrl: string | undefined;
    let cancelled = false;
    if (artworkId) {
      void getArtwork(artworkId).then((record) => {
        if (record && !cancelled) {
          objectUrl = URL.createObjectURL(record.blob);
          setLoadedArtwork({ id: artworkId, url: objectUrl });
        }
      }).catch(() => undefined);
    }
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [artworkId]);

  const url = loadedArtwork && loadedArtwork.id === artworkId ? loadedArtwork.url : undefined;

  return (
    <span className={'library-artwork ' + className} aria-label={alt} role="img">
      {url ? <img src={url} alt="" loading="lazy" decoding="async" /> : <AudioLines size={20} strokeWidth={1.4} aria-hidden="true" />}
    </span>
  );
}

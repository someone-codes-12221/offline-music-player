import { useState } from 'react';
import {
  Disc3,
  Heart,
  ListMusic,
  Mic2,
  Music2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';
import './library.css';

type LibrarySection = 'songs' | 'albums' | 'artists' | 'playlists' | 'favourites';

interface LibrarySectionConfig {
  id: LibrarySection;
  label: string;
  icon: LucideIcon;
  emptyTitle: string;
  description: string;
  artworkFirst: boolean;
}

const LIBRARY_SECTIONS: readonly LibrarySectionConfig[] = [
  {
    id: 'songs',
    label: 'Songs',
    icon: Music2,
    emptyTitle: 'No songs yet',
    description: 'Your tracks will appear in an information-rich list after local music access is connected.',
    artworkFirst: false,
  },
  {
    id: 'albums',
    label: 'Albums',
    icon: Disc3,
    emptyTitle: 'No albums yet',
    description: 'Album artwork and details from your collection will live here.',
    artworkFirst: true,
  },
  {
    id: 'artists',
    label: 'Artists',
    icon: Mic2,
    emptyTitle: 'No artists yet',
    description: 'Artists discovered in your local collection will be gathered here.',
    artworkFirst: true,
  },
  {
    id: 'playlists',
    label: 'Playlists',
    icon: ListMusic,
    emptyTitle: 'No playlists yet',
    description: 'Your own playlists will have a dedicated home here.',
    artworkFirst: false,
  },
  {
    id: 'favourites',
    label: 'Favourites',
    icon: Heart,
    emptyTitle: 'No favourites yet',
    description: 'The music you mark as a favourite will be easy to find here.',
    artworkFirst: false,
  },
];

export function LibraryPage() {
  const [activeSection, setActiveSection] = useState<LibrarySection>('songs');
  const activeConfig = LIBRARY_SECTIONS.find((section) => section.id === activeSection);

  if (!activeConfig) {
    return null;
  }

  const ActiveIcon = activeConfig.icon;

  return (
    <div className="page page-enter library-page">
      <header className="library-heading">
        <p className="eyebrow">YOUR MUSIC, IN ONE PLACE</p>
        <div className="library-heading__row">
          <h1>Library<span>.</span></h1>
          <span className="library-heading__index">01—05</span>
        </div>
        <p className="library-heading__description">
          Everything you keep. Nothing you have to stream.
        </p>
      </header>

      <div className="library-tabs-wrap">
        <div className="library-tabs" role="tablist" aria-label="Library sections">
          {LIBRARY_SECTIONS.map((section) => {
            const Icon = section.icon;
            const isActive = section.id === activeSection;

            return (
              <button
                key={section.id}
                id={'tab-' + section.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls="library-panel"
                className={'library-tab' + (isActive ? ' is-active' : '')}
                onClick={() => setActiveSection(section.id)}
              >
                <Icon size={16} strokeWidth={1.65} aria-hidden="true" />
                <span>{section.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <section
        className="library-panel"
        id="library-panel"
        role="tabpanel"
        aria-labelledby={'tab-' + activeConfig.id}
        tabIndex={0}
      >
        <div className="library-panel__topline">
          <span className="eyebrow">BROWSE / {activeConfig.label.toUpperCase()}</span>
          <span className="library-panel__count">—</span>
        </div>
        <EmptyState
          icon={ActiveIcon}
          title={activeConfig.emptyTitle}
          description={activeConfig.description}
          variant={activeConfig.artworkFirst ? 'artwork' : 'list'}
        />
        <p className="library-footnote">
          Local file discovery and importing are planned for a later phase.
        </p>
      </section>
    </div>
  );
}

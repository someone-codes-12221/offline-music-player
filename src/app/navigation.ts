import { Activity, Disc3, Heart, House, ListMusic, Mic2, Music2, Search } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type LibrarySection = 'songs' | 'albums' | 'artists' | 'playlists' | 'favourites';

export interface NavigationItemConfig {
  readonly id: 'home' | 'search' | 'insights';
  readonly label: string;
  readonly to: string;
  readonly icon: LucideIcon;
  readonly visible: boolean;
  readonly order: number;
}

export interface MusicCategoryConfig {
  readonly id: LibrarySection;
  readonly label: string;
  readonly icon: LucideIcon;
}

export const NAVIGATION_ITEMS: readonly NavigationItemConfig[] = [
  { id: 'home', label: 'Home', to: '/', icon: House, visible: true, order: 0 },
  { id: 'search', label: 'Search', to: '/search', icon: Search, visible: true, order: 1 },
  { id: 'insights', label: 'Listening Insights', to: '/insights', icon: Activity, visible: true, order: 2 },
];

export const MUSIC_CATEGORY_ITEMS: readonly MusicCategoryConfig[] = [
  { id: 'songs', label: 'Songs', icon: Music2 },
  { id: 'albums', label: 'Albums', icon: Disc3 },
  { id: 'artists', label: 'Artists', icon: Mic2 },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'favourites', label: 'Favourites', icon: Heart },
];

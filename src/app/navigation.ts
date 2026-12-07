import { House, Library } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavigationItemConfig {
  readonly id: 'home' | 'library';
  readonly label: string;
  readonly to: string;
  readonly icon: LucideIcon;
  readonly visible: boolean;
  readonly order: number;
}

export const NAVIGATION_ITEMS: readonly NavigationItemConfig[] = [
  {
    id: 'home',
    label: 'Home',
    to: '/',
    icon: House,
    visible: true,
    order: 0,
  },
  {
    id: 'library',
    label: 'Library',
    to: '/library',
    icon: Library,
    visible: true,
    order: 1,
  },
];

export type ThemeMode = 'system' | 'light' | 'dark';
export type MotionPreference = 'system' | 'reduced' | 'full';
export type SurfaceStyle = 'graphite' | 'matte' | 'translucent';
export type NavigationStyle = 'bottom-bar' | 'compact-bar' | 'rail';

export interface ThemePreferences {
  mode: ThemeMode;
  accentColor: string;
  ambientColor: string;
  surfaceStyle: SurfaceStyle;
  typographyScale: number;
  motion: MotionPreference;
}

export interface NavigationPreference {
  id: string;
  label: string;
  icon: string;
  visible: boolean;
  order: number;
}

export interface UserSettings {
  schemaVersion: 1;
  theme: ThemePreferences;
  navigationStyle: NavigationStyle;
  navigationItems: NavigationPreference[];
  language: string;
}

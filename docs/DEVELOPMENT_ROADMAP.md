# Development roadmap

This roadmap preserves the agreed direction. Only Phase 1 is being implemented by this change.

## Current phase — Phase 1: foundation and architecture

- [x] React, Vite, and TypeScript project foundation
- [x] Hash-based routing and GitHub Pages base path
- [x] Mobile-first Home and Library shell
- [x] Shared navigation and empty-state components
- [x] Music, playback, theme, settings, and platform contracts
- [x] Design tokens and reduced-motion-aware CSS motion
- [x] PWA manifest and application-shell precaching
- [x] Tests, linting, type checks, CI, Pages deployment workflow
- [x] Product and architecture documentation

## Upcoming implementation — Phase 2: local library access

Planned scope:
- Design a local media permission and discovery flow.
- Introduce web/native media-library adapters without coupling UI to platform APIs.
- Read local audio metadata and artwork where supported.
- Create a local persistence layer for library metadata and user settings.
- Populate Songs, Albums, Artists, and Favourites from actual local files.
- Keep unsupported browser cases explicit and prepare Android-specific access for the packaged app.

This phase is not started by the Phase 1 foundation change.

## Future features

### Phase 3 — Playback engine
- Real audio playback, queue, seek, shuffle, repeat, and playback state.
- Separate audio engine from React presentation.
- Playback persistence and error recovery.

### Phase 4 — Library experience
- Sorting, filtering, search, album/artist detail pages.
- Playlist creation and editing.
- Artwork extraction, caching, and refresh handling.

### Phase 5 — Now Playing and audio experience
- Full-screen Now Playing presentation.
- Artwork-led ambient colour.
- Lyrics and visualizer foundations where device performance allows.
- Reliable mini-player behaviour.

### Phase 6 — Customisation Studio
- Theme, colour, typography, spacing, and layout customisation.
- Navigation ordering, visibility, icon, label, and supported style choices.
- Screen-specific presentation, motion options, and artwork layouts.
- Presets with local save and import/export.

### Phase 7 — Collections and insight
- Separate smart-collections area for On Repeat, Forgotten Favourites, Most Played, and similar views.
- Local listening statistics and history.
- No cloud analytics or data collection.

### Phase 8 — Android integration and hardening
- Add Capacitor or a suitable native Android shell when the app requirements are defined.
- Implement background playback, media notification/session integration, audio focus, and lifecycle handling.
- Verify storage permissions, device compatibility, battery behaviour, and release packaging.

## Explicitly deferred

- Local audio scanning, importing, and playback in Phase 1.
- Streaming, remote APIs, account/login, cloud sync, and analytics.
- Capacitor and native Android plugins.
- Lyrics, visualizers, smart collections, detailed statistics, playlist editing.
- Full Customisation Studio and preset exchange.
- UI sound effects and haptic feedback.
- Final product name, logo, and brand assets.

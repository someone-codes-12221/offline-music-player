# Development roadmap

This roadmap tracks the web library implementation separately from later native and playback work.

## Current implementation — Phase 2: local music library

- [x] First-run setup with folder selection and individual file import.
- [x] Feature-detected File System Access API directory/file pickers.
- [x] Fallback multi-file and `webkitdirectory` imports.
- [x] IndexedDB schema for tracks, albums, artists, folders, audio sources, artwork and preferences.
- [x] Browser metadata extraction for MP3, FLAC, WAV, M4A, AAC and OGG.
- [x] Embedded front-cover artwork extraction and local artwork storage.
- [x] Per-file scan progress, error recovery, unsupported-file skipping and duplicate matching.
- [x] Songs, Albums, Artists and Favourites views backed by imported data.
- [x] Local global search, persistent favourites and excluded source/track controls.
- [x] Manual folder refresh and fallback-folder reselection flow.
- [x] Home counts and recently-added section backed by the local library.
- [x] Architecture, browser limitations and local storage documented.
- [ ] Physical validation on a representative set of Android browsers and large real-world libraries.
- [ ] Native Android storage integration (deferred to Phase 8).

Phase 2 is the browser implementation. A successful CI build and simulated IndexedDB tests do not substitute for physical-device checks. Web playback is not part of this phase.

## Future features

### Phase 3 — Playback engine
- Real audio playback, queue, seek, shuffle, repeat, and playback state.
- Separate audio engine from React presentation.
- Playback persistence and error recovery.

### Phase 4 — Library experience
- Sorting, filtering, album/artist detail pages, playlist creation and editing.
- Large-library virtualisation and further artwork/query optimisation.

### Phase 5 — Now Playing and audio experience
- Full-screen Now Playing presentation.
- Artwork-led ambient colour.
- Lyrics and visualizer foundations where device performance allows.
- Reliable mini-player behaviour.

### Phase 6 — Customisation Studio
- Theme, colour, typography, spacing and layout customisation.
- Navigation ordering, visibility, icon, label and supported style choices.
- Screen-specific presentation, motion options and artwork layouts.
- Presets with local save and import/export.

### Phase 7 — Collections and insight
- Separate smart-collections area for On Repeat, Forgotten Favourites, Most Played, and similar views.
- Local listening statistics and history.
- No cloud analytics or data collection.

### Phase 8 — Android integration and hardening
- Add Capacitor or a suitable native Android shell when app requirements are defined.
- Implement Android SAF/MediaStore access, background playback, media notifications/session integration, audio focus and lifecycle handling.
- Verify storage permissions, device compatibility, battery behaviour and release packaging.

## Explicitly deferred

- Audio playback, queue management, background playback and Now Playing.
- Playlist creation/editing and album/artist detail screens.
- Native Android storage APIs and Capacitor.
- Lyrics, visualizers, smart collections and detailed listening statistics.
- Full Customisation Studio and preset exchange.
- UI sound effects and haptic feedback.
- Final product name, logo and brand assets.

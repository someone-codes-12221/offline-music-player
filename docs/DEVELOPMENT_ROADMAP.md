# Development roadmap

This roadmap separates the implemented browser-local library and playback foundation from future Android/native and product experiences.

## Implemented — Phase 2: local music library

- [x] First-run setup with folder selection and individual file import.
- [x] Feature-detected File System Access API directory/file pickers.
- [x] Fallback multi-file and directory input imports.
- [x] IndexedDB schema for tracks, albums, artists, folders, audio sources, artwork and preferences.
- [x] Browser metadata extraction for MP3, FLAC, WAV, M4A, AAC and OGG.
- [x] Embedded front-cover artwork extraction and local artwork storage.
- [x] Per-file scan progress, error recovery, unsupported-file skipping and duplicate matching.
- [x] Songs, Albums, Artists and Favourites views backed by imported data.
- [x] Local global search, persistent favourites and excluded source/track controls.
- [x] Manual folder refresh and fallback-folder reselection flow.
- [x] Home counts and recently-added section backed by the local library.
- [x] Architecture, browser limitations and local storage documented.

## Implemented — Phase 3: playback engine and Now Playing

- [x] One application-scoped browser playback service and one HTMLAudioElement.
- [x] Platform-independent playback service contract for later native replacement.
- [x] Play/pause, next/previous, seeking, progress, duration, volume/mute and playback speed.
- [x] Loading, buffering, decode failures and local-source recovery messages.
- [x] Queue created from the Songs list, album tracklist and artist tracklist.
- [x] Queue panel, play-next/add-to-end, play an upcoming track, remove upcoming tracks, reorder and clear upcoming.
- [x] Shuffle off, normal shuffle and weighted Smart Shuffle using local play counts/recency.
- [x] Repeat off, repeat all and repeat current track.
- [x] Queue/settings persistence and per-track resume positions in IndexedDB.
- [x] Local listening history, recent-played timestamps and meaningful play-count updates.
- [x] Existing handle/blob source resolution, permission recheck and object-URL cleanup.
- [x] Explicit reselect recovery for one missing local file source.
- [x] Persistent mini-player and immersive Now Playing screen.
- [x] Sleep timer presets/custom countdown, stop-after-track and optional 10-second fade-out.
- [x] Browser Media Session metadata and supported transport/seek actions.
- [x] Artwork-led ambient colour, responsive layout and reduced-motion support.
- [ ] Physical Android-device playback and browser compatibility checks across common codecs/devices.

### Phase 3 browser limitations

- Crossfade is not provided by the single-deck browser engine.
- Gapless playback cannot be guaranteed across browsers, codecs and devices.
- Media Session does not guarantee Android lock-screen/notification controls, background survival after the browser closes, audio focus, Bluetooth/headset actions or phone-call interruption handling.
- Sleep timers are active only while the app page is alive and are not restored after reload.
- File System Access handles/permissions are browser-dependent; fallback file-input imports are local Blob snapshots.
- Automated tests use a mocked audio element and simulated IndexedDB. They validate engine logic, not real codec decoding or physical-device output.

## Future features

### Phase 4 — Library experience
- Sorting and filtering across Songs, Albums, Artists and Favourites.
- Album and artist detail pages.
- Playlist creation/editing and playlist-backed queue contexts.
- Large-library virtualisation and further artwork/query optimisation.

### Phase 5 — Customisation Studio
- Theme, colour, typography, spacing and layout customisation.
- Navigation ordering, visibility, icon, label and supported style choices.
- Screen-specific presentation, motion options and artwork layouts.
- Presets with local save and import/export.

### Phase 6 — Collections and insight
- Separate smart-collections area for On Repeat, Forgotten Favourites, Most Played and similar views.
- Expanded local listening statistics and history.
- No cloud analytics or data collection.

### Phase 7 — Android integration and hardening
- Add Capacitor or a suitable native Android shell when app requirements are defined.
- Implement Android MediaStore/SAF access, background playback, media notifications/session integration, audio focus and lifecycle handling.
- Native playback adapter with reliable Android lock-screen/headset controls and interruption handling.
- Reassess gapless/crossfade capability with native audio APIs.
- Validate browser/native codecs, storage permissions, device compatibility, battery behaviour and release packaging.

## Explicitly deferred

- Playlist creation/editing and playlist queue contexts.
- Crossfade and guaranteed gapless playback.
- Native Android storage APIs, background playback, audio focus, media notifications and headset controls.
- Lyrics and visualizer experiences.
- Full Customisation Studio and preset exchange.
- UI sound effects and haptic feedback.
- Final product name, logo and brand assets.

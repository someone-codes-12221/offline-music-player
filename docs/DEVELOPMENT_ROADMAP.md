# Development roadmap

This roadmap tracks the browser library and playback foundation separately from later native Android work.

## Phase 1 — Application foundation

- [x] Mobile-first React, TypeScript and Vite application shell.
- [x] Hash-based routing for GitHub Pages.
- [x] Theme tokens, responsive navigation, reduced-motion defaults and PWA shell setup.
- [x] Product, architecture and decision documentation.

## Phase 2 — Local music library

- [x] First-run setup with folder selection and individual file import.
- [x] Feature-detected File System Access API directory/file pickers.
- [x] Fallback multi-file and webkitdirectory imports.
- [x] IndexedDB schema for tracks, albums, artists, folders, audio sources, artwork and preferences.
- [x] Browser metadata extraction for MP3, FLAC, WAV, M4A, AAC and OGG.
- [x] Embedded front-cover artwork extraction and local artwork storage.
- [x] Per-file scan progress, error recovery, unsupported-file skipping and duplicate matching.
- [x] Songs, Albums, Artists and Favourites views backed by imported data.
- [x] Local global search, persistent favourites and excluded source/track controls.
- [x] Manual folder refresh and fallback-folder reselection flow.
- [x] Home counts and recently-added section backed by the local library.
- [x] Architecture, browser limitations and local storage documented.
- [ ] Physical validation on representative Android browsers and large real-world libraries.
- [ ] Native Android storage integration (Phase 8).

## Phase 3 — Playback engine and Now Playing

- [x] One shared browser audio element behind a platform-independent playback service.
- [x] Resolve original file handles at play time and reuse existing fallback Blobs; do not re-import or upload music during playback.
- [x] Explicit errors for missing files, expired permissions, decode errors and unsupported audio.
- [x] Persistent queue, song/album/artist playback contexts, Play next, add, remove, clear and drag reorder.
- [x] Normal shuffle, locally history-weighted Smart Shuffle, repeat off/all/one.
- [x] Persistent mini-player and immersive Now Playing screen.
- [x] Seek, progress, duration, volume, mute and playback-speed controls.
- [x] Local play history, play counts, listening duration, per-track resume positions and persisted queue/settings.
- [x] Sleep timer presets, custom countdown, stop-after-current-track, fade-out and cancel.
- [x] Browser Media Session metadata and supported transport/seek actions.
- [x] Artwork-derived local ambient colour, reduced-motion-aware transitions and buffering/error states.
- [x] IndexedDB version 3 migration adds playback, history, resume and playback-options stores without deleting Phase 2 records.
- [ ] Physical audio verification on supported Android browsers, including file-handle permission recovery and lock-screen behaviour.
- [ ] Native Android background playback, audio focus and notification controls (Phase 8).
- [ ] Crossfade and guaranteed gapless playback; browser support is not reliable enough to promise.

The browser implementation is not equivalent to a native Android media service. Media Session actions are best-effort and background playback behaviour varies by browser and OS. Browser audio cannot guarantee crossfade or perfect gapless transitions.

## Phase 4 — Visualizer Studio and animated lyrics

- [x] Add a local Visualizer Studio route with Spectrum Bars, Waveform, Oscilloscope, Radial, Particle, Fluid and Album Art Reactive modes.
- [x] Connect one Web Audio analyser to the existing shared audio element; preserve the output route and report unsupported analysis honestly.
- [x] Add visualizer palette, shape, movement and background controls with eight real presets and local custom preset save/rename/delete.
- [x] Add optional compact Now Playing visualizer integration and a dedicated immersive visualizer mode.
- [x] Add local embedded-lyrics extraction where parser tags expose lyric text, LRC import, plain-text import, editing and per-track association.
- [x] Add six lyric presentation styles, manual/random selection, style locking, typography controls and local lyrics presets.
- [x] Align timestamped LRC lines to shared playback position and seeking; mark plain text as untimed.
- [x] Add IndexedDB version 4 experience settings, presets and lyrics stores without deleting existing records.
- [x] Add parser, persistence, analyser-graph and Now Playing entry-point regression tests.
- [ ] Physical Android browser verification for analyser output, playback continuity, touch/full-screen behaviour, battery use and narrow-screen quality.
- [ ] Profile canvas performance on a range of low- and mid-range Android devices; browser automation is not a substitute for these checks.

The Web Audio path is optional and created only after a user action. When unsupported or blocked, playback continues through the shared engine without a pretend visualizer signal. Embedded lyric availability depends on the tags actually present and on parser exposure. Word-level synchronisation and external lyrics fetching are intentionally out of scope.

## Phase 5 — Expanded library experience

- [ ] Playlist creation, editing and queue-to-playlist save using one unified local playlist model.
- [ ] Album and artist detail screens.
- [ ] Sorting, filtering and large-library virtualisation.
- [ ] Further artwork and metadata query optimisation.

## Phase 6 — Customisation Studio

- [ ] Theme, colour, typography, spacing and layout customisation.
- [ ] Navigation ordering, visibility, icon, label and supported style choices.
- [ ] Screen-specific presentation, motion options and artwork layouts.
- [ ] Presets with local save and import/export.

## Phase 7 — Collections and insight

- [ ] Separate smart-collections area for On Repeat, Forgotten Favourites, Most Played and similar views.
- [ ] Local listening statistics and history presentation.
- [ ] No cloud analytics or data collection.

## Phase 8 — Android integration and hardening

- [ ] Add Capacitor or a suitable native Android shell when required Android services are defined.
- [ ] Implement Android SAF/MediaStore access, native background playback, a foreground media service, media notifications/session integration, audio focus and lifecycle handling.
- [ ] Verify storage permissions, device compatibility, battery behaviour, Bluetooth/headset/phone-call interruptions and release packaging.
- [ ] Evaluate native crossfade and gapless support with actual devices and codecs.

## Explicitly deferred

- Native Android background playback, Android notifications, audio focus and native file APIs.
- Guaranteed crossfade and gapless transitions in the browser.
- Full Customisation Studio and preset exchange.
- Lyrics and visualizer experiences.
- Final product name, logo and brand assets.

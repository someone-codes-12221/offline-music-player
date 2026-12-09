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

## Phase 4 — Visualizer Studio and animated lyrics (CANCELLED / REVERTED)

The Phase 4 visualizer and animated-lyrics experiment has been reverted. Its routes, controls, rendering systems, analyser integration, lyrics parser and experience settings are not part of the application. Phase 3 remains the current playback foundation. No replacement feature has been introduced.

## Phase 5 — Expanded library experience

- [ ] Playlist creation, editing and queue-to-playlist save using one unified local playlist model.
- [ ] Album and artist detail screens.
- [ ] Sorting, filtering and large-library virtualisation.
- [ ] Further artwork and metadata query optimisation.

## Phase 5.1 — Listening history engine

- [x] Measure real, continuous media-time progress through the shared playback service.
- [x] Count one play only after at least 75% of a finite, verified track duration is listened to.
- [x] Exclude skips, forward seeks, paused time and buffering gaps; preserve one session across pause/resume.
- [x] Give each replay an independent qualification session and prevent duplicate records.
- [x] Store metadata snapshots, qualification time, listened duration and total duration in the existing local IndexedDB history store.
- [x] Retain history indefinitely and keep listening data on-device.
- [x] Add threshold, seeking, replay, pause/resume and reload tests; leave player UI and navigation unchanged.
- [x] Update product, architecture and decision documentation.

The dashboard presentation is delivered in Phase 5.2. Rankings, Top Artists/Tracks/Albums and smart collections remain separate future work and are not part of Phase 5.1 or 5.2.
 
## Phase 5.2 — Listening Insights dashboard

- [x] Add a dedicated Listening Insights route linked from the existing hamburger navigation panel only.
- [x] Read all qualifying Phase 5.1 records from the existing IndexedDB history store; do not add tracking or analytics storage.
- [x] Calculate listening time, qualifying sessions, unique artists and unique albums from stored records.
- [x] Add Listening Time / Tracks Played chart metrics without resetting the selected date range.
- [x] Add All Time, Today, This Week, This Month, This Year and inclusive Custom Range filters using local calendar boundaries.
- [x] Handle empty history, empty periods, invalid custom ranges and narrow mobile layouts.
- [x] Test aggregation, chart buckets, date boundaries, custom ranges, default selection, navigation and empty states.
- [x] Update product, architecture and decision documentation.

Top Artists, Top Tracks and Top Albums are delivered in Phase 5.3. No Recently Played section, streaks, badges or shareable recaps are included.

## Phase 5.3 — Music rankings

- [x] Add Top Artists, Top Tracks and Top Albums to the existing Listening Insights dashboard.
- [x] Show five entries by default and provide complete View All rankings.
- [x] Add independent Play Count and Listening Time sorting, with Play Count as the default.
- [x] Keep each sort selection active while opening the complete ranking.
- [x] Derive rankings from the dashboard's existing date-filtered qualifying history records.
- [x] Aggregate qualifying sessions and measured listening duration across track, artist and album groups.
- [x] Enrich rankings with current library metadata/artwork and retain deleted-track history snapshots as fallbacks.
- [x] Add deterministic tie-breaking and tests for aggregation, sorting, date filters, full lists and missing metadata.
- [x] Update product, architecture and decision documentation.

The feature is read-only and adds no tracking pipeline, playback changes, IndexedDB schema changes, dependencies, route or navigation destinations.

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
- Final product name, logo and brand assets.

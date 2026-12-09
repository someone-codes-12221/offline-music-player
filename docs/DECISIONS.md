# Architecture and product decisions

## D-001 — Product identity stays undecided
**Decision:** Do not invent a final app name or logo.  
**Reason:** Product identity has not been confirmed. Repository and manifest labels are descriptive placeholders only.

## D-002 — Mobile-first web shell first
**Decision:** Build the first interface with React, Vite and TypeScript, targeting Android phone dimensions.  
**Reason:** It provides a fast iteration surface while preserving a clean boundary for later Android packaging.

## D-003 — HashRouter for GitHub Pages
**Decision:** Use React Router HashRouter.  
**Reason:** GitHub Pages serves static files and does not provide application-specific route rewriting. Hash routes avoid refresh and deep-link 404s.

## D-004 — Repository-scoped Vite base
**Decision:** Set Vite base to /offline-music-player/.  
**Reason:** This is a project site under the repository path, not a user/org root site.

## D-005 — PWA shell cache only
**Decision:** Generate the service worker with Workbox and precache only app shell/static visual assets. Exclude audio file extensions and any music-library data.  
**Reason:** The PWA should relaunch offline after its first successful load without pretending that device music access or offline playback has been implemented.

## D-006 — Local fonts and assets
**Decision:** Use system font stacks and local assets only. Do not fetch remote fonts, artwork or images.  
**Reason:** Reliable offline operation, privacy and a consistent visual identity.

## D-007 — Platform adapters own device integration
**Decision:** Define local media, platform capability and playback contracts separately from UI.  
**Reason:** Future Android services should not require feature components to import native APIs or rewrite their state model.

## D-008 — No playback simulation
**Decision:** The mini-player renders nothing while there is no current track. No fake track, progress bar or working-looking audio controls are included.  
**Reason:** The shell must communicate implementation status honestly.

## D-009 — Configuration-driven navigation
**Decision:** Store initial navigation destinations in a typed configuration.  
**Reason:** Later customisation can reorder, hide, relabel and change supported icons/styles without restructuring the shell.

## D-010 — Tokens before visual customisation
**Decision:** Use semantic CSS variables for colour, spacing, typography, surfaces, shadows and motion.  
**Reason:** Future theme switching and Customisation Studio should change token/configuration values rather than rewrite component styles.

## D-011 — Reduced motion is a first-class setting
**Decision:** All shared motion must respect prefers-reduced-motion. Keep ambient motion slow and transform-based.  
**Reason:** Accessibility and performance on mid-range devices.

## D-012 — Smart collections stay separate from Home
**Decision:** On Repeat, Forgotten Favourites, Most Played and related smart collections will live in a separate collections area.  
**Reason:** The Home page remains focused on editorial highlights and the user's own recent/added music.

## D-013 — Capacitor is deferred
**Decision:** Do not install Capacitor in the browser library phase.  
**Reason:** Native integration should be introduced when the required Android media, background playback and notification contracts are ready.

## D-014 — Use the maintained hybrid metadata parser
**Decision:** Use `music-metadata` through a dynamic browser-bundled import; do not use the deprecated `music-metadata-browser` package.  
**Reason:** The browser-specific wrapper is discontinued; the maintained parser accepts Blob input in browsers and exposes common tags, technical properties and embedded pictures.

## D-015 — IndexedDB is the local library database
**Decision:** Store library metadata, folder handles, imported audio Blobs, artwork and preferences in versioned IndexedDB stores, using the small `idb` wrapper.  
**Reason:** Data remains local to the web origin, supports structured-cloneable file handles in compatible browsers and avoids an external service.

## D-016 — Browser file access is progressive enhancement
**Decision:** Prefer `showDirectoryPicker()`/`showOpenFilePicker()` handles when present; fall back to `webkitdirectory` and multi-file inputs. Persist fallback audio copies locally and require folder reselection for later scans.  
**Reason:** The File System Access pickers are not available in all major browser engines, while directory input provides broader but snapshot-only access.

## D-017 — Scanning is always user-initiated
**Decision:** Scan only after the user selects/imports a source or taps Refresh. Do not scan automatically in the background.  
**Reason:** Predictable device/storage usage, privacy and explicit user control.

## D-018 — Duplicates are not title-based
**Decision:** Use sampled file-content fingerprints and folder-relative source identity, never title alone.  
**Reason:** Different audio files can share titles; rescans of the same source path should update the existing record rather than create a duplicate.


## D-019 — One shared browser audio engine

**Decision:** A single lazily-created WebPlaybackService owns one HTMLAudioElement, queue, state, local source resolution and browser media integration. React consumes it through one application-level provider.

**Reason:** Navigation must not create, reset or multiply playback engines. The same contract can later be implemented by a native Android service.

## D-020 — Playback metadata is separate from audio bytes

**Decision:** Persist queue state, resume positions, playback settings and listening-history events in new IndexedDB stores. At play time, resolve only the selected track's existing StoredAudioSource. Handle-backed files use a short-lived object URL; Phase 2 fallback Blobs are used as already stored. Revoke temporary URLs on track replacement/disposal.

**Reason:** Playback should reuse original file handles wherever available and must not silently duplicate the whole music library.

## D-021 — Listening history is local and event-based

**Decision:** Record history only after the browser emits an actual playing event, and update listened duration from audio time updates. Keep play counts, last-played timestamps and resume positions on-device.

**Reason:** This provides real data for Smart Shuffle without inventing plays or collecting listening analytics remotely.

## D-022 — Browser transition limits are explicit

**Decision:** Do not claim crossfade or perfect gapless playback in the browser implementation. Browser codec support, audio scheduling, autoplay rules and output routing vary by device.

**Reason:** A false reliability promise would undermine the offline player. Native Android can evaluate stronger support behind the existing playback boundary.

## D-023 — Browser Media Session is progressive enhancement

**Decision:** Register metadata, transport and seek actions only where navigator.mediaSession is available, and document OS/browser-specific limitations.

**Reason:** Media Session availability does not itself provide a reliable Android foreground service, notification controls, audio focus or Bluetooth lifecycle events.


## D-024 — Persist the queue cursor and source order
**Decision:** Restore the saved current track at its original index in the queue and persist the pre-shuffle source order separately.  
**Reason:** Reloading must not replay tracks that were already before the current track, and disabling shuffle after a reload must recover the original queue order.

## D-025 — Flush measured listening sessions at lifecycle boundaries
**Decision:** Accumulate listening duration from real audio time updates and flush the active session on pause, track changes, completion and service disposal. A pause/resume cycle remains one playback session.  
**Reason:** Short listening sessions must not be lost between periodic writes, and play counts must not increase because a user resumes the same track.


## D-026 — One optional analyser graph on the shared player (REVERTED)

**Historical decision:** During the Phase 4 experiment, a Web Audio graph was planned over the shared player element. This analyser infrastructure has been removed and is not part of the active playback service.

**Disposition:** Reverted by D-028. The normal HTML audio playback path is restored.

## D-027 — Lyrics stay local and track-associated (CANCELLED)

**Historical decision:** During the Phase 4 experiment, embedded lyrics, imported LRC and plain-text lyrics were stored against local track IDs. This lyrics feature is cancelled and is no longer read or written by the application.

**Disposition:** Cancelled by D-028. Existing version-4 stores, if present, are left untouched for data safety.

## D-028 — Cancel the Phase 4 visualizer and lyrics experiment

**Decision:** Revert Visualizer Studio, animated lyrics and their playback/database integrations. Keep Phase 3 as the current playback foundation; do not introduce replacement playback features.

**Reason:** The product is returning to the stable local-library and browser-playback scope. Existing library, queue, history and resume data must remain intact.


## D-029 — Count only qualifying listening sessions

**Decision:** A play is recorded only after the shared browser playback service measures continuous listening equal to at least 75% of a finite, verified media duration. Pause/resume remains one session; seeks, buffering and paused time are not credited. Each replay must qualify independently. Store the qualification timestamp, measured listened duration, total duration and a track metadata snapshot in the existing IndexedDB history store.

**Reason:** Playback starts and seek positions alone do not prove that a track was meaningfully heard. The threshold makes local play counts reliable without adding another playback engine, a new dependency or remote data collection. Existing history rows remain untouched; a one-time local migration rebuilds track counters from qualifying rows, and only qualifying rows contribute to new play counts. An explicit Previous action that restarts the current track begins a fresh listening session.


## D-030 — Listening Insights reads the qualifying history store

**Decision:** Build Listening Insights as a dedicated route linked from the existing hamburger navigation panel, not the bottom navigation. Calculate overview statistics and chart buckets directly from every qualifying Phase 5.1 record in the existing IndexedDB `history` store. Use local calendar boundaries for preset and custom date ranges; the end date of a custom range is inclusive.

**Reason:** Analytics must describe the same real listening sessions used by play counts without creating a second tracker, remote collection path or database. Keeping aggregation read-only preserves the playback engine and makes date/metric switching a presentation concern. Rankings and Top Artists/Tracks/Albums remain deferred to Phase 5.3.


## D-031 — Music rankings aggregate the filtered qualifying history

**Decision:** Top Artists, Top Tracks and Top Albums in Listening Insights are calculated from the same Phase 5.1 qualifying history records already filtered for the dashboard's active date range. Count one qualifying session as one play for its track and associated artist/album groups, and sum the event's measured listened duration. Use current library records to enrich album identity, metadata and artwork; retain event snapshots as the fallback for deleted tracks. Each ranking has independent Play Count / Listening Time sorting and a complete View All list.

**Reason:** Rankings must describe the exact listening sessions shown by the existing dashboard, not track counters that can be stale or a second history system. Keeping the aggregation read-only preserves the 75% qualification rule, playback engine, IndexedDB schema and local-only privacy boundary.

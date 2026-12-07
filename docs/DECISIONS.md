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


## D-019 — One central playback engine
**Decision:** The app uses one app-scoped playback service instance and one browser audio element. Feature components subscribe to its state and invoke service methods.  
**Reason:** Playback must survive route changes and must not create competing audio instances. A platform-independent contract allows a native adapter later.

## D-020 — Resolve existing local sources on demand
**Decision:** Playback resolves the existing IndexedDB source record by track ID. Handle-backed sources are read from their original file handle after permission validation; fallback imports reuse the Blob already stored by Phase 2. Temporary object URLs are unloaded and revoked when no longer needed.  
**Reason:** Do not copy handle-backed audio or create redundant persistent audio files. Make browser file-access limitations explicit.

## D-021 — Listening history stays local and event-driven
**Decision:** Create history only after the browser's real playing event. Update play counts only after a completed track or a meaningful measured listening duration. Store queue/settings/resume positions and history in IndexedDB.  
**Reason:** Home and Smart Shuffle must use actual local listening data without remote analytics or fabricated history.

## D-022 — Browser media capabilities are not native guarantees
**Decision:** Use Media Session where supported, but do not claim Android lock-screen, notification, Bluetooth/headset, audio-focus, interruption, guaranteed crossfade or gapless behaviour from browser APIs.  
**Reason:** Those capabilities need real-device validation and a native Android playback adapter.

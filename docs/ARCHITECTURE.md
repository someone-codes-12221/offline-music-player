# Architecture

## Technology choices

- **React + TypeScript:** typed, component-based UI with strict compiler checks.
- **Vite:** frontend build and development tooling.
- **React Router HashRouter:** route state lives after the URL hash, so GitHub Pages does not need server-side route rewrites.
- **Custom CSS:** central tokens and feature-level styles keep the visual system flexible without a component framework.
- **Lucide React:** consistent vector icons.
- **Vitest + React Testing Library:** component and interaction tests.
- **vite-plugin-pwa / Workbox:** application-shell precaching only.
- **music-metadata:** browser-bundled metadata parser for audio Blobs, tags, technical properties and embedded pictures.
- **idb:** small typed wrapper around IndexedDB.

## Repository layout

~~~text
.
├── .github/workflows/
├── docs/
├── src/
│   ├── app/                 # Router and application-level configuration
│   ├── components/
│   │   ├── common/          # Shared artwork and empty-state presentation
│   │   ├── layout/          # Shared app frame and global search
│   │   └── navigation/
│   ├── features/
│   │   ├── home/            # Dashboard backed by local library snapshots
│   │   ├── library/         # Setup, sources, scan state, category views
│   │   ├── playback/        # Mini-player, Now Playing and shared playback controls
│   │   └── experience/      # Visualizer Studio, lyrics experience and canvas renderers
│   ├── platform/            # Platform contracts; web/BrowserFileAccess isolates browser pickers and permissions
│   ├── services/
│   │   ├── library/         # IndexedDB, metadata, scan, search, file access
│   │   ├── playback/        # Shared browser audio engine, queue algorithms and playback state
│   │   ├── experience/      # Local visualizer settings, presets and track lyrics
│   │   └── playback-contract/ # Platform-independent playback contract
│   ├── styles/              # Tokens, global styles and motion primitives
│   ├── test/
│   ├── types/
│   └── utils/
└── package.json
~~~

## Application flow

main.tsx loads the CSS system, registers the generated service worker, and mounts React. App.tsx owns HashRouter and the route table. AppShell provides the shared frame, persistent navigation, a local-only search panel, the persistent mini-player and the Now Playing overlay. PlaybackProvider creates one shared WebPlaybackService instance for the app lifetime and exposes its state to presentation components. LibraryPage calls library services and starts playback with the current song, album or artist track-list context; it does not create audio elements. HomePage reads a local snapshot for actual counts and recently added tracks.

## Local library service

The local library is separated into four concerns:

- `audioFormats.ts` accepts only MP3, FLAC, WAV, M4A, AAC and OGG-family extensions.
- `metadata.ts` dynamically imports `music-metadata` and parses a browser File/Blob. It reads title, artist, album, album artist, track/disc numbers, genre, year, duration, bitrate, sample rate and the first front-cover picture where present. Missing tags fall back to filename, Unknown Artist and Unknown Album. A parser failure is isolated to the file being processed.
- `scanner.ts` discovers entries from a selected directory or a fallback file input, yields between file operations, reports per-file progress and continues after individual failures. It uses a sampled SHA-256 fingerprint (with a deterministic fallback) plus folder-relative source identity to avoid title-only deduplication and to notice changes at an existing source path.
- `database.ts` owns versioned IndexedDB records and relationships. `search.ts` performs case-insensitive local matching over songs, albums and artists.

### IndexedDB schema

Database: `local-audio-library`, schema version 4. The version-2 upgrade added the library indexes and base stores; later version-3 and version-4 upgrades add playback and experience stores without deleting existing library records.

| Store | Purpose |
| --- | --- |
| tracks | Normalised tags, technical fields, favourites, fingerprint and relationships |
| albums | Rebuilt album groups and artwork reference |
| artists | Rebuilt artist groups and relationships |
| folders | Folder display name, exclusion state, last scan and an optional directory handle |
| files | Blob copies for fallback imports or a file handle for direct folder/file access |
| artwork | Deduplicated local artwork Blobs |
| preferences | Excluded track/file keys, album/artist favourites and recent searches |
| playback | Current track, ordered queue, shuffle/repeat modes, volume and speed |
| history | Actual local playback-start events and measured listening duration |
| resume | Last saved playback position per track |
| playbackOptions | Resume-position preference and reserved transition options |
| experienceSettings | Visualizer and animated-lyrics preferences |
| experiencePresets | User-created visualizer and lyrics presets |
| lyrics | Per-track embedded, imported LRC or plain-text lyrics and source text |

The upgrade function only creates stores that are missing; it never deletes existing records. Later schema changes must increment the database version and add stores/indexes in the upgrade callback. Track IDs are stable within the selected source path across refreshes; content fingerprints are used for duplicate matching. A track is not identified by its title.

### Folder access and persistence

The preferred path feature-detects `showDirectoryPicker()` and `showOpenFilePicker()`. Directory and file handles are retained in IndexedDB when the browser supports structured-cloning them. Before a folder scan, the service queries permission and requests read permission again from the user's refresh action when needed. A denied/revoked permission is shown as a folder error; it is not treated as an empty directory.

Fallback directory selection uses `<input type="file" webkitdirectory>`. Since this only returns a snapshot of selected files, audio Blobs are stored locally in IndexedDB and the user must reselect that folder for a later refresh. The multiple-file input fallback also stores local Blobs. The browser's Storage API is asked for persistent storage and checked for available quota before Blob writes; a quota error is surfaced in the scan summary instead of silently dropping a file. Storage eviction remains under browser control.

Removing a configured source removes only its future scan entry. It does not remove original device files or imported tracks. Excluded folders/tracks are hidden from the normal views and can be restored. Manual refresh scans configured, non-excluded folder sources and retained individual file handles. Fallback file-input imports are local snapshots; import the file again to replace a snapshot. No automatic or background scanning occurs.


## Playback engine and local audio resolution

The WebPlaybackService owns a single HTMLAudioElement and the authoritative playback state. It is created lazily as a shared service, not inside a route or component. The PlaybackService contract remains the boundary for a future native adapter. React subscribes through PlaybackProvider; the mini-player, Now Playing screen and browser Media Session all call the same service.

Queue state is an ordered list of track IDs plus a current track ID. A song-list, album or artist launch supplies its own ordered track context. Adding to queue appends without replacing the active queue; Play next inserts immediately after the current item; the queue view can play, remove and reorder upcoming tracks. The current track remains at its saved index after reload, and the pre-shuffle source order is stored separately so disabling shuffle after a reload restores the intended order. Queue and mode state are restored from the playback IndexedDB store, but playback is restored paused and requires a user gesture to resume.

Shuffle modes are computed locally. Normal shuffle randomises upcoming IDs while keeping the current track fixed. Smart Shuffle applies a weighted random order based on stored play counts and last-played timestamps; tracks with lighter or older listening history receive higher weight. Repeat-one loops the current track, repeat-all wraps at the queue end, and repeat-off stops at the end.

When playback begins, the engine fetches only the StoredAudioSource record keyed by the selected track ID:

- Handle source: query read permission, request it again only from a user-initiated play action when the browser allows it, call getFile(), then create a temporary object URL.
- Blob source: play the Blob already stored by the Phase 2 fallback importer. Playback does not make another copy.
- Missing, revoked or unavailable sources become explicit playback errors. The engine does not silently rescan or re-import the library.

The temporary audio URL is revoked when a different track replaces it and when the service is disposed. There is no per-track audio element. The audio source is not uploaded or added to the service-worker cache. The engine saves position checkpoints to resume, starts local history only after the browser reports actual playback, and writes measured listening time to history. Listening duration is accumulated from real audio time updates and flushed on pause, track change, completion and service disposal; resuming a paused track does not create a second play event.

Track changes use a monotonically increasing load generation and the active object URL as the media identity. Selecting a new track immediately publishes its ID and clears position/duration before any asynchronous source lookup. Outgoing resume/history writes do not block the incoming source. Resume positions are read into an in-memory cache during service initialization, so a track switch can restore its position without waiting on IndexedDB after assigning the source. The single audio element receives a play() request immediately after the new source is assigned; its promise is observed and either confirms playback or exposes a clear retryable error, including browser autoplay blocking. Timeline and transport events are accepted only for the current source after it reaches HAVE_METADATA; cached tag duration is not used as the active playback duration. This prevents late metadata/time/error/ended events from a previous source from overwriting the new track's display. Buffering ends on the active source's canplay event, and seeking is disabled until the active source's metadata is ready.

The Now Playing screen reads embedded artwork from the existing artwork store. A small local canvas sample derives its ambient colour; no artwork is sent to a remote service. Motion uses existing CSS tokens and reduced-motion preferences. Sleep countdowns and track-end timers are in-memory timers and are cancelled when the app service is disposed; they are not guaranteed to survive a browser process kill.

## Visualizer and animated lyrics architecture

The visualizer and lyrics routes are presentation layers over the existing playback service. They never create an audio element. The browser visualizer lazily asks the service for an analyser after an explicit user interaction. The service creates one `MediaElementAudioSourceNode` for its existing player element and connects a single output path: `source → AnalyserNode → AudioContext.destination`. It reuses that graph for subsequent visualizer sessions. If analysis setup fails after the source node exists, the service attempts a direct destination connection so analysis failure does not intentionally leave the player silent. An unsupported or blocked context is reported as unavailable; the UI does not manufacture audio data.

The canvas renderer reads real frequency and time-domain buffers from the analyser. Spectrum bars, waveform, oscilloscope, radial, particle, fluid and album-art-reactive modes have separate draw paths. Rendering is isolated from React state updates, runs only when the canvas is visible and the track is playing, and stops on hidden documents or unmount. Frame rates and canvas pixel ratios are capped; particle counts are bounded. The global visual-effects switch and per-visualizer controls can disable rendering without changing the audio route. Reduced-motion preference suppresses continuous animation.

Lyrics are local records keyed by track ID. During the existing local metadata scan, embedded lyrics are captured only when the metadata parser exposes them as text; they are stored only when there is no existing user lyric association. A user can import LRC or plain text, edit the original text, save it to the selected track, or remove the association. No lyrics website or remote lyrics API is used. LRC timestamps are sorted and expanded for repeated timestamps; the active line is derived from the shared playback state's current position, so seeking and track changes use the same clock as Now Playing. Plain text is presented as untimed text and is not described as synchronised. Word-level timestamp synchronisation is not implemented.

Visualizer preferences, lyrics preferences, custom presets and per-track lyrics use three dedicated IndexedDB stores added in schema version 4. Existing stores are retained. Artwork backgrounds and artwork colour sampling use the artwork Blobs already stored in the local library.

## Browser playback compatibility

- Native HTML audio handles decoding supported by the browser/device. Accepted library extensions do not guarantee that every codec profile can be decoded by every browser.
- File System Access handles and permission prompts depend on browser support. A fallback Blob is usable only while its locally stored IndexedDB record remains available.
- Playback speed, seeking, volume and basic queue control are exposed through HTML audio.
- Web Audio analysis depends on browser Web Audio support and the ability to create an audio source node for the existing media element. Context resume can be blocked or remain suspended; the experience reports this rather than inventing reactivity.
- Canvas visual effects are presentation-only. Browser throttling, battery saver, reduced-motion settings, background-tab suspension and device pixel ratio affect animation smoothness. Native Android performance and background behaviour remain unverified.
- Media Session metadata/actions are progressive enhancements. The presence of the API does not guarantee Android notification controls, lock-screen behaviour, headset/Bluetooth events or background continuity.
- Crossfade is deliberately unavailable in this web engine. Browser scheduling, autoplay policy, audio output routes and the current single-element implementation do not offer reliable cross-device guarantees.
- Gapless playback is not guaranteed. The browser may introduce a pause while decoding or opening the next file, especially across formats.
- Native Android should implement the same service contract using a foreground media session/service, audio focus, lifecycle callbacks and SAF/MediaStore sources. The web implementation makes no claim that these native behaviours are complete.

## Privacy and offline boundary

No audio, metadata, artwork or search data is sent to a remote service. The app does not use music APIs or remote artwork. IndexedDB remains origin-scoped to the current browser/device. The PWA service worker precaches static app assets only; audio formats are deliberately excluded from the cache. Local playback reads an existing IndexedDB Blob or selected file handle at runtime and does not place user audio in the service-worker cache.

The local web library can persist selected file handles in supporting browsers or local Blob copies when the fallback picker is used. Browser storage can be cleared or evicted, and file-handle permission can be revoked. This is not equivalent to Android MediaStore/SAF access. A Capacitor/native adapter will be needed for broad, durable Android storage access and future playback.

## Future Android integration

Capacitor remains uninstalled. Keep scanning, persistence, and metadata access behind service boundaries so an Android implementation can replace the browser source adapter. Native work can later provide scoped storage/SAF access, background playback, media sessions, audio focus, notifications and lifecycle handling. Do not import Android APIs into feature components.

## Styling system

styles/tokens.css defines semantic colour, typography, spacing, shape, depth and motion tokens. styles/motion.css provides shared transitions and reduced-motion overrides. Feature CSS contains layout-specific rules only.

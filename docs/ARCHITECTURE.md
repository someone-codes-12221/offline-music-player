# Architecture

## Technology choices

- React + TypeScript: typed, component-based UI with strict compiler checks.
- Vite: frontend build and development tooling.
- React Router HashRouter: route state lives after the URL hash, so GitHub Pages does not need server-side route rewrites.
- Custom CSS: central tokens and feature-level styles keep the visual system flexible without a component framework.
- Lucide React: consistent vector icons.
- Vitest + React Testing Library: component and interaction tests.
- vite-plugin-pwa / Workbox: application-shell precaching only.
- music-metadata: browser-bundled metadata parser for audio Blobs, tags, technical properties and embedded pictures.
- idb: small typed wrapper around IndexedDB.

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
│   │   └── playback/        # Shared context, persistent mini-player and Now Playing
│   ├── platform/            # Platform contracts; web/BrowserFileAccess isolates browser pickers and permissions
│   ├── services/
│   │   ├── library/         # IndexedDB, metadata, scan, search, file access
│   │   └── playback/        # Playback contract, local source resolver and Web audio engine
│   ├── styles/              # Tokens, global styles and motion primitives
│   ├── test/
│   ├── types/
│   └── utils/
└── package.json
~~~

Feature UI and styles live together. The app router composes feature pages and the shared shell; UI components do not own file scanning, IndexedDB operations or audio-engine state.

## Application flow

main.tsx loads the CSS system, registers the generated service worker and mounts React. App.tsx owns HashRouter and wraps the route tree in PlaybackProvider. AppShell provides the shared frame, global local-library search, mini-player slot and bottom navigation.

PlaybackProvider obtains one application-scoped WebPlaybackService instance and subscribes to its snapshot with useSyncExternalStore. Navigating between routes does not recreate the service. The mini-player and NowPlayingPage consume the same snapshot and invoke the same service methods. AppShell hides the mini-player on the full Now Playing route; it does not mount another audio element there.

LibraryPage calls the existing library services and the playback service; it does not parse files or own an audio element. Song playback uses the visible Songs/Favourites context; album and artist playback uses the IDs and order from those collections.

## Local library service

The local library is separated into four concerns:

- audioFormats.ts accepts only MP3, FLAC, WAV, M4A, AAC and OGG-family extensions.
- metadata.ts dynamically imports music-metadata and parses a browser File/Blob. It reads title, artist, album, album artist, track/disc numbers, genre, year, duration, bitrate, sample rate and the first front-cover picture where present. Missing tags fall back to filename, Unknown Artist and Unknown Album. A parser failure is isolated to the file being processed.
- scanner.ts discovers entries from a selected directory or a fallback file input, yields between file operations, reports per-file progress and continues after individual failures. It uses sampled SHA-256 fingerprints plus folder-relative source identity to avoid title-only deduplication and to notice changes at an existing source path.
- database.ts owns versioned IndexedDB records and relationships. search.ts performs case-insensitive local matching over songs, albums and artists.

### IndexedDB schema

Database: local-audio-library, schema version 3. Phase 2 introduced the library stores. Phase 3 adds playback-session and playback-history stores without deleting existing Phase 2 track, source, artwork or preference records.

| Store | Purpose |
| --- | --- |
| tracks | Normalised tags, technical fields, play counts, last-played timestamps, favourites, fingerprint and relationships |
| albums | Rebuilt album groups and artwork reference |
| artists | Rebuilt artist groups and relationships |
| folders | Folder display name, exclusion state, last scan and an optional directory handle |
| files | Blob copies for fallback imports or a file handle for direct folder/file access |
| artwork | Deduplicated local artwork Blobs |
| preferences | Excluded track/file keys, album/artist favourites and recent searches |
| playback | Current queue order, canonical pre-shuffle order, current track, per-track resume positions, volume, mute, playback speed, shuffle/repeat modes and resume preference |
| history | Local playback sessions with start/end timestamps, measured listening duration and completion state; indexed by track and start time |

Track IDs are stable within the selected source path across refreshes; content fingerprints are used for duplicate matching. A track is not identified by its title.

### Folder access and persistence

The preferred path feature-detects showDirectoryPicker() and showOpenFilePicker(). Directory and file handles are retained in IndexedDB when the browser supports structured-cloning them. Before a folder scan or playback, the service queries permission and requests read permission again when initiated by the user. A denied/revoked permission is shown as an access error; it is not treated as an empty directory.

Fallback directory selection uses an input type=file directory snapshot. Since this only returns a snapshot of selected files, audio Blobs are stored locally in IndexedDB and the user must reselect that folder for a later refresh. The multiple-file input fallback also stores local Blobs. The browser Storage API is asked for persistent storage and checked for available quota before Blob writes; a quota error is surfaced instead of silently dropping a file. Storage eviction remains under browser control.

Removing a configured source removes only its future scan entry. It does not remove original device files or imported tracks. Excluded folders/tracks are hidden from normal views and can be restored. No automatic or background scanning occurs.

## Playback engine and queue

services/playback/PlaybackService.ts is the platform-independent playback contract. WebPlaybackService implements that contract for the browser with one central HTMLAudioElement. The service owns current track, queue, queue index, status, current and buffered position, duration, volume/mute, speed, shuffle/repeat, errors, sleep timer and local history session. React views call the service; they never create separate audio elements.

The app-scoped singleton survives route navigation. Queue and playback preferences are persisted in the IndexedDB playback store. The current queue order and canonical pre-shuffle order are stored separately so toggling shuffle off restores only the remaining tracks in their canonical order. Manual queue additions do not replace the current queue. The current player context is created from the Songs list, album tracklist or artist tracklist.

Normal Shuffle randomises upcoming tracks and keeps the current track fixed. Smart Shuffle performs weighted selection using actual local playCount and lastPlayedAt values, favouring tracks with fewer plays and a longer time since last play. Unknown history is treated as unknown/unplayed, not fabricated history. Repeat off/all/one is handled by the same engine.

Queue viewing, play-next/add-to-end, play an upcoming track, removal of upcoming tracks, reordering, and clear-upcoming are provided through the Now Playing queue panel. Reordering uses drag/drop where available plus explicit arrow controls for touch/accessibility. The Phase 2 playlist interface does not yet support playlist creation/editing, so saving a queue as a playlist is deferred.

## Local audio source handling and resource lifecycle

services/playback/localAudioSource.ts resolves the existing StoredAudioSource record by track ID. For kind=handle, it checks read permission and requests it again when the user initiates playback. For kind=blob, it uses the Blob already stored by Phase 2's file-input fallback.

No remote audio source, server upload, cloud account or audio-library mirror is involved. The resolver creates one temporary object URL for the active source. It is unloaded and revoked when playback changes tracks, stops, or fails; stale asynchronous source resolutions are released instead of replacing a newer playback request. Handle-backed audio is not copied into IndexedDB. The fallback Blob is the one Phase 2 already saved.

If a source record or permission is missing, playback reports the issue. Now Playing offers a single-file reselection flow for recoverable source problems; the selected file must match the original file name and size before that one track's local source entry is stored as a Blob. This is an explicit recovery action, not a background re-import. File handles and permission persistence remain browser-dependent.

## History, resume and browser media integration

A playback history session starts from the browser's actual playing event, not from a component render or metadata lookup. The session is updated from media-time and pause events, then finalized on track change or completion. A play count is incremented only after a completed track or a meaningful measured listening duration. Recent-played timestamps and play counts update the existing local track records. History entries, queue state, settings and per-track resume positions remain in IndexedDB.

The user can disable per-track resume remembering. A refreshed app restores the queue and playback settings in a paused state, requiring a new user gesture before audio resumes.

The browser Media Session API receives track title, artist, album and locally stored artwork, plus play/pause/next/previous/seek actions where supported. Browser support varies. The presence of Media Session does not guarantee Android lock-screen notifications, reliable playback after the browser is backgrounded or closed, audio focus, headset/Bluetooth controls, phone-call interruption handling or native media buttons.

## Browser playback limitations

Crossfade is not offered by the current single-deck engine. A reliable transition would need overlapping playback decks, volume-ramp scheduling and browser/device compatibility testing. Gapless playback is best-effort only; decoders, container formats, source loading and device scheduling can introduce gaps. The app does not claim either behaviour is guaranteed.

Sleep timer presets, custom countdown, stop-after-current-track and optional 10-second fade-out operate while the app is running. Active sleep timers are in-memory and are not restored after a reload. Browser timers may be throttled while the page is backgrounded or suspended.

Audio decode support varies by browser and platform. A file may be accepted by the library scanner but not decodable by a given browser. Automated tests use a mocked audio element and verify service logic; they do not prove real codec decoding or physical-device output.

## Privacy and offline boundary

No audio, metadata, artwork, search data or listening history is sent to a remote service. The service worker precaches static app assets only; audio formats and library content are deliberately excluded from the cache. IndexedDB remains origin-scoped to the current browser/device. Clearing site data, storage eviction or revoked file permission can make the local library unavailable. This is not equivalent to Android MediaStore/SAF access.

## Future Android integration

Capacitor remains uninstalled. Implement a native playback adapter behind the same playback contract when Android packaging begins. Native work is required for broad and durable storage access, background playback, audio focus, media notifications/session integration, headset/Bluetooth controls, interruption handling and stronger crossfade/gapless options. Do not import Android APIs into feature components.

## Styling system

styles/tokens.css defines semantic colour, typography, spacing, shape, depth and motion tokens. styles/motion.css provides shared transitions and reduced-motion overrides. Feature CSS contains layout-specific rules only.

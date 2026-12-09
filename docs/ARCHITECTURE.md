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
│   │   ├── insights/        # Read-only listening-history aggregation and dashboard
│   │   └── playback/        # Mini-player, Now Playing and shared playback controls
│   ├── platform/            # Platform contracts; web/BrowserFileAccess isolates browser pickers and permissions
│   ├── services/
│   │   ├── library/         # IndexedDB, metadata, scan, search, file access
│   │   └── playback/        # Shared browser audio engine, queue, playback state and service contract
│   ├── styles/              # Tokens, global styles and motion primitives
│   ├── test/
│   ├── types/
│   └── utils/
└── package.json
~~~

## Application flow

main.tsx loads the CSS system, registers the generated service worker, and mounts React. App.tsx owns HashRouter and the route table. AppShell provides the shared frame, persistent bottom navigation, the hamburger navigation panel, a local-only search panel, the persistent mini-player and the Now Playing overlay. Listening Insights is registered as its own `/insights` route and is linked from the hamburger panel only; it is not a bottom-navigation destination. PlaybackProvider creates one shared WebPlaybackService instance for the app lifetime and exposes its state to presentation components. LibraryPage calls library services and starts playback with the current song, album or artist track-list context; it does not create audio elements. HomePage reads a local snapshot for actual counts and recently added tracks.

## Local library service

The local library is separated into four concerns:

- `audioFormats.ts` accepts only MP3, FLAC, WAV, M4A, AAC and OGG-family extensions.
- `metadata.ts` dynamically imports `music-metadata` and parses a browser File/Blob. It reads title, artist, album, album artist, track/disc numbers, genre, year, duration, bitrate, sample rate and the first front-cover picture where present. Missing tags fall back to filename, Unknown Artist and Unknown Album. A parser failure is isolated to the file being processed.
- `scanner.ts` discovers entries from a selected directory or a fallback file input, yields between file operations, reports per-file progress and continues after individual failures. It uses a sampled SHA-256 fingerprint (with a deterministic fallback) plus folder-relative source identity to avoid title-only deduplication and to notice changes at an existing source path.
- `database.ts` owns versioned IndexedDB records and relationships. `search.ts` performs case-insensitive local matching over songs, albums and artists.

### IndexedDB schema

Database: `local-audio-library`, schema version 4. Version 2 established the library stores and indexes; version 3 added playback, history, resume and playback-options stores. Version 4 is retained for compatibility with installations that opened the reverted Phase 4 build.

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
| history | Threshold-qualified listening sessions with metadata snapshots and measured listened duration; legacy start rows are retained but excluded from counts |
| resume | Last saved playback position per track |
| playbackOptions | Resume-position preference and reserved transition options |

Some installations may also contain legacy `experienceSettings`, `experiencePresets` and `lyrics` stores created by the reverted Phase 4 build. The active application does not read or write these stores. They are intentionally left untouched: this rollback neither clears their contents nor deletes the stores. Keeping the database at version 4 also prevents an invalid version downgrade on those installations. The upgrade function only creates missing active library/playback stores; it never deletes existing records. Later schema changes must increment the database version and add stores/indexes in the upgrade callback. Track IDs are stable within the selected source path across refreshes; content fingerprints are used for duplicate matching. A track is not identified by its title.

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

The temporary audio URL is revoked when a different track replaces it and when the service is disposed. There is no per-track audio element. The audio source is not uploaded or added to the service-worker cache. The engine saves position checkpoints to resume and measures continuous media-time progress only after the browser reports actual playback. It writes a history row only when measured listening reaches 75% of the active resource's verified duration. Seeking, paused time and buffering gaps are excluded; pause/resume remains one session, while a replay starts a new session. Progress is flushed on threshold, pause, track change, completion and service disposal.

Track changes use a monotonically increasing load generation and the active object URL as the media identity. Selecting a new track immediately publishes its ID and clears position/duration before any asynchronous source lookup. Outgoing resume/history writes do not block the incoming source. Resume positions are read into an in-memory cache during service initialization, so a track switch can restore its position without waiting on IndexedDB after assigning the source. The single audio element receives a play() request immediately after the new source is assigned; its promise is observed and either confirms playback or exposes a clear retryable error, including browser autoplay blocking. Timeline and transport events are accepted only for the current source after it reaches HAVE_METADATA; cached tag duration is not used as the active playback duration. This prevents late metadata/time/error/ended events from a previous source from overwriting the new track's display. Buffering ends on the active source's canplay event, and seeking is disabled until the active source's metadata is ready.

The Now Playing screen reads embedded artwork from the existing artwork store. A small local canvas sample derives its ambient colour; no artwork is sent to a remote service. Motion uses existing CSS tokens and reduced-motion preferences. Sleep countdowns and track-end timers are in-memory timers and are cancelled when the app service is disposed; they are not guaranteed to survive a browser process kill.

## Browser playback compatibility

- Native HTML audio handles decoding supported by the browser/device. Accepted library extensions do not guarantee that every codec profile can be decoded by every browser.
- File System Access handles and permission prompts depend on browser support. A fallback Blob is usable only while its locally stored IndexedDB record remains available.
- Playback speed, seeking, volume and basic queue control are exposed through HTML audio.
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


## Qualifying listening history

The listening-history measurement helper is used by the existing `WebPlaybackService`; it is not another playback engine or audio element. A session begins on the active resource's `playing` event only when the browser reports a finite, positive media duration. Progress is credited from continuous media-time movement bounded by elapsed monotonic time and the current playback rate. The service resets its measurement baseline on pause, buffering and seeking boundaries, so a position jump cannot be mistaken for listened time.

At 75% of the captured duration, the service writes one event to the existing `history` store using a session-unique ID. The write and the track's qualifying play-count update share one IndexedDB transaction. Further progress and natural completion update that event; a replay gets a new ID and must qualify again. A missing or unreliable duration never produces a counted play.

No IndexedDB schema bump is needed: the version-4 `history` store already has the required key and track/time indexes, and the additional duration, qualification timestamp and metadata snapshot are additive fields on its records. Existing pre-threshold history rows are kept and are excluded from qualifying-history queries and play-count statistics. On the first library snapshot after this change, a one-time IndexedDB transaction rebuilds the existing track play-count and last-played fields from qualifying records, then records a migration marker in local preferences; this keeps existing Home data and Smart Shuffle consistent without repeating an all-history scan on later loads. No history rows are automatically deleted.


## Listening Insights dashboard

The Insights page is a read-only consumer of Phase 5.1 history. `getAllQualifyingListeningHistory()` reads all qualifying records from the existing IndexedDB `history` store without the 100-row limit used by the compact history-list helper. It does not create a new tracking pipeline, event store, index, dependency or schema version.

A pure aggregation module calculates the four overview values and activity buckets from the same filtered records: total measured listened duration, qualifying sessions, unique artist IDs (falling back to known artist names), and unique album/artist pairs. The chart buckets preserve both listening milliseconds and qualifying-session counts; changing the visible metric does not recompute or reset the selected date range.

Date filters use local calendar boundaries: Today is local midnight to the next local midnight, This Week begins on Monday, This Month and This Year begin on their calendar periods, and Custom Range includes the whole selected end date. The page validates reversed or incomplete custom ranges. Chart resolution adapts to the chosen period (hours for Today, days for week/month, months for year, and broader buckets for long custom/all-time histories) to keep the mobile chart readable. Empty periods are represented without fabricated data.

The dashboard has no playback-service imports and does not change qualification logic. It includes no rankings, Top Artists/Tracks/Albums, Recently Played list, listening streaks or shareable recap.


## Music rankings

The three rankings are a read-only extension of Listening Insights. The page loads all qualifying Phase 5.1 history records and current track metadata through the existing library query. The insights calculation returns the filtered history records alongside the overview and chart values; the ranking aggregation consumes that exact filtered set, so Top Artists, Top Tracks and Top Albums always follow the selected dashboard date range.

Each qualifying event increments its track once and contributes to its associated artist and album groups. Artist IDs and current track records are used where available. Album IDs from current library records keep tracks from the same album together; metadata-based matching and the event snapshot provide a fallback when a track or album record has been removed. The history snapshot remains sufficient to show a deleted track, and artwork IDs are resolved through the existing Artwork component and IndexedDB artwork store. Missing metadata is represented with a restrained fallback instead of blocking the dashboard.

Ranking rows expose qualifying play count and summed measured listening milliseconds. Stable Play Count and Listening Time sorting uses the alternate statistic and then title/key as tie-breakers. Each ranking owns its sort state. View All switches the selected ranking section to its full sorted list without resetting its sort or the shared date filter.

This feature adds no IndexedDB stores, indexes, schema version, tracking code, playback-service dependency, third-party dependency, navigation item or route. It does not change the Phase 5.1 qualification engine or the Phase 5.2 overview/chart components.

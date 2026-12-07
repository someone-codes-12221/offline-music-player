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
│   │   └── playback/        # Mini-player shell only; no audio engine
│   ├── platform/            # Platform contracts; web/BrowserFileAccess isolates browser pickers and permissions
│   ├── services/
│   │   ├── library/         # IndexedDB, metadata, scan, search, file access
│   │   └── playback/        # Platform-independent playback contract
│   ├── styles/              # Tokens, global styles and motion primitives
│   ├── test/
│   ├── types/
│   └── utils/
└── package.json
~~~

## Application flow

main.tsx loads the CSS system, registers the generated service worker, and mounts React. App.tsx owns HashRouter and the route table. AppShell provides the shared frame, persistent navigation, a local-only search panel and the mini-player slot. LibraryPage calls library services and renders their state; it does not parse file formats or implement database logic directly. HomePage reads a local snapshot for actual counts and recently added tracks. Playback remains intentionally inactive until a later phase.

## Local library service

The local library is separated into four concerns:

- `audioFormats.ts` accepts only MP3, FLAC, WAV, M4A, AAC and OGG-family extensions.
- `metadata.ts` dynamically imports `music-metadata` and parses a browser File/Blob. It reads title, artist, album, album artist, track/disc numbers, genre, year, duration, bitrate, sample rate and the first front-cover picture where present. Missing tags fall back to filename, Unknown Artist and Unknown Album. A parser failure is isolated to the file being processed.
- `scanner.ts` discovers entries from a selected directory or a fallback file input, yields between file operations, reports per-file progress and continues after individual failures. It uses a sampled SHA-256 fingerprint (with a deterministic fallback) plus folder-relative source identity to avoid title-only deduplication and to notice changes at an existing source path.
- `database.ts` owns versioned IndexedDB records and relationships. `search.ts` performs case-insensitive local matching over songs, albums and artists.

### IndexedDB schema

Database: `local-audio-library`, schema version 2. The version-2 upgrade adds missing stores and track indexes without deleting existing version-1 track records.

| Store | Purpose |
| --- | --- |
| tracks | Normalised tags, technical fields, favourites, fingerprint and relationships |
| albums | Rebuilt album groups and artwork reference |
| artists | Rebuilt artist groups and relationships |
| folders | Folder display name, exclusion state, last scan and an optional directory handle |
| files | Blob copies for fallback imports or a file handle for direct folder/file access |
| artwork | Deduplicated local artwork Blobs |
| preferences | Excluded track/file keys, album/artist favourites and recent searches |

The upgrade function only creates stores that are missing; it never deletes existing records. Later schema changes must increment the database version and add stores/indexes in the upgrade callback. Track IDs are stable within the selected source path across refreshes; content fingerprints are used for duplicate matching. A track is not identified by its title.

### Folder access and persistence

The preferred path feature-detects `showDirectoryPicker()` and `showOpenFilePicker()`. Directory and file handles are retained in IndexedDB when the browser supports structured-cloning them. Before a folder scan, the service queries permission and requests read permission again from the user's refresh action when needed. A denied/revoked permission is shown as a folder error; it is not treated as an empty directory.

Fallback directory selection uses `<input type="file" webkitdirectory>`. Since this only returns a snapshot of selected files, audio Blobs are stored locally in IndexedDB and the user must reselect that folder for a later refresh. The multiple-file input fallback also stores local Blobs. The browser's Storage API is asked for persistent storage and checked for available quota before Blob writes; a quota error is surfaced in the scan summary instead of silently dropping a file. Storage eviction remains under browser control.

Removing a configured source removes only its future scan entry. It does not remove original device files or imported tracks. Excluded folders/tracks are hidden from the normal views and can be restored. Manual refresh scans configured, non-excluded folder sources and retained individual file handles. Fallback file-input imports are local snapshots; import the file again to replace a snapshot. No automatic or background scanning occurs.

## Privacy and offline boundary

No audio, metadata, artwork or search data is sent to a remote service. The app does not use music APIs or remote artwork. IndexedDB remains origin-scoped to the current browser/device. The PWA service worker precaches static app assets only; audio formats are deliberately excluded from the cache.

The local web library can persist selected file handles in supporting browsers or local Blob copies when the fallback picker is used. Browser storage can be cleared or evicted, and file-handle permission can be revoked. This is not equivalent to Android MediaStore/SAF access. A Capacitor/native adapter will be needed for broad, durable Android storage access and future playback.

## Future Android integration

Capacitor remains uninstalled. Keep scanning, persistence, and metadata access behind service boundaries so an Android implementation can replace the browser source adapter. Native work can later provide scoped storage/SAF access, background playback, media sessions, audio focus, notifications and lifecycle handling. Do not import Android APIs into feature components.

## Styling system

styles/tokens.css defines semantic colour, typography, spacing, shape, depth and motion tokens. styles/motion.css provides shared transitions and reduced-motion overrides. Feature CSS contains layout-specific rules only.

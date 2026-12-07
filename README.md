# Offline Music Player

A mobile-first, local-first music player web app for music stored on the user's own device. The product name and logo remain intentionally undecided.

## Current status

**Phase 3 adds browser-local playback to the Phase 2 music library.** One central playback service owns one browser audio element. Playback includes play/pause, next/previous, seeking and progress, volume/mute, playback speed, loading/buffering/error states, queue management, shuffle/repeat, local history and resume positions. The app also has a persistent mini-player, an immersive Now Playing screen, sleep timer controls and browser Media Session actions where supported.

The engine reads the original file handle or existing local Blob snapshot stored by Phase 2. It does not upload audio or make another persistent audio copy for handle-backed tracks. A single track's local source can be rebuilt from an explicitly reselected file if its original source record is missing.

## Technology

- React 19, TypeScript and Vite 8
- React Router HashRouter for GitHub Pages-compatible routes
- Custom CSS with central design tokens
- Lucide React icons
- music-metadata for browser-side tags, audio properties and embedded artwork
- idb for IndexedDB persistence
- Vitest, React Testing Library and fake-indexeddb
- vite-plugin-pwa with Workbox application-shell precaching

## Supported audio formats

The library scanner accepts MP3, FLAC, WAV, M4A, AAC and OGG-family files (.ogg/.oga/.opus). Actual playback depends on the browser's decoder support for the specific file and codec. A file appearing in the library does not guarantee that every browser can decode it.

Where available, metadata includes title, artist, album, album artist, track/disc number, genre, year, duration, bitrate, sample rate and embedded front-cover artwork. Missing title/artist/album values fall back to the filename, Unknown Artist and Unknown Album. A corrupt or unreadable file is reported and does not stop the rest of a scan.

## Folder access and browser limitations

- Preferred: showDirectoryPicker() for folders and showOpenFilePicker() for individual files. Handles are stored in IndexedDB and permissions are checked before a refresh or playback.
- Fallback: file-input directory snapshots or multiple-file imports.
- A fallback directory input does not grant a persistent live folder handle. The selected files are stored as local Blob copies and the user must reselect the folder to scan it again. Individual files chosen with the fallback input are local snapshots; import them again to pick up later changes.
- File System Access picker support is browser-dependent. Folder selection on mobile also depends on the browser and operating-system picker.
- File handles and IndexedDB records are origin-specific. Clearing site data can remove the local library. Browser storage can still be evicted.
- HTTPS is required for the secure-context File System Access API. GitHub Pages is served over HTTPS.

## Playback and local storage

IndexedDB stores tracks, albums, artists, folder records, audio-source references, artwork Blobs, favourites and exclusions. Phase 3 adds a playback-session store for queue order, playback settings and per-track resume positions, plus a local playback-history store.

For handle-backed tracks, playback reopens the original file handle after checking read permission. For file-input fallback tracks, playback uses the Blob already stored in IndexedDB by Phase 2. It creates a temporary object URL for the active track and revokes it when the track changes or playback stops. Playback does not copy the handle-backed source into app storage, and no audio, metadata, artwork, history or search data is uploaded. If a handle expires or a source record is lost, the user receives a recovery message and can explicitly reselect the matching file for that one track.

Removing a configured folder removes its scan source, not original files or previously imported tracks. Excluding a track or folder hides it from normal views and can be reversed.

## Browser playback limitations

- Crossfade is not implemented by the single-deck browser engine. A reliable crossfade needs overlapping playback decks and platform-specific testing.
- Gapless playback cannot be guaranteed across browser decoders, formats and devices.
- Media Session actions are registered where supported, but they do not guarantee Android lock-screen notifications, reliable playback after the browser is closed/backgrounded, audio focus, headset/Bluetooth controls or native interruption handling.
- Sleep timers and optional fade-out run while the app is active. Active timers are not restored after a page reload.
- File System Access handles and permission grants are browser-dependent. Fallback snapshot imports use local Blob storage, which counts against the browser origin's quota.
- Automated audio tests use a mocked audio element; they do not prove real codec decoding or physical-device playback.

Native Android MediaStore/SAF access, background playback, media notifications/session integration, audio focus, Bluetooth/headset controls and lifecycle handling remain future native integration work. Playlist creation/editing is also not implemented yet.

## Requirements

- Node.js 22.14 or newer
- npm 11.6 or newer (npm 11.21.3 is used in CI)

Upgrade npm when needed:

~~~bash
npm install --global npm@11.21.3
~~~

## Install and run

~~~bash
npm install
npm run dev
~~~

## Development commands

| Command | Purpose |
| --- | --- |
| npm run dev | Start the Vite development server |
| npm run typecheck | Run TypeScript project checks |
| npm run lint | Run ESLint |
| npm test | Run the automated test suite once |
| npm run test:watch | Run tests in watch mode |
| npm run build | Create the production build in dist/ |
| npm run check | Run type checks, lint, tests and build |

## GitHub Pages deployment

Vite builds under /offline-music-player/ and HashRouter keeps routes inside the URL hash. The deployment workflow publishes dist/ after changes reach main.

Repository setting required: open Settings → Pages → Build and deployment → Source and select GitHub Actions if it is not already enabled.

See docs/ARCHITECTURE.md, docs/DECISIONS.md and docs/DEVELOPMENT_ROADMAP.md for implementation boundaries and planned work.

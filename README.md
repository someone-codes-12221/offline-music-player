# Offline Music Player

A mobile-first, local-first music player web app for music stored on the user's own device. The product name and logo remain intentionally undecided.

## Current status

**Phase 4 adds Visualizer Studio and Animated Lyrics on top of the Phase 3 player.** The app keeps one shared browser audio engine and one audio element. The optional Web Audio analyser reads that element's real frequency and waveform data; the analyser's output remains connected to the normal audio destination. Seven distinct visualizer modes, local presets, a compact Now Playing visualizer and immersive presentation are included. Lyrics can come from embedded text exposed by the local parser, imported LRC files or user-provided plain text; timestamped lines follow the shared playback clock.

The app plays local tracks only. It does not use streaming services, remote music APIs, lyric scraping, accounts or cloud storage. Playlist creation and album/artist detail screens remain planned. Native Android background playback and device integration remain future work.

## Technology

- React 19, TypeScript and Vite 8
- React Router HashRouter for GitHub Pages-compatible routes
- Custom CSS with central design tokens
- Lucide React icons
- `music-metadata` for browser-side tags, audio properties and embedded artwork
- `idb` for IndexedDB persistence
- Vitest, React Testing Library and fake-indexeddb
- vite-plugin-pwa with Workbox application-shell precaching

## Supported audio formats

MP3, FLAC, WAV, M4A, AAC and OGG-family files (.ogg/.oga/.opus).

Where available, metadata includes title, artist, album, album artist, track/disc number, genre, year, duration, bitrate, sample rate and embedded front-cover artwork. Missing title/artist/album values fall back to the filename, Unknown Artist and Unknown Album. A corrupt or unreadable file is reported and does not stop the rest of a scan.

## Folder access and browser limitations

- Preferred: `showDirectoryPicker()` for folders and `showOpenFilePicker()` for individual files. Handles are stored in IndexedDB and permissions are checked before a refresh.
- Fallback: `<input type="file" webkitdirectory>` for directory snapshots, or a multiple-file input for separate files.
- A fallback directory input does not grant a persistent live folder handle. The selected files are stored as local Blob copies and the user must reselect the folder to scan it again. Individual files chosen with the fallback input are local snapshots; import them again to pick up later changes.
- The File System Access picker methods are currently Chromium-oriented. Firefox and Safari do not expose these picker methods; they use the file-input fallback when their browser/device picker supports it. Folder selection on mobile depends on the browser and operating-system picker.
- File handles and IndexedDB records are origin-specific. Clearing site data can remove the local library. The app requests persistent storage where supported and warns when the browser does not grant it. Storage can still be evicted under browser policy. Blob quota is checked before writes; quota errors appear in the scan summary rather than silently dropping a file.
- HTTPS is required for the secure-context File System Access API. GitHub Pages is served over HTTPS.

## Local storage and privacy

IndexedDB stores tracks, albums, artists, folder records, audio-source references, artwork Blobs, favourites and exclusions. In browsers with folder/file handle support, the app stores handles rather than copying those audio files. In fallback imports, it stores audio Blobs locally because the picker only returns a snapshot. No audio, metadata, artwork or search data is uploaded. The service worker precaches app assets only and does not cache audio.

Removing a configured folder removes its scan source, not original files or previously imported tracks. Excluding a track or folder hides it from normal views and can be reversed.

## Manual scanning

Scanning starts only after folder/file selection or a manual Refresh action. The app does not scan the device or run continuous background scans. Folder and individual file handles are rechecked before refresh; revoked permission is reported and must be granted again. Fallback folders require reselection to refresh. Fallback individual-file snapshots are not re-scanned from their original device location; import the files again to update them.

## Browser playback and source handling

One app-scoped playback service owns one HTML audio element. The mini-player, Now Playing screen and queue use the same service, so changing pages does not create a second player or reset playback.

When a track starts, the player resolves only that track's existing Phase 2 source record:

- File-handle sources are checked for read permission, then read from the original file and exposed to the audio element through a temporary object URL.
- Phase 2 fallback imports reuse the Blob already stored locally in IndexedDB. Playback does not create another persistent audio copy.
- Temporary object URLs are revoked when tracks change or the service is disposed.
- Missing files and expired access produce an error instead of a fake playback state. The user may need to grant access again or reselect/re-import the affected file.

The queue, shuffle/repeat modes, playback preferences, listening history and per-track resume positions stay in local IndexedDB. Playback history begins only after a real browser playing event. No audio or listening data is uploaded.

Browser playback is not a native Android media service. Media Session metadata and transport actions are best-effort; they do not guarantee lock-screen or notification controls, background continuity, headset/Bluetooth integration or audio-focus handling. Crossfade is unavailable in the current web engine, and gapless playback cannot be guaranteed across browsers, codecs and devices.

## Visualizer Studio and animated lyrics

Visualizer Studio includes Spectrum Bars, Waveform, Oscilloscope, Radial, Particle, Fluid and Album Art Reactive modes. When the browser supports it and the user enables analysis, the single shared playback audio element feeds a Web Audio analyser and its output continues to the normal audio destination. The canvas uses real frequency and waveform data, not simulated samples. Presets and visualizer preferences are saved locally.

Animated Lyrics supports embedded lyric text when exposed by metadata parsing, imported LRC files and user-provided plain text. Lyrics are attached to a local track in IndexedDB. Timestamped lines follow the player position and seek changes; plain text is clearly marked untimed. No external lyrics service is used.

### Browser and device limitations

- Web Audio analysis may be unavailable or blocked by browser policy. In that case the music player continues and the UI reports that live analysis is unavailable.
- The browser can suspend Web Audio contexts and throttle canvas updates when backgrounded. Visual rendering pauses when the page is hidden and respects reduced-motion preferences.
- Lyrics availability depends on audio tags and the imported files. Not every audio container exposes embedded lyrics through the parser.
- Full-screen support, touch layout and rendering performance vary by browser/device. Physical Android testing is still outstanding; the automated tests do not verify actual handset performance or battery impact.
- Plain-text lyrics have no line timestamps. Word-by-word synchronisation and remote lyrics fetching are not implemented.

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

Vite builds under `/offline-music-player/` and HashRouter keeps routes inside the URL hash. The deployment workflow publishes `dist/` after changes reach `main`.

Repository setting required: open **Settings → Pages → Build and deployment → Source** and select **GitHub Actions** if it is not already enabled.

## Known limitations and next work

- Physical Android browser checks and large-library profiling remain outstanding.
- Browser folder and handle support varies. The app does not promise persistent folder access outside compatible browsers.
- Imported fallback files consume the browser origin's quota; very large libraries can exceed it.
- Metadata parser coverage depends on tags actually present in each file. Not every bitrate/sample-rate field or artwork block exists.
- Track lists are currently rendered as a plain list; virtualisation and deeper album/artist pages are future library polish.
- Playlists remain a placeholder; playlist creation and editing are planned for a later library phase.
- Physical audio checks on Android browsers, file-permission recovery and real-device background behaviour remain outstanding.
- Native Android MediaStore/SAF access, background playback, notifications and audio focus are not implemented.
- Browser crossfade is unavailable and gapless transitions are not guaranteed.

See `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` and `docs/DEVELOPMENT_ROADMAP.md` for implementation boundaries.

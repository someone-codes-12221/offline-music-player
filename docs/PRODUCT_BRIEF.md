# Product brief

## Product intent

Build a genuinely premium, offline-first music player for music stored on the user's own device. The first delivery is a mobile-first web application that can later be packaged as an Android application with native services where the web platform is insufficient.

The product should feel futuristic, immersive, experimental, and premium without looking like a generic streaming-service clone or a promotional website.

## Confirmed product principles

- Local-first and privacy-focused: no login, account, cloud requirement, streaming service, remote analytics, or remote listening-data collection.
- Android phones are the primary design target.
- The interface must remain responsive on common Android portrait and landscape sizes.
- Music and user preferences will ultimately remain under the user's control on their device.
- No final app name or logo has been selected. The implementation uses a neutral temporary identity.
- No fake music, fake playback, or misleading offline-playback claims.
- Browser local playback is implemented in Phase 3. Reliable Android background playback and native device integration require later platform work.

## Visual direction

### Colour
An obsidian foundation with deep charcoal and graphite surfaces, restrained metallic copper/champagne details, and controlled ambient colour. Future playback screens may derive atmosphere from album artwork. Avoid default black-and-purple gradients.

### Typography
Use editorial display typography selectively for section headings and a clean geometric system sans-serif stack for controls, track titles, and metadata. Fonts must be available locally; do not fetch Google Fonts or other remote fonts.

### Shape and depth
Use precise geometry with selective softness. Artwork is rectangular with restrained rounding. Use subtle transparency, controlled blur, and soft shadows selectively rather than blanketing the interface in glass effects.

### Motion
Fluid first, cinematic second. Motion must respect reduced-motion preferences, remain lightweight on mid-range Android hardware, and never interfere with audio work. No sound effects or haptic feedback in this phase.

## Application structure

- Home is a practical, content-rich music dashboard, not a marketing or promotional landing page.
- The Home dashboard is organised around a compact library overview, recently played artwork, most-played tracks, and recently added music.
- Dashboard sections derive counts and track details from supplied library data. Empty collections show deliberate zero counts and compact empty states; no sample content is fabricated.
- Library provides Songs, Albums, Artists, Playlists, and Favourites.
- Songs use an information-rich list; Albums and Artists favour artwork-based layouts.
- Smart collections such as On Repeat, Forgotten Favourites, and listening trends belong in a separate collections area, not automatically on Home.
- A mini-player is persistent only when a track exists; it must take no space when idle.
- Navigation should be configuration-driven so users can eventually reorder, hide, relabel, and restyle destinations.

## Customisation direction

A future Customisation Studio should cover themes, colours, typography, layouts, navigation, artwork presentation, backgrounds, animation, visualizers, playback presentation, screen-level appearance, presets, and import/export. The current foundation provides tokens and preference types only.

## Offline boundary

The PWA service worker caches the application shell and required static assets after a successful first visit. It does not scan, cache, upload, or play the user's private music. Native file access, background audio, notifications, and reliable Android media integration are later capabilities.


## Phase 3 — Browser playback

The web app uses one shared browser audio engine for the entire application. A persistent mini-player and full Now Playing screen control that same engine; navigating between pages does not create another audio element or reset playback.

- Queue, normal shuffle, locally history-weighted Smart Shuffle, repeat modes, playback speed, volume, sleep timer, resume positions and queue/settings persistence are local.
- Listening history records actual playback starts and measured listening time in IndexedDB. It is never sent to a server.
- When a track is played, the engine resolves only that track's existing IndexedDB source record. A saved file handle is read with browser permission checks; a Phase 2 fallback Blob is played directly from local browser storage.
- Temporary object URLs are revoked when a track source is replaced or the engine is disposed. Starting playback does not re-import or duplicate the music library.
- Media Session metadata and supported browser actions are registered where available. Support varies by browser and operating system.

The web engine does not advertise crossfade or guaranteed gapless playback. A browser audio element and browser/codec scheduling cannot guarantee those transitions on every device. A future Android implementation may replace the web engine behind the same playback service boundary and provide native background playback, audio focus, notifications and stronger transition support.

## Playback and device boundary

The app does not upload music, use a streaming service, or copy handle-backed audio into application storage during playback. Phase 2 fallback imports remain Blob snapshots already stored locally by the library importer. Browser storage can be cleared or evicted, and file permission may expire. When a source is unavailable, the player reports the issue and asks for the appropriate file or folder to be selected again.

Browser playback does not imply guaranteed lock-screen controls, notification controls, headset/Bluetooth integration, phone-call interruption handling or uninterrupted background playback on Android. Those remain native integration work.

## Phase 4 — Visualizer and lyrics experience

The player adds two dedicated, locally persisted experiences without replacing the existing playback service:

- Visualizer Studio offers seven real-time presentation modes. When supported, a single Web Audio analyser reads the current shared audio element; normal sound output remains connected through the analyser to the AudioContext destination. If analysis is unavailable, the experience reports that state rather than simulating music data.
- Visualizer settings include palettes, artwork-derived colours, custom colours, monochrome, density, count, spacing, intensity, scale, position and backgrounds. Built-in looks are actual configurations; user presets stay in IndexedDB.
- Animated Lyrics supports text exposed by local audio metadata, imported LRC and user-provided plain text. Lyrics are explicitly associated with a local track; timestamped lines follow the playback clock, while plain text is not called synchronised.
- Six lyric treatments, manual/random style selection, style locking, typography controls and locally saved presets are provided.
- Audio-reactive animation is optional and respects reduced-motion and hidden-page behaviour. Actual Android device performance remains a verification task.


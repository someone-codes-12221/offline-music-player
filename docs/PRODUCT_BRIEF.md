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

A future Customisation Studio may cover themes, colours, typography, layouts, navigation, artwork presentation, backgrounds, screen-level appearance, presets, and import/export. The current foundation provides tokens and preference types only.

## Offline boundary

The PWA service worker caches the application shell and required static assets after a successful first visit. It does not scan, cache, upload, or play the user's private music. Native file access, background audio, notifications, and reliable Android media integration are later capabilities.


## Phase 3 — Browser playback

The web app uses one shared browser audio engine for the entire application. A persistent mini-player and full Now Playing screen control that same engine; navigating between pages does not create another audio element or reset playback.

- Queue, normal shuffle, locally history-weighted Smart Shuffle, repeat modes, playback speed, volume, sleep timer, resume positions and queue/settings persistence are local.
- Listening history stores a play only after at least 75% of a verified track duration has been listened to. Measured sessions stay in IndexedDB on the device and are never sent to a server.
- When a track is played, the engine resolves only that track's existing IndexedDB source record. A saved file handle is read with browser permission checks; a Phase 2 fallback Blob is played directly from local browser storage.
- Temporary object URLs are revoked when a track source is replaced or the engine is disposed. Starting playback does not re-import or duplicate the music library.
- Media Session metadata and supported browser actions are registered where available. Support varies by browser and operating system.

The web engine does not advertise crossfade or guaranteed gapless playback. A browser audio element and browser/codec scheduling cannot guarantee those transitions on every device. A future Android implementation may replace the web engine behind the same playback service boundary and provide native background playback, audio focus, notifications and stronger transition support.

## Playback and device boundary

The app does not upload music, use a streaming service, or copy handle-backed audio into application storage during playback. Phase 2 fallback imports remain Blob snapshots already stored locally by the library importer. Browser storage can be cleared or evicted, and file permission may expire. When a source is unavailable, the player reports the issue and asks for the appropriate file or folder to be selected again.

Browser playback does not imply guaranteed lock-screen controls, notification controls, headset/Bluetooth integration, phone-call interruption handling or uninterrupted background playback on Android. Those remain native integration work.

## Phase 4 status — cancelled

The Visualizer Studio and animated-lyrics experiment was reverted. These features are not part of the active product scope. Phase 3 browser playback remains the current playback foundation; no replacement playback experience was introduced.


## Phase 5.1 — Listening history foundation

A play is counted only after continuous, actually played media time reaches 75% of the active audio resource's verified duration. Pausing and resuming keeps one session; seeking, buffering and paused time do not add listened time. A replay is a new session and must qualify independently. Unknown, non-finite or non-positive durations are not counted.

Each qualifying record stores the local track ID, a metadata snapshot, session start and qualification timestamps, measured listened duration, verified total duration and completion state. Records remain on-device indefinitely. There is no automatic history cleanup, cloud sync or remote analytics. Existing legacy history rows are retained, but only threshold-qualified rows contribute to listening history and play-count statistics.


## Phase 5.2 — Listening Insights

Listening Insights is a dedicated page opened from the existing hamburger navigation panel. It is not a bottom-navigation category and does not change the Home screen.

The page reads all qualifying Phase 5.1 listening-session records from the existing local IndexedDB history store. Its overview reports total qualifying listening time, qualifying sessions, unique artists and unique albums. Date filters (All Time, Today, This Week, This Month, This Year and Custom Range) apply to every overview value and the activity chart. The chart can show either measured listening time or qualifying track sessions without changing the selected date range.

All date boundaries use the device's local calendar. Custom ranges include both selected dates. Empty history and empty periods show deliberate zero values and a calm empty state. No separate analytics events, remote tracking, rankings, Top Artists, Top Tracks, Top Albums or Recently Played section are added in this phase.


## Phase 5.3 — Music rankings

Listening Insights adds Top Artists, Top Tracks and Top Albums rankings below the existing activity dashboard. Each section shows five entries by default and offers a complete View All list. Every ranking has its own Play Count / Listening Time selector; Play Count is the default. Sorting remains selected when opening the complete list.

Rankings are derived from the same qualifying Phase 5.1 listening-session records already filtered by the dashboard's date range. A qualifying session contributes one play to its track and associated artist/album groups, while measured listened duration is summed. Current local library metadata and artwork enrich the display when available; saved history snapshots keep deleted or unavailable tracks rankable. Missing artwork and tags use quiet fallback presentation.

Rankings are local and read-only. They do not add another history store, playback tracker, analytics service, database migration or remote data path. The Phase 5.1 75% qualification rule and playback engine remain unchanged.

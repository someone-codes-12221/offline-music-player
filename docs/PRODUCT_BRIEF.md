# Product brief

## Product intent

Build a genuinely premium, offline-first music player for music stored on the user's own device. The first delivery is a mobile-first web application that can later be packaged as an Android application with native services where the web platform is insufficient.

The product should feel futuristic, immersive, experimental, and premium without looking like a generic streaming-service clone or a promotional website.

## Confirmed product principles

- Local-first and privacy-focused: no login, account, cloud requirement, streaming service, or listening-data collection.
- Android phones are the primary design target.
- The interface must remain responsive on common Android portrait and landscape sizes.
- Music and user preferences will ultimately remain under the user's control on their device.
- No final app name or logo has been selected. The implementation uses a neutral temporary identity.
- No fake music, fake statistics, fake playback history, or misleading offline-playback claims.
- Browser playback is not a substitute for native Android background-playback guarantees.

## Visual direction

### Colour
An obsidian foundation with deep charcoal and graphite surfaces, restrained metallic copper/champagne details, and controlled ambient colour. Playback screens may derive atmosphere from the current album artwork. Avoid default black-and-purple gradients.

### Typography
Use editorial display typography selectively for section headings and a clean geometric system sans-serif stack for controls, track titles, and metadata. Fonts must be available locally; do not fetch Google Fonts or other remote fonts.

### Shape and depth
Use precise geometry with selective softness. Artwork is rectangular with restrained rounding. Use subtle transparency, controlled blur, and soft shadows selectively rather than blanketing the interface in glass effects.

### Motion
Fluid first, cinematic second. Motion must respect reduced-motion preferences, remain lightweight on mid-range Android hardware, and never interfere with audio work. No sound effects or haptic feedback in this phase.

## Application structure

- Home is a practical, content-rich music dashboard, not a marketing or promotional landing page.
- The Home dashboard is organised around a compact library overview, recently played artwork, a Most played preview, and recently added music.
- Dashboard sections derive counts and track details from supplied library and listening data. Empty collections show deliberate zero counts and compact empty states; no sample content is fabricated.
- Library provides Songs, Albums, Artists, Playlists, and Favourites. Playlist creation/editing is future work.
- Songs use an information-rich list; Albums and Artists favour artwork-based layouts.
- One application-wide playback service owns the queue, playback state and the single browser audio element. Playback continues across route changes.
- Mini-player and Now Playing are two presentations of the same playback state. The mini-player is hidden when there is no current track and does not appear as a duplicate inside Now Playing.
- Queue context comes from the selected Songs list, album tracklist or artist tracklist. Adding tracks to the queue does not replace current playback.
- Shuffle and repeat operate on the active queue. Smart Shuffle uses actual local play counts and last-played timestamps; it does not fabricate listening history.
- Per-track resume positions, queue/settings and listening history stay local in IndexedDB.
- Smart collections such as On Repeat, Forgotten Favourites, and listening trends belong in a separate collections area, not automatically on Home.

## Local audio and privacy boundary

Playback resolves the existing Phase 2 source record for each track. Handle-backed tracks use the original browser file handle after permission validation. Fallback imports use the Blob already stored in IndexedDB by Phase 2. The playback engine creates a temporary object URL for the active source and releases it when no longer needed; it does not upload music or create an additional persistent copy of handle-backed audio.

If the original file handle has expired or the source record is missing, the app shows a clear recovery state. The user can explicitly reselect the matching file for that track. Browser storage and file-handle permissions remain origin- and browser-dependent.

## Playback platform boundary

The browser implementation uses one HTMLAudioElement and the Media Session API where available. Browser support varies by codec and device. It does not guarantee crossfade, gapless playback, Android lock-screen notifications, background survival after the browser is closed, audio focus, headset/Bluetooth actions or phone-call interruption behaviour. These capabilities require Android native integration and real-device validation.

The PWA service worker caches the application shell and required static assets only. It does not scan, cache or upload the user's private music.

## Customisation direction

A future Customisation Studio should cover themes, colours, typography, layouts, navigation, artwork presentation, backgrounds, animation, visualizers, playback presentation, screen-level appearance, presets, and import/export. The current foundation provides design tokens and preference types only.

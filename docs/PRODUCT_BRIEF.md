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
- No fake music, fake playback, or misleading offline-playback claims.
- Local music access and reliable Android background playback require later platform work.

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

# Architecture and product decisions

## D-001 — Product identity stays undecided
**Decision:** Do not invent a final app name or logo.  
**Reason:** Product identity has not been confirmed. Repository and manifest labels are descriptive placeholders only.

## D-002 — Mobile-first web shell first
**Decision:** Build the first interface with React, Vite, and TypeScript, targeting Android phone dimensions.  
**Reason:** It provides a fast iteration surface while preserving a clean boundary for later Android packaging.

## D-003 — HashRouter for GitHub Pages
**Decision:** Use React Router HashRouter.  
**Reason:** GitHub Pages serves static files and does not provide application-specific route rewriting. Hash routes avoid refresh and deep-link 404s.

## D-004 — Repository-scoped Vite base
**Decision:** Set Vite base to /offline-music-player/.  
**Reason:** This is a project site under the repository path, not a user/org root site.

## D-005 — PWA shell cache only
**Decision:** Generate the service worker with Workbox and precache only app shell/static visual assets. Exclude audio file extensions and any music-library data.  
**Reason:** The PWA should relaunch offline after its first successful load without pretending that device music access or offline playback has been implemented.

## D-006 — Local fonts and assets
**Decision:** Use system font stacks and local assets only. Do not fetch remote fonts, artwork, or images.  
**Reason:** Reliable offline operation, privacy, and a consistent visual identity.

## D-007 — Platform adapters own device integration
**Decision:** Define local media, platform capability, and playback contracts separately from UI.  
**Reason:** Future Android services should not require feature components to import native APIs or rewrite their state model.

## D-008 — No playback simulation
**Decision:** The mini-player renders nothing while there is no current track. No fake track, progress bar, or working-looking audio controls are included.  
**Reason:** The shell must communicate implementation status honestly.

## D-009 — Configuration-driven navigation
**Decision:** Store initial navigation destinations in a typed configuration.  
**Reason:** Later customisation can reorder, hide, relabel, and change supported icons/styles without restructuring the shell.

## D-010 — Tokens before visual customisation
**Decision:** Use semantic CSS variables for colour, spacing, typography, surfaces, shadows, and motion.  
**Reason:** Future theme switching and Customisation Studio should change token/configuration values rather than rewrite component styles.

## D-011 — Reduced motion is a first-class setting
**Decision:** All shared motion must respect prefers-reduced-motion. Keep ambient motion slow and transform-based.  
**Reason:** Accessibility and performance on mid-range devices.

## D-012 — Smart collections stay separate from Home
**Decision:** On Repeat, Forgotten Favourites, Most Played, and related smart collections will live in a separate collections area.  
**Reason:** The Home page remains focused on editorial highlights and the user's own recent/added music.

## D-013 — Capacitor is deferred
**Decision:** Do not install Capacitor in Phase 1.  
**Reason:** Native integration should be introduced when the required Android media, background playback, and notification contracts are ready.

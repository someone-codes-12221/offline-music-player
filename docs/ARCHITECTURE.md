# Architecture

## Technology choices

- **React + TypeScript:** typed, component-based UI with strict compiler checks.
- **Vite:** fast frontend build and development tooling.
- **React Router HashRouter:** route state lives after the URL hash, so GitHub Pages does not need server-side route rewrites.
- **Custom CSS:** central tokens and feature-level styles keep the visual system flexible without a component framework.
- **Lucide React:** consistent vector icons.
- **Vitest + React Testing Library:** fast component and interaction tests.
- **vite-plugin-pwa / Workbox:** generated service worker and precache manifest for the static application shell.

## Repository layout

~~~text
.
├── .github/workflows/
│   ├── ci.yml
│   └── deploy.yml
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DECISIONS.md
│   ├── DEVELOPMENT_ROADMAP.md
│   └── PRODUCT_BRIEF.md
├── src/
│   ├── app/                 # Router and application-level configuration
│   ├── components/
│   │   ├── common/          # Small reusable presentational pieces
│   │   ├── layout/          # Shared application frame
│   │   └── navigation/      # Configuration-driven navigation UI
│   ├── features/
│   │   ├── home/
│   │   ├── library/
│   │   └── playback/        # Mini-player shell only
│   ├── platform/            # Platform adapter contracts
│   ├── services/
│   │   └── playback/        # Platform-independent playback contract
│   ├── styles/              # Tokens, global styles, motion primitives
│   ├── test/                # Test setup
│   ├── types/               # Music and preference domain types
│   └── utils/
├── index.html
├── package.json
├── tsconfig*.json
└── vite.config.ts
~~~

Feature-specific UI and styles live together. Shared layout and generic presentational components live outside feature folders. The Home dashboard accepts typed track, album, artist, and playlist collections; its counts and recent/most-played sections are derived from those inputs. Track play counts are optional local metadata, so absent history never becomes fabricated content. The app router composes the feature pages and shell; feature pages do not own platform or playback logic.

## Application flow

main.tsx loads the CSS system, registers the generated service worker, and mounts React. App.tsx owns the HashRouter and route table. AppShell provides the shared frame, optional mini-player slot, and bottom navigation. The navigation list is a typed configuration in app/navigation.ts; the UI sorts and filters it rather than embedding destination logic in each page.

## Domain and settings boundaries

Music models are in types/music.ts. Theme and user preference contracts are in types/settings.ts. These types do not imply that persistence, scanning, or playback exists yet.

services/playback/PlaybackService.ts defines a platform-neutral playback contract. platform/contracts.ts defines local-media and device capability interfaces. UI components receive data and callbacks; they do not query native APIs or own audio-engine state.

## Future Android integration

Capacitor is intentionally not installed in Phase 1. When Android integration begins, a native adapter should implement the platform contracts and provide:
- Scoped media-library permission and local audio discovery.
- Stable local content identifiers and metadata extraction.
- Background playback, audio focus, media session, and notification controls.
- Android lifecycle and storage behaviour.

Keep native calls behind the adapter boundary. Feature components should consume services and typed domain data, not import Android or Capacitor APIs directly. The browser implementation can provide capability detection and graceful unsupported states, while the native adapter supplies real Android functionality.

## PWA and cache boundary

Vite builds under /offline-music-player/, the project Pages path. HashRouter keeps client routes out of the server path. The PWA plugin generates the manifest and Workbox service worker. The precache glob includes static application assets only (HTML, JS, CSS, and supported local visual/font assets). Audio formats are deliberately absent. No remote APIs, fonts, images, or music upload flow are configured.

## Styling system

styles/tokens.css defines semantic colour, typography, spacing, shape, depth, and motion tokens. Components use those tokens instead of fixed theme colours. styles/motion.css provides shared entrance/interaction transitions and reduced-motion overrides. Feature CSS contains layout-specific rules only.

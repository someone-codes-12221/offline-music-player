# Offline Music Player

A mobile-first, local-first music player foundation. The product name and logo are intentionally undecided.

## Project overview

This repository starts a premium offline music player designed for Android phones first, with a web application as the initial delivery surface. The experience is private by default: no account, cloud service, music streaming dependency, analytics, or remote asset requirement.

**Phase 1 establishes the application shell and engineering foundation only.** It does not scan local files, import music, or play audio. The PWA service worker makes the application shell available after a successful first load; it does not grant access to device music or implement offline playback.

## Technology

- React 19, TypeScript, and Vite 8
- React Router with HashRouter for GitHub Pages-compatible navigation
- Custom CSS with central CSS-variable design tokens
- Lucide React icons
- Vitest and React Testing Library
- vite-plugin-pwa with Workbox-generated service worker
- GitHub Actions and GitHub Pages

## Requirements

- Node.js 22.14 or newer
- npm 11.6 or newer (npm 11.21.3 is used in CI)

Node.js 22 may include an older npm 10 release. Upgrade npm when necessary:

~~~bash
npm install --global npm@11.21.3
~~~

## Install and run

~~~bash
npm install
npm run dev
~~~

Vite prints the local development URL in the terminal. No production feature depends on a local development server.

## Development commands

| Command | Purpose |
| --- | --- |
| npm run dev | Start the Vite development server |
| npm run typecheck | Run TypeScript project checks |
| npm run lint | Run ESLint |
| npm test | Run the automated test suite once |
| npm run test:watch | Run tests in watch mode |
| npm run build | Create the production build in dist/ |
| npm run check | Run type checks, lint, tests, and build |

## GitHub Pages deployment

The Vite base path is configured as /offline-music-player/ for this repository. The app uses hash-based routes, so navigating to Home or Library does not require GitHub Pages to rewrite application routes.

The deployment workflow at .github/workflows/deploy.yml builds the site and publishes the dist/ directory when changes reach main.

**One repository setting must be enabled manually:** open **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**. The repository currently has Pages disabled; the workflow cannot change that repository setting.

The workflow uses the official GitHub Pages configure, upload, and deploy actions. A deployment occurs after the Phase 1 pull request is merged into main, not merely when the feature branch is pushed.

## Offline and privacy boundary

The service worker precaches the generated application shell and static files needed to render it. Audio extensions are deliberately excluded. No music files are uploaded, transmitted, or placed in a service-worker cache.

Actual local music discovery, Android storage permissions, persistent library metadata, background playback, media notifications, and device integration are later implementation work. The current browser shell must not be described as a working offline music player.

## Current implementation status

### Implemented in Phase 1
- Mobile-first Home and Library shell
- Configuration-driven bottom navigation
- Reusable empty states and section headings
- Foundational domain and platform adapter types
- Theme and user-settings preference types
- CSS design tokens, motion primitives, and reduced-motion support
- HashRouter, repository base path, PWA manifest, and application-shell caching
- Unit tests, TypeScript checks, linting, CI, and Pages deployment workflow
- Product, architecture, roadmap, and decision documentation

### Explicitly not implemented
- Local audio-file scanning or importing
- Playback, queue management, audio controls, and background playback
- Lyrics, visualizers, statistics, smart collections, or playlist editing
- Customisation Studio or preset import/export
- Capacitor or native Android services

See docs/DEVELOPMENT_ROADMAP.md for the staged plan.

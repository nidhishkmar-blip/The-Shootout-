# The Shootout

A real-time football penalty shootout game playable both **online with friends** and **offline in Quick Match**, featuring 36 UEFA Champions League clubs, 1,008 rated players, curved swipe shooting, goalkeeper saving, and synchronized WebSocket multiplayer.

**Live Demo:** [the-shootout.ai.studio](https://the-shootout.ai.studio/)

---

## Features

- **Custom HTML5 Canvas Engine** — Straight-on broadcast perspective with straight and curved swipe shooting, goalkeeper diving animations, net ripple physics, goalpost/crossbar deflections, and dynamic camera framing.
- **Web Audio Sound Design** — Synthesized matchday effects including referee whistle, ball strike, save impact, woodwork clang, crowd reactions, and celebratory firework pops, with a quick Sound On/Off toggle.
- **Real-Time Online Multiplayer** — Server-authoritative WebSocket rooms (`server.ts`) with 6-character room codes, shareable invite links (`?room=CODE`), live connection indicators, synchronized turns, and rematches.
- **Offline Quick Match** — Pick any two clubs from the 36 UEFA Champions League clubs (or randomize a matchup) and select your 5 penalty takers from the full squad.
- **Full Players & Ratings Browser** — Search and filter 1,008 players by club, position (`FW`, `MF`, `DF`, `GK`), nationality, or attributes.
- **Accurate Shootout Rules & Celebrations** — Higher-OVR team shoots first; early-win detection ends the shootout the moment a comeback is impossible; ties enter sudden death (up to round 11); winners celebrate with fireworks/crackers and teammates running to the decisive scorer or goalkeeper.
- **Optional Sign-In & Cloud Stats** — Plays seamlessly as a guest by default. Signing in with **Google** or **Email/Password** (Firebase Auth) stores career stats and recent match history in Cloud Firestore.
- **Responsive Mobile & Desktop UI** — Edge-to-edge mobile viewport handling with portrait camera framing and compact overlays, leaving desktop framing unchanged.

---

## How to Play

- **Shooting:** Drag or swipe upward on the canvas. Drag straight to hit a straight shot, or curve your swipe left/right to bend the ball.
- **Defending (Goalkeeper):** Choose **Left**, **Stay**, or **Right** using the on-screen buttons, arrow keys (`←` / `↓` / `→` or `A` / `S` / `D`), or trackpad/pointer movement before the taker strikes.
- **Online Multiplayer:** Open **Multiplayer**, create a room, and share the 6-character code or invite link with a friend. Both players pick their club and 5 penalty takers, then kick off live.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS 4, Vite, Lucide Icons
- **Game Engine:** Custom HTML5 Canvas 2D renderer & physics (`src/game/engine.ts`), Web Audio API (`src/game/sound.ts`)
- **Backend & Real-Time Sync:** Node.js, Express, WebSockets (`ws`) via `server.ts`
- **Auth & Persistence:** Firebase Authentication (Google & Email/Password) and Cloud Firestore (`firestore.rules`)

---

## Project Structure

```text
├── server.ts                  # Express + WebSocket multiplayer server & Vite dev middleware
├── index.html                 # HTML entry point & OpenGraph metadata
├── firebase-blueprint.json    # Firestore data model schema
├── firestore.rules            # Firestore security rules
├── eslint.config.mjs          # ESLint config for Firestore security rules
└── src/
    ├── App.tsx                # App shell, navigation, auth state, and phase routing
    ├── firebase.ts            # Firebase initialization, auth helpers & Firestore stats API
    ├── components/
    │   ├── TitleScreen.tsx        # Hero landing screen & signed-in career summary strip
    │   ├── SelectScreen.tsx       # Offline club & 5-taker picker
    │   ├── MultiplayerLobby.tsx   # Online room creation, join, invite link & team setup
    │   ├── PlayersScreen.tsx      # Searchable 1,008-player database
    │   ├── ShootoutArena.tsx      # Live canvas host, scoreboard HUD & defend/celebration overlays
    │   ├── ResultScreen.tsx       # Post-match summary, kick log & recent match history
    │   ├── AuthModal.tsx          # Email/Password & Google sign-in modal
    │   ├── TeamCrest.tsx          # Club crest renderer
    │   ├── KitJersey.tsx          # Player kit graphic renderer
    │   └── ErrorBoundary.tsx      # Runtime error boundary
    └── game/
        ├── engine.ts              # 2D broadcast renderer, input handling, physics & celebrations
        ├── penaltyMath.ts         # Shot trajectory, outcome & early-win calculation
        ├── playerRenderer.ts      # Procedural attacker & goalkeeper drawing
        ├── mpClient.ts            # WebSocket client wrapper for online matches
        ├── sound.ts               # Web Audio sound effects & celebration fireworks audio
        ├── teams.ts               # Club/squad builders & shootout order logic
        ├── uclData.json           # 36 UCL clubs & player dataset
        ├── storage.ts             # Local stats helpers & defaults
        ├── roster.ts              # Shootout constants
        └── types.ts               # Shared TypeScript interfaces
```

---

## Getting Started

### Prerequisites

- **Node.js** 18+ (20+ recommended)
- **npm**

### Local Development

1. Clone the repository:
   ```bash
   git clone https://github.com/nidhishkmar-blip/The-Shootout-.git
   cd The-Shootout-
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Start the development server (runs Express, WebSockets, and Vite together on port `3000`):
   ```bash
   npm run dev
   ```

4. Open `http://localhost:3000` in your browser.

### Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts the dev server (`tsx server.ts`) with Vite middleware and WebSockets |
| `npm run lint` | Runs TypeScript type checking (`tsc --noEmit`) |
| `npm run build` | Builds the production frontend into `dist/` |
| `npm start` | Runs the production server (`node server.ts`) |
| `npx eslint firestore.rules` | Lints Firestore security rules with `@firebase/eslint-plugin-security-rules` |

---

## Firebase Setup (Optional)

The app works for guests even without signing in. To use accounts and cloud stats with your own Firebase project:

1. Create a Firebase project with **Cloud Firestore** and **Authentication** enabled.
2. Enable **Google** (and **Email/Password**, if desired) under **Authentication → Sign-in method**.
3. Update `firebase-applet-config.json` with your Firebase web app configuration (including `firestoreDatabaseId` if using a named Firestore database).
4. Deploy `firestore.rules` to your project.

> **Note:** A Firebase Web `apiKey` in `firebase-applet-config.json` is expected to be public on the client—it identifies your Firebase project rather than acting as a private server secret. Access control is enforced by Firebase Auth and `firestore.rules`. You can optionally add HTTP referrer restrictions in Google Cloud Console for your deployed domains.

---

## Security

See [SECURITY.md](./SECURITY.md) for the security policy. Please review and test `firestore.rules` before deploying broadly.

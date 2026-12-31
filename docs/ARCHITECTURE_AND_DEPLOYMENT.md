# ARENA RUSH — Architecture, Setup & Deployment Guide

## 1. System Architecture Overview

ARENA RUSH is a single-port, full-stack 3D multiplayer boxing game running on Node.js (`tsx server.ts` on port `3000`):

- **3D Client Renderer (`src/game/`)**: Custom Three.js dark cinematic arena with `RoomEnvironment` PMREM lighting, `ACESFilmicToneMapping`, procedural ring/metal canvas textures, 12+ part articulated fighter rigs, instanced arena crowd, pooled impact sparks, and procedural Web Audio synthesizer.
- **Deterministic Authoritative Combat Engine (`src/shared/combatEngine.ts`)**: Shared pure TypeScript boxing simulation (30Hz server tick / local sparring) enforcing ring boundaries, fighter separation, punch startup/active/recovery frames, reach & angle cone hit detection, stamina/exhaustion, guard & guard break, dodge i-frames + counter windows, knockdowns, 3-knockdown TKO, and deterministic tiebreakers.
- **Authoritative WebSocket Multiplayer (`src/server/multiplayerServer.ts`, `/ws`)**: Strict `zod`-validated versioned protocol (`v: 1`), crypto-random 6-character room codes, single-use 5-minute QR pairing tokens, socket-to-slot ownership isolation, monotonic sequence validation, per-socket rate limiting, 15-second disconnect reconnection recovery, Quick Match & Ranked matchmaking queues, and automatic PostgreSQL match finalization.
- **Persistence & Security (`src/db/`, `migrations/001_rls_and_views.sql`)**: Drizzle ORM connected to Cloud SQL for PostgreSQL (`profiles`, `player_stats`, `player_progression`, `player_ratings`, `match_records`, `match_players`, `cosmetics`, `player_inventory`, `player_achievements`, `friendships`) with Firebase ID token verification on every protected route.

---

## 2. Local Development & Local Wi-Fi LAN Phone Pairing

### Running Locally
```bash
npm install
npm run dev
```
The app serves both HTTP/REST (`/api/*`), WebSockets (`/ws`), and the Vite client bundle on `http://localhost:3000`.

### Connecting Phones as Controllers on Local Wi-Fi
1. Ensure your host computer (laptop/desktop) and phones are on the **same Wi-Fi network**.
2. Open **Multiplayer Lobby -> Shared Screen** and click **Create Shared-Screen Room**.
3. The server automatically inspects local IPv4 interfaces (`/api/network-info`) to generate scannable QR codes pointing to `http://<LAN_IP>:3000/?mode=controller&room=<CODE>&token=<SINGLE_USE_TOKEN>&slot=<1|2>`.
4. Scan **Player 1 QR** with Phone 1 and **Player 2 QR** with Phone 2 (or open `http://<LAN_IP>:3000/?mode=controller` and type the 6-character Room Code).
5. Both phones tap **Ready Up**, and the host clicks **Start Bout**.

**LAN Network & Firewall Caveats**:
- If phones cannot reach `http://<LAN_IP>:3000`, allow incoming TCP port `3000` in your OS firewall (macOS Firewall / Windows Defender / `ufw`).
- Corporate, hotel, or guest Wi-Fi routers with **AP/Client Isolation** enabled block direct device-to-device traffic; use a standard home Wi-Fi or mobile hotspot, or use the hosted HTTPS URL instead.
- **iOS Safari Gyroscope (`DeviceOrientationEvent.requestPermission`)**: iOS requires HTTPS for motion sensor permissions. Over plain HTTP LAN, touch joystick, swipe punches, and dedicated punch/guard/dodge buttons work natively without HTTPS; gyroscope tilt automatically unlocks over HTTPS.

---

## 3. Authentication Setup (Google Sign-In & Email/Password)

ARENA RUSH uses Firebase Authentication (provisioned via AI Studio in `firebase-applet-config.json`) with server-side ID token verification (`firebase-admin`) and PostgreSQL profile synchronization:

- **Google Sign-In**: Pre-configured via AI Studio OAuth setup. Clicking **Sign In with Google** opens the OAuth popup and syncs your profile to PostgreSQL.
- **Email / Password Sign-In**: Supported directly in the Account modal (`createUserWithEmailAndPassword` / `signInWithEmailAndPassword`). To enable email sign-in in your Firebase project, open **Firebase Console -> Authentication -> Sign-in method -> Email/Password -> Enable**.
- **Guest Mode**: Players can immediately play Solo Sparring, Shared-Screen Phone Controller matches, Private Rooms, and Quick Match without an account. Ranked Matchmaking, Leaderboard persistence, Friends, and Cosmetic Unlocks require signing in.

---

## 4. Database, Migrations & Security Model

- Schema is defined in `src/db/schema.ts` and synchronized via Drizzle (`src/db/drizzle.config.ts`).
- Row-Level Security policies and the `public_leaderboard` view are provided in `migrations/001_rls_and_views.sql` for environments exposing direct Postgres/PostgREST access.
- **Authoritative Integrity**: Clients never submit damage, HP, winners, Elo deltas, XP, or coins. All combat outcomes and progression updates run inside an idempotent PostgreSQL transaction (`finalizeAuthoritativeMatch`) guarded by unique `match_id` and anti-collusion ranked checks.
- **Secrets**: Database credentials (`SQL_*`) and server keys stay strictly on the server via environment variables; no secrets are bundled into client code.

---

## 5. Production Deployment & Scaling Checklist

- **Build**: `npm run build`
- **Start**: `npm run start` (`tsx server.ts` serves `dist/` static assets, `/api/*`, and `/ws` on `PORT || 3000`).
- **Tests**: `npm test` (runs combat engine, progression/protocol, and live WebSocket multiplayer integration tests).
- **Scaling Notes**:
  - Current room state is in-memory on a single Node.js instance, supporting ~100–250 concurrent bouts per 1 vCPU Cloud Run / container instance at 30Hz.
  - Enable **Session Affinity (sticky WebSockets)** and set `min-instances >= 1` in production to prevent cold starts during matchmaking.
  - For multi-instance horizontal scaling, pair room codes to shard URLs via Redis pub/sub and a central matchmaking service.

---

## 6. Asset & License Inventory

All visual and audio assets in ARENA RUSH are **100% original and procedurally generated at runtime** (zero third-party trademarked/copyrighted binaries):
- **3D Arena & Fighters**: Procedurally assembled Three.js geometry and PBR materials (`src/game/BoxingArenaScene.ts`, `src/game/fighterRig.ts`).
- **Textures**: Runtime HTML5 Canvas PBR albedo/bump/shadow maps (`src/game/arenaTextures.ts`).
- **Audio**: Procedural Web Audio API synthesis (`src/game/audioEngine.ts`).
- **Typography**: Google Fonts (`Barlow Condensed`, `Plus Jakarta Sans`, `JetBrains Mono`, SIL Open Font License).
- **Icons**: `lucide-react` (ISC License).

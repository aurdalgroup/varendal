# Phase 2 Production Deployment & Android OTA Playbook

This guide documents the live 1-world-to-many-worlds architecture and zero-friction update loop for testing with Lucas on Android and scaling to multiple worlds later.

---

## 1. Architecture Overview (1 World Now, Effortless Multi-World Later)

| Layer | Host | Auto-Update Behavior |
| --- | --- | --- |
| **World Server (`World 1 (EU)`)** | **Railway** (`apps/world-server/Dockerfile`, portable to Hetzner VMs) | Pushes to `main` rebuild Docker image; `SIGTERM` warns online players & atomically saves everyone to Supabase before restarting (`~10s`). |
| **Web Client + Landscape PWA + Self-Hosted OTA** | **Vercel (`aurdal-group`)** (`apps/client`) | Every push to `main` builds `dist/` + `dist/ota/bundle-<ver>.zip` + `dist/ota/manifest.json`. Web/PWA gets it immediately; installed Android apps auto-download & apply OTA on launch! |
| **Database, Auth, Sprites CDN & World Directory** | **Supabase** (`hrrkqjxfjiqzbywvcows`) | `game_worlds` holds live heartbeats from every running world; `content_reload_nonce` auto-reloads monsters/XP/items/sprites across **all** worlds within 15s of any Admin edit! |

---

## 2. One-Time Setup Steps

### A. Run Phase 2 SQL Migration in Supabase
Open Supabase SQL Editor (`hrrkqjxfjiqzbywvcows`) and run:
- `supabase/migrations/20261223150000_varendal_phase2_multiworld.sql`

*(Adds `public.game_worlds`, `characters.floor`, public read RLS for the World Picker, and `content_reload_nonce`.)*

### B. Verify Supabase Email Auth Settings (for Lucas!)
In Supabase Dashboard → **Authentication → Providers → Email**:
- Ensure **Email** sign-up is enabled.
- For frictionless alpha testing with Lucas, you can toggle **Confirm email** OFF (or keep it ON — the login screen handles both cleanly!).

### C. Rebranding When You Finalize the Name & Domain
Update **3 places** before cutting the first Google Play `.aab`:
1. `VITE_GAME_TITLE` + `VITE_OTA_MANIFEST_URL=https://play.<domain>/ota/manifest.json` in Vercel env vars (and `apps/client/src/game/brandConfig.ts` defaults).
2. `CAP_APP_ID=com.aurdalgroup.<slug>` + `CAP_APP_NAME=<Name>` in `apps/client/capacitor.config.ts`.
3. `apps/client/public/manifest.webmanifest` + `apps/client/index.html` `<title>`.

---

## 3. Scaling From 1 World to 2, 3, ... Worlds

To add **World 2 (NA)** or **World 3 (Asia)** at any time:
1. Duplicate the Railway World Server service in your target region (`us-east` or `ap-southeast`).
2. Set 4 env vars:
   - `WORLD_ID=na-1`
   - `WORLD_NAME=World 2 (NA)`
   - `WORLD_REGION=NA`
   - `WORLD_SORT_ORDER=2`
   *(Optional custom domain: `WORLD_PUBLIC_HTTP_URL=https://na-1.<domain>`)*
3. Deploy — it automatically registers into Supabase `game_worlds`, appears in every player's **World Picker** with live player count + ping, shares all accounts/characters safely via fencing leases, and receives every live content reload automatically!

---

## 4. Building the Signed Android `.aab` for Google Play Internal Testing

Once the final name, package ID, and domain are confirmed:
```bash
cd apps/client
pnpm add @capacitor/core @capacitor/android @capgo/capacitor-updater
pnpm add -D @capacitor/cli
VITE_OTA_MANIFEST_URL="https://play.<domain>/ota/manifest.json" \
  VITE_WORLD_HTTP_URL="https://eu-1.<domain>" \
  VITE_WORLD_WS_URL="wss://eu-1.<domain>/ws" \
  pnpm build
npx cap add android
node scripts/configureAndroidShell.mjs
npx cap sync android
```
Then build the signed `.aab` using Android Studio's bundled JDK (`/Applications/Android Studio.app/Contents/jbr/Contents/Home`) and upload it once to **Google Play Console → Testing → Internal Testing**, adding Lucas's Gmail to the tester list. Every subsequent UI/gameplay update deploys automatically via Vercel OTA with zero Play Store wait!

# SecureConnect — private messaging (iOS + Android + admin portal)

A controlled messaging app for a small group (built for 10–15 people). An administrator creates every account, people can only see colleagues who share an organisation, messages disappear on a schedule, and an emergency code entered on the PIN screen erases everything.

```
mobile/   Expo (React Native) app — one codebase builds for iOS and Android
server/   Node.js + TypeScript API, PostgreSQL, realtime (Socket.IO), file storage, expiry worker
server/admin/   Web admin portal, served by the API at /admin
docker-compose.yml   Postgres + API for deployment
```

## What it does

| Area | Behaviour |
|---|---|
| Accounts | Admin creates users (name, mobile, designation, organisations, photo). The system generates a random 6-digit temporary PIN, shows it once and stores it only as a hash. |
| First login | Mobile number + temporary PIN → the user must set their own PIN (weak patterns such as 123456 or 111111 are rejected). The temporary PIN then stops working. |
| Device binding | The phone used for the first login becomes the account's only device. Later logins need **that phone plus the PIN**, so knowing someone's PIN isn't enough on another phone. A new phone requires the admin to reset the PIN. |
| Brute force | After 5 failures the account locks for 1 → 5 → 15 → 60 → 240 minutes; after 10 failures it needs an admin unlock. Requests are also rate-limited per IP. |
| Visibility | People only see and can message people who share at least one active organisation. This is enforced on the server. Group members must share an organisation with whoever adds them. |
| Chats | One-to-one chats and groups: text, photos, videos, voice messages and documents. Group admins can rename the group, change its photo, add/remove people and set expiry. |
| Disappearing | Per chat: **24 hours**, **Immediately after seen** (deleted once *every* member has viewed it and left the chat, with a 7-day ceiling), **1 week**, **Lifetime** (until the sender deletes it). A worker deletes expired messages and their files every 30 s. |
| Emergency code | Type the emergency code (e.g. `55000`) on the PIN pad and press ✓. The server deletes all users, organisations, messages, groups, sessions and files. The phone deletes its stored login and cached files. The screen then shows an ordinary, empty app — no message, nothing different. Every other phone is signed out. |
| Phone privacy | Messages are kept in memory only, never written to the phone. Screenshots and screen recording are blocked (Android fully; iOS blocks recording and hides the app-switcher preview). The app locks after 30 s in the background. Notifications only say "New message". App data is excluded from backups. |
| App icon & name | Profile → **App icon & name**. **Android:** switch the launcher icon *and* name to a built-in preset (Calculator, Notes, Weather, Clock), or add a home-screen shortcut with **any name and any picture** from the gallery. **iPhone:** switch the icon to a preset; the name can't change (an iOS rule). The screen walks the user through the Shortcuts-app workaround for a custom name and picture. |
| Admin portal | Users (create, edit, disable, delete, reset PIN, unlock), organisations (create, rename, disable, delete), groups (view membership, disable, remove member, delete) and a security activity log. **The admin never sees message content.** |

## Run it locally

Requirements: Node 20+, PostgreSQL 14+.

```bash
# 1. API
cd server
cp .env.example .env                      # set DATABASE_URL, then:
npm install
npm run hash-pin -- 246810                # → paste into ADMIN_PIN_HASH
npm run hash-pin -- 55000                 # → paste into EMERGENCY_PIN_HASH
npm run dev                               # migrates the DB and starts on :4000
# Admin portal: http://localhost:4000/admin

# 2. Mobile app
cd ../mobile
cp .env.example .env                      # EXPO_PUBLIC_API_URL=http://<your computer's LAN IP>:4000
npm install
npx expo run:android                      # or: npx expo run:ios  (needs Xcode on a Mac)
```

The app uses native modules (secure storage, screen-capture blocking, audio recording), so it needs a **development build**. Expo Go won't run it.

Tests: `cd server && npm test` runs 22 integration tests against a real database. They cover onboarding, device binding, organisation visibility, group permissions, media signing and file-type checks, all expiry modes, lockout and the emergency wipe. Set `TEST_DATABASE_URL` to an empty database first, because the tests drop and recreate its schema.

## Free hosting (development stage)

| Piece | Where | Free-tier notes |
|---|---|---|
| Database | Neon (free plan) | 1 GB, doesn't expire. Media is stored in the database (`STORAGE_DRIVER=postgres`), so 1 GB covers messages + files. |
| API + admin portal | Render free web service, via `render.yaml` | Sleeps after 15 min idle (≈1 min to wake); `.github/workflows/keep-alive.yml` pings it every 10 min. Uploads capped at 20 MB. |
| Android app | GitHub Actions (`.github/workflows/android.yml`) | Builds the APK and publishes it at `https://github.com/<owner>/<repo>/releases/latest/download/SecureConnect.apk`. |

Setup: create a Neon project and copy its connection string → in Render choose **New → Blueprint** and pick this repository → fill in `DATABASE_URL`, `ADMIN_PIN`, `EMERGENCY_PIN` → copy the `…onrender.com` address into the GitHub repository variable `API_URL` → run the **android-build** workflow.

## Deploy

1. **Server**: on any small Linux VPS: `DB_PASSWORD=... docker compose up -d --build`. Put Caddy or nginx in front for HTTPS (Caddy gets certificates automatically), and proxy WebSocket upgrades for `/socket.io`. Set `TRUST_PROXY=true`.
2. **Android**: `npx eas-cli build -p android --profile preview` produces an APK to install directly on the 10–15 phones, so no Play Store is needed.
3. **iOS**: Apple doesn't allow sideloading. Options for a private group:
   - **Ad Hoc**: register each iPhone's UDID, up to 100 devices. Needs an Apple Developer account ($99/yr).
   - **TestFlight**: builds expire every 90 days.
   - **Custom App** via Apple Business Manager, if you have an organisation account.

   Build with `npx eas-cli build -p ios`.
4. **Push notifications** (optional): run `npx eas-cli init`, set `EAS_PROJECT_ID` in `mobile/.env`, upload APNs/FCM credentials through EAS, then set `PUSH_ENABLED=true` on the server.

## Branding

Set these in `mobile/.env` before building, with no code changes:
- `APP_NAME`: name under the icon
- `APP_ICON`: icon file
- `IOS_BUNDLE_ID`, `ANDROID_PACKAGE`: unique app identifiers

Also replace `mobile/assets/icon.png`, which is the logo on the PIN screen. On the server, `APP_NAME` sets the admin portal title.

## App disguises

- Presets live in `mobile/disguises.json` with their artwork in `mobile/assets/disguises/`. To add one: put a 1024×1024 icon (plus a transparent foreground for Android) in that folder, add an entry to the JSON and to `src/lib/disguiseIcons.ts`, then rebuild. Icons can't be added after the app is built — both Apple and Google require launcher icons to ship inside the app.
- Native code is in `mobile/modules/app-disguise` (Kotlin + Swift); `mobile/plugins/withAppDisguise.js` wires it into the Android manifest and iOS Info.plist at build time.
- **iPhone tip:** because the name can't change at runtime, build the iOS app with a neutral `APP_NAME` (e.g. `Notes`) if the name itself must not give it away.
- Disguise choices are local to each phone and survive the emergency wipe, so the phone keeps looking ordinary.

## Data retention

The server deletes expired rows and files promptly, but copies can survive elsewhere. You need to configure these yourself:

- **Database backups/snapshots**: disable them, or keep retention to a few days. Any backup holds messages until it expires. Given "losing data is not a big deal", running without backups is the most consistent choice.
- **Disk-level**: put the database and media volume on an encrypted disk. Most VPS providers offer this. PostgreSQL reclaims deleted rows through autovacuum; the emergency wipe uses `TRUNCATE`, which removes the data files.
- **Logs**: request logs record method, path and IP only. They never include message bodies, PINs, tokens or media signatures. The audit log keeps security events for 90 days.
- **No CDN** in front of `/media`: responses are marked `no-store`.

## Known limits (read before relying on it)

- **No end-to-end encryption** (removed at your request). Traffic is encrypted in transit (HTTPS), but **whoever runs the server, or anyone who compromises it, can read messages and files in the database.** Host it on infrastructure you control.
- The emergency code only works from a phone that has already signed in (so it can't be brute-forced over the internet), and it needs a network connection. Offline, the code is rejected like a wrong PIN and nothing is wiped. The phone holds no messages anyway, so the exposure is small.
- **Anyone** with an account who knows the code can wipe the whole system, including by mistake. That's the trade-off you chose. The admin portal stays usable afterwards (the admin PIN lives in the server config), so you can re-create users.
- Deletion can't reach screenshots on iOS (iOS doesn't allow blocking them), photos of the screen taken with another device, or documents a user exported with "Open in…".
- On Android the app locks after 30 s in the background. A file picker left open for longer doesn't count.
- **App disguise native code was not compiled here** (no Android SDK/Xcode in my environment). The build configuration was verified with `expo prebuild` — manifest aliases, icon resources and iOS alternate-icon entries generate correctly — but the Kotlin/Swift module first compiles on your build machine.
- **Untested on physical phones by me.** I tested the backend with integration tests against a real database, and ran the app's screens end-to-end in a phone-sized browser against the real backend. Voice recording, camera, screenshot blocking and push notifications only exist on real devices. Test those on one Android and one iPhone before rollout.

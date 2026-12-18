# ⚽ PitchAnywhere (AnyBall)

**Learn and master soccer anywhere, with anything.** Rolled-up socks, shoes as cones, a garage wall, a 2×2 m bedroom: PitchAnywhere builds a training session around exactly what you have.

One Expo Router + TypeScript codebase ships to:

- **Web:** a static export, auto-deployed to **GitHub Pages** on every push to `main`
- **Android:** a production **`.aab`** for Google Play, built with **EAS Build**

## Features

| Tab | What it does |
| --- | --- |
| **Quick Setup** | Pick your space (hallway → park, or wall access), toggle makeshift equipment, **pick the skills you want to improve** (11 skills: weak foot, juggling, turns, scanning…), choose 5/15/30 min and *Ease in / Balanced / Push me*. The generator only uses drills that fit that exact space and kit, ranks them by your skill focus, keeps variety, adds a warm-up and finisher, and scales sets to your time. **Swap** or **remove** any drill in the plan. |
| **Coach** | **Personal trainer.** A 13-question assessment (experience, age, position, up to 8 goals, juggling, weak foot, fitness, days per week, session length, program length, space and kit) builds a program from **4 weeks to 4 years** in repeating 4-week blocks: *Foundations → Build → Push → Test & level up*, with a tappable schedule, today's workout, personal coaching pointers and a weekly **camera form check**. **Improvement checks depend on the length**: weekly skill tests (4 weeks), skill and fitness tests every 2 weeks (up to 3 months), monthly tests plus camera form trends (6 months), and 12-week reviews with a full check-in (1 year and up). Re-take the assessment any time to see how far you've come (juggles, weak foot, fitness) and build the next block. |
| **Drills** | 50+ drills, filterable by category, **skill**, saved, or what fits your setup. Each drill has a difficulty badge, required space, a substitution tip, **why it matters**, coaching cues, common mistakes, **make it easier / harder** versions, and an **animated SVG diagram** that plays step by step: the path draws itself, the ball rolls or lofts with a shadow, the player shows which way they face, plus speed (0.5×/1×/2×) and step captions. |
| **Train** | A 5-second **Get Set** countdown, then a big work/rest ring that pulses in the last 3 seconds. **One focus cue per set** (they rotate), an optional **voice coach** that reads cues aloud (device text-to-speech), haptics on Android and Web Audio beeps on the web, a tap-to-log rep counter, the next drill's setup diagram during the transition, and the screen kept awake. After a session, rate it (*too easy / just right / too hard*) and the next generated session adapts. |
| **Progress** | Day streak, XP, minutes, 4-week activity grid, **skill meters** (Lv 0–5 per skill) with a one-tap *train your weakest skill*, a **skill tree** (Beginner → Street Baller → Sunday League → Academy Pro) that unlocks harder makeshift challenges, and 10 badges. |

**Programs fit the player** (`lib/tailor.ts`). *Preferred position* (goalkeeper, centre back, full back, three kinds of midfielder, winger, striker) brings its skills and drills back every week and sets the rests. *Height* works out distances in drills, such as marker gaps and step length, and adds turning, balance or close-control work. *Weight*, seen together with height, build and age, decides how many hard landings there are, how long the rests are and how much strength work there is; jumps build up after week 8. The **Made for you** card on the Coach tab says what was changed and why, and a running program can be refitted without losing finished days. It is all plain rules on the device.

**Camera form coach** (`/camera/<exercise>`): Quick Feet Taps, High Knees, Skater Hops, Jump & Land, Defensive Stance & Shuffle, Squat Strength, Single-Leg Balance and Plank Hold. `/camera/assessment` runs all eight back to back, adds ball skill scores and reports strengths and fixes. **3D form coach** (`/camera/form`): records a shot, juggling, a jump, squats or running, studies every picture with the most accurate pose model, and rebuilds it as a 3D body with the player's own height, weight, build and bone proportions. **Depth** comes from how big the player looks (stepping towards or away from the camera moves the body in 3D), the ball's from what touched it and from how strongly gravity seems to pull it (a ball closer to the camera seems to fall faster); flights hidden for a moment are filled in by their curves, misreads are dropped, and touches are placed where the curves before and after meet (`lib/form/ballPath.ts`). Turn it, slow it down, step through it, and tap any point of the critique to jump to that moment. Goals follow the player's body, age, experience and stronger foot (`lib/form/`). **Live 3D** (at the top of the 3D form coach) shows the 3D model while you move, from the camera or a video, records the joints (no video is saved), replays them at ¼, ½ or full speed from any side and saves them as JSON. It is four separate stages in `lib/motion/` that only share the types in `skeleton.ts`, which also documents the coordinate systems: `PoseTracker` (camera or file, MediaPipe Pose Full or Heavy) → `MotionFilter` (left/right mix-ups, hidden joints, One Euro smoothing, fixed bone lengths, depth from how short a bone looks, feet on the pitch) → `MotionRecorder` → `Scene3DRenderer` with `rig.ts` (WebGL 2, bones turned by quaternions). *Debug* shows the camera's skeleton over the picture, speed, delay and how sure each joint is; *Filtered/Raw* shows what the filter does. **Every camera check, assessment, workout, skill test and challenge can be seen in 3D too**: each exercise has its own 3D critique (`lib/form/drills.ts`). 3D needs a saved video, and saving is **opt-in**: the app asks once, in plain words (under-18s need a parent or guardian's yes), and it can be switched off any time. Videos have no sound, are kept in the browser's own database on the device (`lib/video/`, IndexedDB), are never uploaded or synced, and stay until the player deletes them in **My videos and 3D** (`/camera/videos`): one, a whole session, or everything. Nothing is ever removed automatically by the app. **Every workout, skill test and challenge also has a full-screen camera mode**; for drills with a ball it also **tracks the ball**: an on-device object detector, learned colour, the ball's exact look, motion (for blurred balls) and gravity cover for each other, with changing light corrected; touches come from where the flight before and after meet, so they also count when a leg hid the ball, and a map of what each touch was made with (foot surface, shin, knee, thigh, chest, shoulder, head), aerial streaks and left/right balance (`lib/ball/`). Tap the ball on screen to teach it socks or any odd ball. **Scan your ball** (camera settings, a ball drill's *get set* screen, or `/camera/scan`): hold it in a circle three times, turning it in between, and say its size. The scan is kept with the camera settings (`lib/ball/scan.ts`); from then on the ball is known from the first picture, also lying still, is never dropped for lack of a detector match, and its real size tells how far away it is. MediaPipe Pose runs **on the device** (video is only saved, on the device, after the player says yes); the app counts reps, scores form, speaks one fix at a time ("bend your knees", "knee caving in", "hips are dropping") and ends with a score, comparison with your last try, and the top pointers linked to drills that fix them. On Android the same coach runs inside a WebView of the hosted page.

**Show on a TV** (`/tv`): the TV button sends the drill, timer, cues, live rep/touch count **and the camera picture** with skeleton and ball tracking to a big screen; the phone stays the remote and the camera. Three ways: the browser's own casting (Presentation API: Chromecast and plugged-in screens from Chrome or Edge), a second window on a computer, or **any device with a web browser**: open `/tv` there and enter its 8-character code on the phone (needs an account; uses `casts/{code}` in Firestore). The picture goes directly from phone to TV (WebRTC; a STUN server only tells each side its own address, there is no TURN relay) and can be switched off. Where a browser or VPN blocks WebRTC, casting and the second window send video over their own link instead, and for TV codes the phone asks whether to send **encrypted video through the Realtime Database** (off by default; ECDH + AES-GCM, VP8 from WebCodecs at up to 30 fps, one message per frame, at most 1 GB a day per phone to protect the free plan's 10 GB a month). Without WebCodecs or a Realtime Database it falls back to stills through Firestore, about 4 a second. See `lib/cast/`.

**Camera settings** (gear on the camera picture, or on the Train page): front, back or one exact camera, zoom, picture quality, mirror, skeleton and ball drawings, and the ball scan. Kept per device (`hooks/useCameraSettings.ts`).

**Profiles** (the round picture on every tab, `/profile`): up to 8 players per device, each with their own name, picture, shirt number, progress, coach program, settings, video consent and videos. The first player's data stays under the original storage keys; the others' keys end in their id (`lib/profiles.ts`). An account belongs to one player: while someone else is playing nothing syncs, and signing in with another account adds a player instead of mixing data. Videos of a deleted player stay until someone deletes them.

**Settings** (the gear on every tab, `/settings`): theme (Night, Black, Stadium, Light or automatic), nine colours, text size (web; Android uses the phone's), animations, start page, order and visibility of the tabs and of the parts of Progress, weekly goal, get-ready, rest and changeover times, beeps, vibration, voice and its speed. Colours are CSS variables behind the Tailwind classes (`lib/look.ts`, `hooks/useLook.ts`); `tests/customize.test.ts` checks that text stays readable in every combination. Full-screen camera pages are always dark. In code that needs a colour value, read `COLORS` while rendering and don't keep a copy.

**Accounts & cloud sync (optional, Firebase):** email/password sign-up, sign-in, password reset and account deletion. Workouts, form checks, the coach program and settings sync to Firestore and merge across devices. Without Firebase settings the app runs fully offline and the account screen says so.

New players get a short "How it works" card, and a banner lets you jump back into a loaded session. Motion respects the device's *reduce motion* setting and the one in Settings.

All data lives on the device first (AsyncStorage, which is `localStorage` on the web), so the app works **offline** after the first load; signing in adds a cloud backup.

## Project structure

```
pitchanywhere/
├── app/                          # Expo Router routes
│   ├── _layout.tsx               # Root stack, theme, app-state provider, start page
│   ├── +not-found.tsx            # "Offside!" 404 (copied to 404.html for Pages)
│   ├── (tabs)/
│   │   ├── _layout.tsx           # Bottom tabs
│   │   ├── index.tsx             # Quick Setup / session generator
│   │   ├── coach.tsx             # Personal trainer: assessment, program, schedule
│   │   ├── drills.tsx            # Drill library
│   │   ├── train.tsx             # Timer, rep counter, session player
│   │   └── progress.tsx          # Streaks, XP, skill tree, badges
│   ├── drill/[id].tsx            # Drill detail (pre-rendered per drill for web)
│   ├── camera/[id].tsx           # Camera form check (pre-rendered per exercise)
│   ├── profile.tsx               # Player card, weekly goal, switch / add / delete players
│   ├── settings.tsx              # Look, tabs, training, camera, data
│   └── account.tsx               # Sign up / sign in / sync / delete account
├── components/
│   ├── PitchDiagram.tsx          # Step-by-step animated SVG pitch renderer
│   ├── anim.tsx                  # FadeIn / Pop / Pulse / press-scale motion helpers
│   ├── DrillCard.tsx
│   ├── AccountButton.tsx         # Top of every tab: TV, settings, profile
│   ├── coach/Quiz.tsx            # 13-step assessment wizard
│   ├── camera/PoseCoach.web.tsx  # Webcam + MediaPipe Pose + live cues
│   ├── camera/PoseCoach.tsx      # Android: WebView of the hosted camera page
│   ├── Icon.tsx                  # Hydration-safe Ionicons wrapper for static web
│   └── ui.tsx                    # Screen, Card, Chip, Button, Stat, Pill…
├── constants/options.ts          # Spaces, equipment, categories, colours
├── data/
│   ├── drills.ts                 # 50+ drills + diagram coordinates
│   ├── cameraExercises.ts        # Camera exercises + fault → advice/drill map
│   └── skillTree.ts              # Tiers, challenges, badges
├── hooks/
│   ├── useAppState.tsx           # Persistent global state (progress, plan, setup, coach)
│   ├── useAuth.tsx               # Firebase auth + cloud sync status
│   └── useWorkout.ts             # Interval timer state machine
├── lib/
│   ├── sessionGenerator.ts       # Space/equipment filter + time-boxed builder
│   ├── progress.ts               # Streaks, XP, tiers, badges
│   ├── feedback.ts               # Haptics + Web Audio cues
│   ├── voice.ts                  # Optional spoken voice coach (expo-speech)
│   ├── trainer.ts                # Assessment → level, focus, pointers, 4-week to 4-year program
│   ├── pose/                     # Pose geometry + rep/form analyzers
│   ├── firebase.ts, firebaseAuth(.native).ts  # Lazy Firebase init
│   ├── cloudSync.ts              # Firestore pull/merge/push
│   ├── storage.ts, random.ts, types.ts
├── tests/                        # node:test suites (npm test)
├── firestore.rules, database.rules.json, firebase.json, .env.example
├── assets/                       # App icon, adaptive icon layers, splash, favicon
├── store-assets/                 # 512² Play icon + 1024×500 feature graphic
├── .github/workflows/
│   ├── deploy-web.yml            # Build + deploy to GitHub Pages
│   └── android-check.yml         # Typecheck, doctor, Android bundle, Gradle, optional EAS
├── app.json / app.config.ts      # Expo config (app.config.ts only injects the Pages base path)
├── eas.json                      # EAS Build/Submit profiles
├── tailwind.config.js, global.css, babel.config.js, metro.config.js
└── package.json, tsconfig.json
```

## Run it locally

```bash
npm install
```

```bash
npm run web
```

```bash
npm run typecheck
```

```bash
npm test
```

`npm test` runs the pose-analyzer tests (synthetic skeletons: rep counting and every form fault), the coach program generator over 2,000+ answer combinations, and the cloud-merge rules.

On a phone, run `npx expo start` and scan the QR code with Expo Go (every native module used is an Expo SDK package). For a standalone APK, use the `preview` EAS profile below.

## Turn on accounts (Firebase), about 5 minutes

1. Go to the [Firebase console](https://console.firebase.google.com), **Add project** (Analytics is not needed).
2. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable.**
3. **Build → Firestore Database → Create database** (production mode, any region).
4. **Firestore → Rules:** paste the contents of [`firestore.rules`](firestore.rules) and **Publish** (or run `npx firebase-tools deploy --only firestore:rules --project <id>`). They let each person read and write only their own `users/{uid}` data, and let a TV watch the one `casts/{code}` document that matches its code. **Publish them again whenever this file changes.**
   For smooth video to a TV code (optional): **Build → Realtime Database → Create database** in **United States (us-central1)**, locked mode, then paste [`database.rules.json`](database.rules.json) under **Rules** and publish.
5. **Project settings → General → Your apps → Web (`</>`)**, register an app and copy the `firebaseConfig` values.
6. **Authentication → Settings → Authorized domains:** add `<your-user>.github.io`.
7. In GitHub: **Settings → Secrets and variables → Actions → Variables → New repository variable**, add each of:
   `EXPO_PUBLIC_FIREBASE_API_KEY`, `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN`, `EXPO_PUBLIC_FIREBASE_PROJECT_ID`, `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET`, `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `EXPO_PUBLIC_FIREBASE_APP_ID`.
   Then re-run **Deploy web to GitHub Pages** (Actions tab → Run workflow).
8. Locally, copy `.env.example` to `.env.local` and fill it in. For EAS Android builds, add the same six as EAS environment variables (`eas env:create`) so they are inlined into the `.aab`.

The Firebase web config is not secret (it ships in every web app); the Firestore rules are what protect the data. Data layout: `users/{uid}` (setup, settings, coach program, favourites), `users/{uid}/sessions/{id}`, `users/{uid}/formChecks/{id}`.

**Testing against the emulator:** `npx firebase-tools emulators:start --project demo-pitchanywhere --only auth,firestore`, then build with `EXPO_PUBLIC_FIREBASE_EMULATOR=127.0.0.1:9099:8080` plus any demo values for the other variables.

---

# 🚀 Launch guide

## 1. Push to GitHub

Create an **empty** repository called `pitchanywhere` on GitHub (no README or license), then:

```bash
cd pitchanywhere
```

```bash
git remote add origin https://github.com/<your-username>/pitchanywhere.git
```

```bash
git push -u origin main
```

## 2. Turn on GitHub Pages (web)

1. On GitHub: **Settings → Pages → Build and deployment → Source: _GitHub Actions_**.
2. Re-run the deploy, or push any commit:

```bash
gh workflow run deploy-web.yml
```

3. Your app is live at `https://<your-username>.github.io/pitchanywhere/`.

The workflow works out the base path from the repository name. A `<user>.github.io` repository, or one with a `public/CNAME` file for a custom domain, is served from `/`. It also adds `.nojekyll` (otherwise Pages hides the `_expo/` folder) and a `404.html`.

## 3. Build the Android App Bundle (.aab)

One-time setup:

```bash
npm install -g eas-cli
```

```bash
eas login
```

```bash
eas init
```

`eas init` creates the project on expo.dev and writes `extra.eas.projectId` into `app.json`. Commit that change.

Build the production bundle. EAS generates and stores the upload keystore for you on the first run; answer **Yes** when asked:

```bash
eas build --platform android --profile production
```

When it finishes, download the `.aab` from the link it prints. `autoIncrement` + `appVersionSource: remote` bump `versionCode` on every build automatically.

For a sideloadable test APK, use the `preview` profile:

```bash
eas build --platform android --profile preview
```

## 4. Publish on Google Play

1. In [Google Play Console](https://play.google.com/console) (one-time $25 developer account), **Create app** → name *PitchAnywhere*, App, Free.
2. Fill in **App content**: privacy policy URL (your Pages site can host one), Ads: *No*, content rating questionnaire, target audience, Data safety (*no data collected*: everything is stored on the device).
3. **Store listing**: use `store-assets/play-store-icon-512.png` and `store-assets/play-store-feature-graphic.png`, plus at least 2 phone screenshots.
4. **Testing → Internal testing → Create release** → upload the `.aab` from step 3 → roll out.
   > Google requires the **first** upload to be done manually in the Console.
5. New personal developer accounts must run a **closed test** (Google currently requires a minimum number of testers for 14 days) before **Production → Create release** unlocks. Promote the same build when ready.

### Automated submissions (after the first manual upload)

1. Play Console → **Setup → API access** → create a service account with *Release manager* rights and download its JSON key.
2. Save it as `google-play-service-account.json` in the project root (it is in `.gitignore`, so never commit it).
3. Submit the latest build to the internal track as a draft (configured in `eas.json`):

```bash
eas submit --platform android --profile production --latest
```

Change `"track"` to `production` and `"releaseStatus"` to `completed` in `eas.json` once you're going live.

### CI builds from GitHub

`android-check.yml` runs on every push and PR: typecheck → `expo-doctor` → Android JS bundle → `expo prebuild` + Gradle debug APK (uploaded as an artifact). To queue a production `.aab` from GitHub:

1. Create a token at **expo.dev → Account settings → Access tokens**.
2. Add it as a repo secret:

```bash
gh secret set EXPO_TOKEN
```

3. Trigger the workflow with the EAS build switch on:

```bash
gh workflow run android-check.yml -f eas_build=true
```

## Releasing an update

Bump `"version"` in `app.json` (e.g. `1.0.1`), commit and push to `main` (the web deploys automatically), then run `eas build -p android --profile production` and `eas submit -p android --latest`.

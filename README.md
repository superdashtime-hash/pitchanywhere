# ⚽ PitchAnywhere (AnyBall)

**Learn and master soccer anywhere, with anything.** Rolled-up socks, shoes as cones, a garage wall, a 2×2 m bedroom: PitchAnywhere builds a training session around exactly what you have.

One Expo Router + TypeScript codebase ships to:

- **Web:** a static export, auto-deployed to **GitHub Pages** on every push to `main`
- **Android:** a production **`.aab`** for Google Play, built with **EAS Build**

## Features

| Tab | What it does |
| --- | --- |
| **Quick Setup** | Pick your space (hallway → park, or wall access), toggle makeshift equipment, **pick the skills you want to improve** (11 skills: weak foot, juggling, turns, scanning…), choose 5/15/30 min and *Ease in / Balanced / Push me*. The generator only uses drills that fit that exact space and kit, ranks them by your skill focus, keeps variety, adds a warm-up and finisher, and scales sets to your time. **Swap** or **remove** any drill in the plan. |
| **Drills** | 18 drills, filterable by category, **skill**, saved, or what fits your setup. Each drill has a difficulty badge, required space, a substitution tip, **why it matters**, coaching cues, common mistakes, **make it easier / harder** versions, and an **animated SVG diagram** that plays step by step: the path draws itself, the ball rolls or lofts with a shadow, the player shows which way they face, plus speed (0.5×/1×/2×) and step captions. |
| **Train** | A 5-second **Get Set** countdown, then a big work/rest ring that pulses in the last 3 seconds. **One focus cue per set** (they rotate), an optional **voice coach** that reads cues aloud (device text-to-speech), haptics on Android and Web Audio beeps on the web, a tap-to-log rep counter, the next drill's setup diagram during the transition, and the screen kept awake. After a session, rate it (*too easy / just right / too hard*) and the next generated session adapts. |
| **Progress** | Day streak, XP, minutes, 4-week activity grid, **skill meters** (Lv 0–5 per skill) with a one-tap *train your weakest skill*, a **skill tree** (Beginner → Street Baller → Sunday League → Academy Pro) that unlocks harder makeshift challenges, and 10 badges. |

New players get a short "How it works" card, and a banner lets you jump back into a loaded session. Motion respects the device's *reduce motion* setting.

All data lives on the device (AsyncStorage, which is `localStorage` on the web), so the app works **offline** after the first load.

## Project structure

```
pitchanywhere/
├── app/                          # Expo Router routes
│   ├── _layout.tsx               # Root stack, dark theme, app-state provider
│   ├── +not-found.tsx            # "Offside!" 404 (copied to 404.html for Pages)
│   ├── (tabs)/
│   │   ├── _layout.tsx           # Bottom tabs
│   │   ├── index.tsx             # Quick Setup / session generator
│   │   ├── drills.tsx            # Drill library
│   │   ├── train.tsx             # Timer, rep counter, session player
│   │   └── progress.tsx          # Streaks, XP, skill tree, badges
│   └── drill/[id].tsx            # Drill detail (pre-rendered per drill for web)
├── components/
│   ├── PitchDiagram.tsx          # Step-by-step animated SVG pitch renderer
│   ├── anim.tsx                  # FadeIn / Pop / Pulse / press-scale motion helpers
│   ├── DrillCard.tsx
│   ├── Icon.tsx                  # Hydration-safe Ionicons wrapper for static web
│   └── ui.tsx                    # Screen, Card, Chip, Button, Stat, Pill…
├── constants/options.ts          # Spaces, equipment, categories, colours
├── data/
│   ├── drills.ts                 # 18 drills + diagram coordinates
│   └── skillTree.ts              # Tiers, challenges, badges
├── hooks/
│   ├── useAppState.tsx           # Persistent global state (progress, plan, setup)
│   └── useWorkout.ts             # Interval timer state machine
├── lib/
│   ├── sessionGenerator.ts       # Space/equipment filter + time-boxed builder
│   ├── progress.ts               # Streaks, XP, tiers, badges
│   ├── feedback.ts               # Haptics + Web Audio cues
│   ├── voice.ts                  # Optional spoken voice coach (expo-speech)
│   ├── storage.ts, random.ts, types.ts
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

On a phone, run `npx expo start` and scan the QR code with Expo Go (every native module used is an Expo SDK package). For a standalone APK, use the `preview` EAS profile below.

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

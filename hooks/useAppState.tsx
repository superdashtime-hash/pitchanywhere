import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { Platform, useColorScheme } from 'react-native';

import type { BallStats } from '@/lib/ball/touches';
import { DRILL_MAP } from '@/data/drills';
import { setLook, useLook } from '@/hooks/useLook';
import { openVideoConsent } from '@/hooks/useVideoConsent';
import { DEFAULT_PACE, VOICE_RATE, type Arrangement, type Pace, type TabId, type VoiceSpeed } from '@/lib/customize';
import { readHost } from '@/lib/host';
import { DEFAULT_LOOK, readLook, type Look } from '@/lib/look';
import { computeStreaks, EMPTY_PROGRESS, localDate, sessionXp } from '@/lib/progress';
import { EMPTY_CARD, MAIN, readCard, readProfiles, scopedKey, setCurrentProfile, type PlayerCard, type Profiles } from '@/lib/profiles';
import { uid } from '@/lib/random';
import { KEYS, loadJSON, PLAYER_KEYS, removeKey, saveJSON } from '@/lib/storage';
import { setSoundEnabled, setVibration } from '@/lib/feedback';
import { setVoiceEnabled, setVoiceRate, stopVoice } from '@/lib/voice';
import { currentWeek } from '@/lib/improvement';
import { setPlayerHeight } from '@/lib/pose/player';
import { roleInfo, sameFit, type Fit } from '@/lib/tailor';
import { generateRegimen, refitRegimen, resizeRegimen } from '@/lib/trainer';
import type { Assessment, BodyProfile, CategoryId, Challenge, EquipmentId, FormCheckLog, ProgressState, Regimen, SessionLog, SessionPlan, SkillId, SpaceId, TrainerProfile } from '@/lib/types';

export interface SetupPrefs {
  space: SpaceId;
  equipment: EquipmentId[];
  minutes: number;
  focus: SkillId[];
  challenge: Challenge;
}

export interface Settings {
  sound: boolean;
  voice: boolean;
  seenIntro: boolean;
  /** Workouts open in camera mode. Follows how the player last trained. */
  camera: boolean;
  /** Show the camera picture on the TV too, not just the numbers. */
  tvCamera: boolean;
  /** For TVs the phone can't reach: send encrypted pictures through the database. */
  tvRelay: boolean;
  /** Height, weight and so on, once the player has filled it in. */
  body?: BodyProfile;
  /** Name, picture and so on. */
  me?: PlayerCard;
  look?: Look;
  /** Order of the tabs, and which are hidden. */
  tabs?: Arrangement;
  /** The tab the app opens with. */
  start?: TabId;
  /** The same for the parts of the Progress page. */
  cards?: Arrangement;
  pace?: Pace;
  voiceSpeed?: VoiceSpeed;
  vibrate?: boolean;
  /** Training days a week. Until it is set, the coach program decides. */
  weeklyGoal?: number;
}

const DEFAULT_SETUP: SetupPrefs = { space: 'living', equipment: ['soft', 'markers'], minutes: 15, focus: [], challenge: 'balanced' };
const NONE: Arrangement = { order: [], hidden: [] };
const DEFAULT_SETTINGS: Settings = {
  sound: true, voice: false, seenIntro: false, camera: true, tvCamera: true, tvRelay: false,
  look: DEFAULT_LOOK, tabs: NONE, start: 'index', cards: NONE, pace: DEFAULT_PACE, voiceSpeed: 'normal', vibrate: true,
};

/** The parts of the settings that live outside React. */
function applySettings(s: Settings) {
  setSoundEnabled(s.sound);
  setVibration(s.vibrate !== false);
  setVoiceEnabled(s.voice);
  setVoiceRate(VOICE_RATE[s.voiceSpeed ?? 'normal'] ?? VOICE_RATE.normal);
}

export interface TrainerState {
  profile: TrainerProfile | null;
  regimen: Regimen | null;
}

const EMPTY_TRAINER: TrainerState = { profile: null, regimen: null };

/** Everything one player has on this device. */
async function readPlayer(id: string) {
  const [p, s, a, st, tr] = await Promise.all([
    loadJSON<ProgressState>(scopedKey(KEYS.progress, id), EMPTY_PROGRESS),
    loadJSON<SetupPrefs>(scopedKey(KEYS.setup, id), DEFAULT_SETUP),
    loadJSON<SessionPlan | null>(scopedKey(KEYS.activePlan, id), null),
    loadJSON<Settings>(scopedKey(KEYS.settings, id), DEFAULT_SETTINGS),
    loadJSON<TrainerState>(scopedKey(KEYS.trainer, id), EMPTY_TRAINER),
  ]);
  return {
    progress: { ...EMPTY_PROGRESS, ...p },
    setup: { ...DEFAULT_SETUP, ...s },
    // Drop stale plans that reference drills removed in an update.
    plan: a && a.blocks.every((b) => DRILL_MAP[b.drillId]) ? a : null,
    settings: { ...DEFAULT_SETTINGS, ...st },
    trainer: { ...EMPTY_TRAINER, ...tr },
  };
}
type Player = Awaited<ReturnType<typeof readPlayer>>;

const START: Profiles = { active: MAIN, list: [{ id: MAIN, me: EMPTY_CARD }] };

/** Everything that syncs to the cloud. */
export interface SyncedData {
  progress: ProgressState;
  setup: SetupPrefs;
  settings: Settings;
  trainer: TrainerState;
}

export interface CompletedSessionInput {
  plan: SessionPlan;
  seconds: number;
  reps: number;
  drillIds: string[];
  /** Touches the camera saw. */
  ball?: BallStats;
}

interface AppState {
  ready: boolean;
  /** Everyone who plays on this device, and who is playing now. */
  profiles: Profiles;
  /** The player who is playing now. */
  me: PlayerCard;
  setMe: (patch: Partial<PlayerCard>) => void;
  openProfile: (id: string) => Promise<void>;
  /** Adds a player and switches to them. `uid`: the account they belong to. */
  addProfile: (me: PlayerCard, uid?: string) => Promise<void>;
  /** Deletes a player and their training from this device. Videos stay. The last player can't be deleted. */
  deleteProfile: (id: string) => Promise<void>;
  /** Which account a player is backed up to. */
  linkAccount: (id: string, uid: string | undefined) => void;
  resetSettings: () => void;
  progress: ProgressState;
  setup: SetupPrefs;
  activePlan: SessionPlan | null;
  settings: Settings;
  setSettings: (patch: Partial<Settings>) => void;
  setSetup: (s: SetupPrefs) => void;
  startPlan: (p: SessionPlan) => void;
  clearPlan: () => void;
  toggleFavorite: (drillId: string) => void;
  completeChallenge: (challengeId: string) => void;
  logSession: (input: CompletedSessionInput) => SessionLog;
  resetProgress: () => void;
  trainer: TrainerState;
  /** Save quiz answers. First time (or newProgram) builds a fresh program. */
  saveAssessment: (a: Assessment, name: string | undefined, newProgram: boolean) => void;
  /** Save a position and body, and fit the running program to them. */
  fitProgram: (fit: Fit) => void;
  /** Make the current program longer or shorter, keeping finished days. */
  changeProgramLength: (weeks: number) => void;
  /** Save skill test scores against the current program week. */
  saveTests: (scores: { testId: string; value: number }[]) => void;
  resetTrainer: () => void;
  logFormCheck: (log: FormCheckLog) => void;
  /** Bumps on every change to synced data (cloud sync watches it). */
  dataVersion: number;
  /** Null when `profile` isn't the one playing any more. */
  exportData: (profile?: string) => SyncedData | null;
  /** `profile`: whose data it is. Nothing happens when someone else is playing by now. */
  importData: (d: SyncedData, profile: string) => boolean;
}

const Ctx = createContext<AppState | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [progress, setProgress] = useState<ProgressState>(EMPTY_PROGRESS);
  const [setup, setSetupState] = useState<SetupPrefs>(DEFAULT_SETUP);
  const [activePlan, setActivePlan] = useState<SessionPlan | null>(null);
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const [trainer, setTrainer] = useState<TrainerState>(EMPTY_TRAINER);
  const trainerRef = useRef(trainer);
  trainerRef.current = trainer;
  const setupRef = useRef(setup);
  setupRef.current = setup;
  const height = settings.body?.heightCm;
  useEffect(() => setPlayerHeight(height && height / 100), [height]);
  const [profiles, setProfiles] = useState<Profiles>(START);
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;
  /** Saves something for whoever is playing. */
  const save = useCallback((key: string, value: unknown) => void saveJSON(scopedKey(key, profilesRef.current.active), value), []);
  const [dataVersion, setDataVersion] = useState(0);
  const bump = useCallback(() => setDataVersion((v) => v + 1), []);

  const changeProfiles = useCallback((next: Profiles, keep = true) => {
    profilesRef.current = next;
    setProfiles(next);
    setCurrentProfile(next.active, next.list.map((p) => p.id));
    if (keep) void saveJSON(KEYS.profiles, next);
  }, []);

  /** Puts one player's data on screen. Must run together with making them the active one, or it gets saved for the wrong player. */
  const show = useCallback((d: Player) => {
    progressRef.current = d.progress;
    setProgress(d.progress);
    setupRef.current = d.setup;
    setSetupState(d.setup);
    settingsRef.current = d.settings;
    setSettingsState(d.settings);
    applySettings(d.settings);
    trainerRef.current = d.trainer;
    setTrainer(d.trainer);
    setActivePlan(d.plan);
  }, []);

  const [host, setHost] = useState<ReturnType<typeof readHost>>({});
  useEffect(() => {
    let alive = true;
    (async () => {
      const from = Platform.OS === 'web' ? readHost(window.location.search) : {};
      // Inside the Android app: videos belong to whoever is playing there.
      if (from.players) setCurrentProfile(from.players[0], from.players, true);
      const saved = readProfiles(await loadJSON<unknown>(KEYS.profiles, null));
      const d = await readPlayer(saved.active);
      if (!alive) return;
      setHost(from);
      changeProfiles(saved, false);
      show(d);
      void openVideoConsent(saved.active);
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, [changeProfiles, show]);

  // Another tab of the website added or deleted a player. Saving this tab's old list would undo that.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEYS.profiles || !e.newValue) return;
      const next = readProfiles(JSON.parse(e.newValue));
      const { active } = profilesRef.current;
      if (next.list.some((p) => p.id === active)) changeProfiles({ ...next, active }, false);
      else window.location.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [changeProfiles]);

  const opening = useRef(0);
  const openProfile = useCallback(
    async (id: string) => {
      const turn = ++opening.current;
      if (id === profilesRef.current.active) return;
      const d = await readPlayer(id);
      if (turn !== opening.current || !profilesRef.current.list.some((p) => p.id === id)) return;
      stopVoice();
      changeProfiles({ ...profilesRef.current, active: id });
      show(d);
      bump();
      await openVideoConsent(id);
    },
    [changeProfiles, show, bump],
  );

  const addProfile = useCallback(
    async (card: PlayerCard, account?: string) => {
      const id = uid('player');
      // A new player starts fresh, but the app shouldn't suddenly look different.
      await saveJSON(scopedKey(KEYS.settings, id), { ...DEFAULT_SETTINGS, look: settingsRef.current.look, me: card });
      const { active, list } = profilesRef.current;
      changeProfiles({ active, list: [...list, { id, me: card, ...(account ? { uid: account } : {}) }] });
      await openProfile(id);
    },
    [changeProfiles, openProfile],
  );

  const deleteProfile = useCallback(
    async (id: string) => {
      const others = profilesRef.current.list.filter((p) => p.id !== id);
      if (!others.length) return;
      if (profilesRef.current.active === id) await openProfile(others[0].id);
      const { active, list } = profilesRef.current;
      if (active === id) return;
      changeProfiles({ active, list: list.filter((p) => p.id !== id) });
      await Promise.all(PLAYER_KEYS.map((k) => removeKey(scopedKey(k, id))));
    },
    [changeProfiles, openProfile],
  );

  const linkAccount = useCallback(
    (id: string, account: string | undefined) => {
      const { active, list } = profilesRef.current;
      changeProfiles({ active, list: list.map(({ uid: was, ...p }) => (p.id === id ? { ...p, ...(account ? { uid: account } : {}) } : { ...p, ...(was ? { uid: was } : {}) })) });
    },
    [changeProfiles],
  );

  const coachName = trainer.profile?.name;
  const me = useMemo(() => readCard(settings.me ?? { name: coachName }), [settings.me, coachName]);
  // The list keeps a copy, to show everyone without loading all their data.
  useEffect(() => {
    if (!ready) return;
    const { active, list } = profilesRef.current;
    const mine = list.find((p) => p.id === active);
    if (mine && JSON.stringify(mine.me) !== JSON.stringify(me)) changeProfiles({ active, list: list.map((p) => (p.id === active ? { ...p, me } : p)) });
  }, [ready, me, changeProfiles]);

  const painted = useLook();
  const deviceIsLight = useColorScheme() === 'light';
  const look = useMemo(() => host.look ?? readLook(settings.look), [host, settings.look]);
  useLayoutEffect(() => {
    if (ready) setLook(look, deviceIsLight);
  }, [ready, look, deviceIsLight]);

  const commitProgress = useCallback(
    (next: ProgressState) => {
      progressRef.current = next;
      setProgress(next);
      save(KEYS.progress, next);
      bump();
    },
    [bump, save],
  );

  const commitTrainer = useCallback(
    (next: TrainerState) => {
      trainerRef.current = next;
      setTrainer(next);
      save(KEYS.trainer, next);
      bump();
    },
    [bump, save],
  );

  const setSettings = useCallback((patch: Partial<Settings>) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettingsState(next);
    applySettings(next);
    save(KEYS.settings, next);
    bump();
  }, [bump, save]);

  const meRef = useRef(me);
  meRef.current = me;
  const setMe = useCallback((patch: Partial<PlayerCard>) => setSettings({ me: readCard({ ...meRef.current, ...patch }) }), [setSettings]);
  /** Everything back to how it came, except who the player is. */
  const resetSettings = useCallback(() => setSettings({ ...DEFAULT_SETTINGS, seenIntro: true }), [setSettings]);

  const setSetup = useCallback(
    (s: SetupPrefs) => {
      setupRef.current = s;
      setSetupState(s);
      save(KEYS.setup, s);
      bump();
    },
    [bump, save],
  );

  const startPlan = useCallback((p: SessionPlan) => {
    setActivePlan(p);
    save(KEYS.activePlan, p);
  }, [save]);

  const clearPlan = useCallback(() => {
    setActivePlan(null);
    save(KEYS.activePlan, null);
  }, [save]);

  const toggleFavorite = useCallback(
    (drillId: string) => {
      const p = progressRef.current;
      const favorites = p.favorites.includes(drillId) ? p.favorites.filter((f) => f !== drillId) : [...p.favorites, drillId];
      commitProgress({ ...p, favorites });
    },
    [commitProgress],
  );

  const completeChallenge = useCallback(
    (challengeId: string) => {
      const p = progressRef.current;
      if (p.completedChallenges.includes(challengeId)) return;
      commitProgress({ ...p, completedChallenges: [...p.completedChallenges, challengeId] });
    },
    [commitProgress],
  );

  const logSession = useCallback(
    ({ plan, seconds, reps, drillIds, ball }: CompletedSessionInput): SessionLog => {
      const p = progressRef.current;
      const date = localDate();
      const streakAfter = computeStreaks([...p.sessions, { date } as SessionLog], date).current;
      const categories = [...new Set(drillIds.map((id) => DRILL_MAP[id]?.category).filter(Boolean))] as CategoryId[];
      const eq = plan.equipment ?? [];
      const log: SessionLog = {
        id: uid('log'),
        date,
        finishedAt: Date.now(),
        seconds,
        reps,
        drillIds,
        categories,
        xp: sessionXp(seconds, drillIds, reps, streakAfter),
        usedSoftBall: eq.includes('soft') && !eq.includes('ball'),
        usedWall: drillIds.some((id) => DRILL_MAP[id]?.needs.wall),
        ...(ball && ball.touches > 0 ? { ball } : {}),
      };
      commitProgress({ ...p, sessions: [...p.sessions, log] });
      // Tick off the trainer program day this session belonged to.
      const t = trainerRef.current;
      if (plan.regimenDayId && t.regimen) {
        commitTrainer({
          ...t,
          regimen: { ...t.regimen, days: t.regimen.days.map((d) => (d.id === plan.regimenDayId ? { ...d, completedAt: d.completedAt ?? Date.now() } : d)) },
        });
      }
      return log;
    },
    [commitProgress, commitTrainer],
  );

  const resetProgress = useCallback(() => commitProgress(EMPTY_PROGRESS), [commitProgress]);

  const saveAssessment = useCallback(
    (a: Assessment, name: string | undefined, newProgram: boolean) => {
      const t = trainerRef.current;
      const profile: TrainerProfile = { ...t.profile, name: name?.trim() || t.profile?.name, assessments: [...(t.profile?.assessments ?? []), a] };
      const regimen = newProgram || !t.regimen ? generateRegimen(a, profile.name) : sameFit(t.regimen.assessment, a) ? t.regimen : refitRegimen(t.regimen, a, a, profile.name);
      commitTrainer({ profile, regimen });
      setMe({ ...(name?.trim() && !meRef.current.name ? { name } : {}), role: a.role, position: a.position });
      // Align Quick Setup with the user's usual space and kit.
      setSetup({ ...setupRef.current, space: a.space, equipment: a.equipment, minutes: a.minutes, focus: a.goals });
    },
    [commitTrainer, setSetup, setMe],
  );

  const fitProgram = useCallback(
    (fit: Fit) => {
      const t = trainerRef.current;
      setSettings({ body: fit.body, me: readCard({ ...meRef.current, role: fit.role, position: roleInfo(fit.role)?.group ?? fit.position ?? meRef.current.position }) });
      const latest = t.profile?.assessments[t.profile.assessments.length - 1];
      if (t.regimen && latest) commitTrainer({ ...t, regimen: refitRegimen(t.regimen, latest, fit, t.profile?.name) });
    },
    [commitTrainer, setSettings],
  );

  const changeProgramLength = useCallback(
    (weeks: number) => {
      const t = trainerRef.current;
      const latest = t.profile?.assessments[t.profile.assessments.length - 1];
      if (t.regimen && latest) commitTrainer({ ...t, regimen: resizeRegimen(t.regimen, weeks, latest) });
    },
    [commitTrainer],
  );

  const saveTests = useCallback(
    (scores: { testId: string; value: number }[]) => {
      const t = trainerRef.current;
      if (!t.regimen || !t.profile || scores.length === 0) return;
      const at = { takenAt: Date.now(), regimenId: t.regimen.id, week: currentWeek(t.regimen) };
      commitTrainer({ ...t, profile: { ...t.profile, tests: [...(t.profile.tests ?? []), ...scores.map((s) => ({ id: uid('test'), ...s, ...at }))] } });
    },
    [commitTrainer],
  );

  const resetTrainer = useCallback(() => commitTrainer(EMPTY_TRAINER), [commitTrainer]);

  const logFormCheck = useCallback(
    (log: FormCheckLog) => {
      const p = progressRef.current;
      commitProgress({ ...p, formChecks: [...(p.formChecks ?? []), log] });
      const t = trainerRef.current;
      if (log.regimenDayId && t.regimen) {
        commitTrainer({
          ...t,
          regimen: { ...t.regimen, days: t.regimen.days.map((d) => (d.id === log.regimenDayId ? { ...d, cameraDoneAt: d.cameraDoneAt ?? log.finishedAt } : d)) },
        });
      }
    },
    [commitProgress, commitTrainer],
  );

  const exportData = useCallback(
    (profile?: string): SyncedData | null =>
      profile !== undefined && profilesRef.current.active !== profile
        ? null
        : { progress: progressRef.current, setup: setupRef.current, settings: settingsRef.current, trainer: trainerRef.current },
    [],
  );

  /** Replace local data (after a cloud merge) without bumping dataVersion back to the cloud. */
  const importData = useCallback((d: SyncedData, profile: string) => {
    if (profilesRef.current.active !== profile) return false;
    progressRef.current = d.progress;
    setProgress(d.progress);
    save(KEYS.progress, d.progress);
    setupRef.current = d.setup;
    setSetupState(d.setup);
    save(KEYS.setup, d.setup);
    const st = { ...settingsRef.current, ...d.settings };
    settingsRef.current = st;
    setSettingsState(st);
    applySettings(st);
    save(KEYS.settings, st);
    trainerRef.current = d.trainer;
    setTrainer(d.trainer);
    save(KEYS.trainer, d.trainer);
    return true;
  }, [save]);

  const value = useMemo<AppState>(
    () => ({
      ready, progress, setup, activePlan, settings, setSettings, setSetup, startPlan, clearPlan, toggleFavorite, completeChallenge, logSession, resetProgress,
      trainer, saveAssessment, fitProgram, changeProgramLength, saveTests, resetTrainer, logFormCheck, dataVersion, exportData, importData,
      profiles, me, setMe, openProfile, addProfile, deleteProfile, linkAccount, resetSettings,
    }),
    // `painted` isn't in the value, but everything that draws with COLORS has to draw again when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      ready, progress, setup, activePlan, settings, setSettings, setSetup, startPlan, clearPlan, toggleFavorite, completeChallenge, logSession, resetProgress,
      trainer, saveAssessment, fitProgram, changeProgramLength, saveTests, resetTrainer, logFormCheck, dataVersion, exportData, importData,
      profiles, me, setMe, openProfile, addProfile, deleteProfile, linkAccount, resetSettings, painted,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppState(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppState must be used inside <AppStateProvider>');
  return v;
}

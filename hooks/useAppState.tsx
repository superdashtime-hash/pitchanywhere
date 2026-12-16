import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { BallStats } from '@/lib/ball/touches';
import { DRILL_MAP } from '@/data/drills';
import { computeStreaks, EMPTY_PROGRESS, localDate, sessionXp } from '@/lib/progress';
import { uid } from '@/lib/random';
import { KEYS, loadJSON, saveJSON } from '@/lib/storage';
import { setSoundEnabled } from '@/lib/feedback';
import { setVoiceEnabled } from '@/lib/voice';
import { currentWeek } from '@/lib/improvement';
import { setPlayerHeight } from '@/lib/pose/player';
import { generateRegimen, resizeRegimen } from '@/lib/trainer';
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
}

const DEFAULT_SETUP: SetupPrefs = { space: 'living', equipment: ['soft', 'markers'], minutes: 15, focus: [], challenge: 'balanced' };
const DEFAULT_SETTINGS: Settings = { sound: true, voice: false, seenIntro: false, camera: true, tvCamera: true, tvRelay: false };

export interface TrainerState {
  profile: TrainerProfile | null;
  regimen: Regimen | null;
}

const EMPTY_TRAINER: TrainerState = { profile: null, regimen: null };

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
  /** Make the current program longer or shorter, keeping finished days. */
  changeProgramLength: (weeks: number) => void;
  /** Save skill test scores against the current program week. */
  saveTests: (scores: { testId: string; value: number }[]) => void;
  resetTrainer: () => void;
  logFormCheck: (log: FormCheckLog) => void;
  /** Bumps on every change to synced data (cloud sync watches it). */
  dataVersion: number;
  exportData: () => SyncedData;
  importData: (d: SyncedData) => void;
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
  const [dataVersion, setDataVersion] = useState(0);
  const bump = useCallback(() => setDataVersion((v) => v + 1), []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [p, s, a, st, tr] = await Promise.all([
        loadJSON<ProgressState>(KEYS.progress, EMPTY_PROGRESS),
        loadJSON<SetupPrefs>(KEYS.setup, DEFAULT_SETUP),
        loadJSON<SessionPlan | null>(KEYS.activePlan, null),
        loadJSON<Settings>(KEYS.settings, DEFAULT_SETTINGS),
        loadJSON<TrainerState>(KEYS.trainer, EMPTY_TRAINER),
      ]);
      if (!alive) return;
      const merged = { ...DEFAULT_SETTINGS, ...st };
      setSettingsState(merged);
      setSoundEnabled(merged.sound);
      setVoiceEnabled(merged.voice);
      setProgress({ ...EMPTY_PROGRESS, ...p });
      setSetupState({ ...DEFAULT_SETUP, ...s });
      setTrainer({ ...EMPTY_TRAINER, ...tr });
      // Drop stale plans that reference drills removed in an update.
      setActivePlan(a && a.blocks.every((b) => DRILL_MAP[b.drillId]) ? a : null);
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const commitProgress = useCallback(
    (next: ProgressState) => {
      progressRef.current = next;
      setProgress(next);
      void saveJSON(KEYS.progress, next);
      bump();
    },
    [bump],
  );

  const commitTrainer = useCallback(
    (next: TrainerState) => {
      trainerRef.current = next;
      setTrainer(next);
      void saveJSON(KEYS.trainer, next);
      bump();
    },
    [bump],
  );

  const setSettings = useCallback((patch: Partial<Settings>) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettingsState(next);
    setSoundEnabled(next.sound);
    setVoiceEnabled(next.voice);
    void saveJSON(KEYS.settings, next);
    bump();
  }, [bump]);

  const setSetup = useCallback(
    (s: SetupPrefs) => {
      setupRef.current = s;
      setSetupState(s);
      void saveJSON(KEYS.setup, s);
      bump();
    },
    [bump],
  );

  const startPlan = useCallback((p: SessionPlan) => {
    setActivePlan(p);
    void saveJSON(KEYS.activePlan, p);
  }, []);

  const clearPlan = useCallback(() => {
    setActivePlan(null);
    void saveJSON(KEYS.activePlan, null);
  }, []);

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
      const regimen = newProgram || !t.regimen ? generateRegimen(a, profile.name) : t.regimen;
      commitTrainer({ profile, regimen });
      // Align Quick Setup with the user's usual space and kit.
      setSetup({ ...setupRef.current, space: a.space, equipment: a.equipment, minutes: a.minutes, focus: a.goals });
    },
    [commitTrainer, setSetup],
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
    (): SyncedData => ({ progress: progressRef.current, setup: setupRef.current, settings: settingsRef.current, trainer: trainerRef.current }),
    [],
  );

  /** Replace local data (after a cloud merge) without bumping dataVersion back to the cloud. */
  const importData = useCallback((d: SyncedData) => {
    progressRef.current = d.progress;
    setProgress(d.progress);
    void saveJSON(KEYS.progress, d.progress);
    setupRef.current = d.setup;
    setSetupState(d.setup);
    void saveJSON(KEYS.setup, d.setup);
    const st = { ...settingsRef.current, ...d.settings };
    settingsRef.current = st;
    setSettingsState(st);
    setSoundEnabled(st.sound);
    setVoiceEnabled(st.voice);
    void saveJSON(KEYS.settings, st);
    trainerRef.current = d.trainer;
    setTrainer(d.trainer);
    void saveJSON(KEYS.trainer, d.trainer);
  }, []);

  const value = useMemo<AppState>(
    () => ({
      ready, progress, setup, activePlan, settings, setSettings, setSetup, startPlan, clearPlan, toggleFavorite, completeChallenge, logSession, resetProgress,
      trainer, saveAssessment, changeProgramLength, saveTests, resetTrainer, logFormCheck, dataVersion, exportData, importData,
    }),
    [
      ready, progress, setup, activePlan, settings, setSettings, setSetup, startPlan, clearPlan, toggleFavorite, completeChallenge, logSession, resetProgress,
      trainer, saveAssessment, changeProgramLength, saveTests, resetTrainer, logFormCheck, dataVersion, exportData, importData,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppState(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppState must be used inside <AppStateProvider>');
  return v;
}

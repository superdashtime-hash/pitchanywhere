import type { Difficulty } from '@/lib/types';

export interface Tier {
  id: 'beginner' | 'street' | 'sunday' | 'academy';
  name: string;
  tagline: string;
  icon: string;
  minXp: number;
  minSessions: number;
  /** Highest drill difficulty the session generator will serve at this tier. */
  maxDifficulty: Difficulty;
  challenges: Challenge[];
}

export interface Challenge {
  id: string;
  title: string;
  detail: string;
  xp: number;
}

export const TIERS: Tier[] = [
  {
    id: 'beginner',
    name: 'Beginner',
    tagline: 'Socks in the hallway. Everyone starts here.',
    icon: 'footsteps-outline',
    minXp: 0,
    minSessions: 0,
    maxDifficulty: 'Intermediate',
    challenges: [
      { id: 'c-sock-10', title: 'Sock Keepy-Uppy ×10', detail: 'Juggle rolled-up socks 10 times without them touching the floor.', xp: 40 },
      { id: 'c-toe-100', title: '100 Toe Taps', detail: 'Complete 100 alternating toe taps in under 60 seconds.', xp: 40 },
      { id: 'c-wall-20', title: 'Wall 20', detail: '20 consecutive two-touch wall passes without a miss.', xp: 50 },
    ],
  },
  {
    id: 'street',
    name: 'Street Baller',
    tagline: 'Driveway wizard. The curb is your teammate.',
    icon: 'basketball-outline',
    minXp: 300,
    minSessions: 3,
    maxDifficulty: 'Advanced',
    challenges: [
      { id: 'c-tennis-15', title: 'Tennis Ball Juggle ×15', detail: 'Juggle a tennis ball 15 times, any surface.', xp: 75 },
      { id: 'c-slalom-weak', title: 'Weak-Foot Slalom', detail: 'Complete the Bottle Slalom 3 times using only your weak foot without hitting a bottle.', xp: 75 },
      { id: 'c-shoe-gate-10', title: 'Shrinking Gate', detail: 'Pass through a shoe gate one ball-width wider than the ball 10 times in a row.', xp: 90 },
    ],
  },
  {
    id: 'sunday',
    name: 'Sunday League',
    tagline: 'Match-ready. You train when it rains.',
    icon: 'shirt-outline',
    minXp: 1000,
    minSessions: 10,
    maxDifficulty: 'Advanced',
    challenges: [
      { id: 'c-paper-volley', title: 'Paper Ball Volley', detail: 'Volley a balled-up paper ball into a laundry basket from 3 m, 5 times.', xp: 120 },
      { id: 'c-curb-50', title: 'Curb 50', detail: '50 one-touch weak-foot curb passes without losing the ball.', xp: 140 },
      { id: 'c-bottles-3', title: 'Clean Sweep', detail: 'Knock down 3 bottles in 3 shots from 6 m.', xp: 120 },
    ],
  },
  {
    id: 'academy',
    name: 'Academy Pro',
    tagline: 'Anything is a ball. Anywhere is a pitch.',
    icon: 'trophy-outline',
    minXp: 2500,
    minSessions: 25,
    maxDifficulty: 'Advanced',
    challenges: [
      { id: 'c-tennis-50', title: 'Tennis Ball 50', detail: 'Juggle a tennis ball 50 times using both feet.', xp: 200 },
      { id: 'c-sock-around', title: 'Sock Around the World', detail: 'Land an “around the world” with rolled-up socks.', xp: 200 },
      { id: 'c-blind-wall', title: 'Eyes-Up Wall 30', detail: '30 two-touch wall passes without looking at the ball.', xp: 220 },
    ],
  },
];

export interface BadgeDef {
  id: string;
  name: string;
  detail: string;
  icon: string;
}

export const BADGES: BadgeDef[] = [
  { id: 'first-session', name: 'First Whistle', detail: 'Complete your first session.', icon: 'flag' },
  { id: 'streak-3', name: 'Hat-Trick Habit', detail: 'Train 3 days in a row.', icon: 'flame' },
  { id: 'streak-7', name: 'Week Warrior', detail: 'Train 7 days in a row.', icon: 'bonfire' },
  { id: 'minutes-60', name: 'Full Hour', detail: 'Train 60 total minutes.', icon: 'time' },
  { id: 'minutes-300', name: 'Five-Hour Engine', detail: 'Train 300 total minutes.', icon: 'speedometer' },
  { id: 'reps-250', name: 'Rep Machine', detail: 'Log 250 reps.', icon: 'repeat' },
  { id: 'sock-wizard', name: 'Sock Wizard', detail: 'Finish a session with a makeshift ball.', icon: 'sparkles' },
  { id: 'wall-master', name: 'Wall Whisperer', detail: 'Finish 5 sessions that use a wall.', icon: 'albums' },
  { id: 'all-rounder', name: 'All-Rounder', detail: 'Train every drill category at least once.', icon: 'apps' },
  { id: 'challenger', name: 'Challenger', detail: 'Complete 3 makeshift challenges.', icon: 'ribbon' },
];

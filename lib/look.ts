/** How the app looks: the colours of each theme and the player's choices. Pure, so it can be tested. */

export type ThemeId = 'night' | 'black' | 'stadium' | 'light' | 'auto';
export type AccentId = 'green' | 'lime' | 'teal' | 'blue' | 'purple' | 'pink' | 'red' | 'orange' | 'gold';
export type TextSize = 'small' | 'normal' | 'large' | 'huge';

export interface Look {
  theme: ThemeId;
  accent: AccentId;
  text: TextSize;
  /** False: no sliding, popping and pulsing. */
  motion: boolean;
}

export const DEFAULT_LOOK: Look = { theme: 'night', accent: 'green', text: 'normal', motion: true };

export interface Palette {
  pitch: string;
  pitchDark: string;
  pitchLight: string;
  /** Page background, and what is written on the accent colour. */
  ink: string;
  card: string;
  line: string;
  soft: string;
  /** Main text. Dark in the light theme. */
  white: string;
  amber: string;
  rose: string;
  sky: string;
}

type Base = Omit<Palette, 'pitch' | 'pitchDark' | 'pitchLight'> & { slate200: string; slate300: string; sky300: string };

const NIGHT: Base = {
  ink: '#0F172A', card: '#1E293B', line: '#334155', soft: '#94A3B8', white: '#F8FAFC', slate200: '#E2E8F0', slate300: '#CBD5E1',
  amber: '#F59E0B', rose: '#F43F5E', sky: '#38BDF8', sky300: '#7DD3FC',
};

const BASES: Record<Exclude<ThemeId, 'auto'>, Base> = {
  night: NIGHT,
  black: { ...NIGHT, ink: '#000000', card: '#14161A', line: '#30343C', soft: '#9CA3AF' },
  stadium: { ...NIGHT, ink: '#07211B', card: '#0E3129', line: '#1F5145', soft: '#93B8AC' },
  light: {
    ink: '#F4F7FB', card: '#FFFFFF', line: '#CBD5E1', soft: '#4B5B72', white: '#0F172A', slate200: '#1E293B', slate300: '#334155',
    amber: '#A34A06', rose: '#BE123C', sky: '#0369A1', sky300: '#0369A1',
  },
};

export const THEMES: { id: ThemeId; label: string; detail: string }[] = [
  { id: 'night', label: 'Night', detail: 'Dark blue' },
  { id: 'black', label: 'Black', detail: 'Pure black' },
  { id: 'stadium', label: 'Stadium', detail: 'Deep green' },
  { id: 'light', label: 'Light', detail: 'Best in the sun' },
  { id: 'auto', label: 'Automatic', detail: 'Like your device' },
];

/** `bright` goes on dark themes, `deep` on the light one. */
export const ACCENTS: { id: AccentId; label: string; bright: string; deep: string }[] = [
  { id: 'green', label: 'Green', bright: '#10B981', deep: '#047857' },
  { id: 'lime', label: 'Lime', bright: '#A3E635', deep: '#3F6212' },
  { id: 'teal', label: 'Teal', bright: '#22D3EE', deep: '#0E7490' },
  { id: 'blue', label: 'Blue', bright: '#60A5FA', deep: '#1D4ED8' },
  { id: 'purple', label: 'Purple', bright: '#A78BFA', deep: '#6D28D9' },
  { id: 'pink', label: 'Pink', bright: '#F472B6', deep: '#BE185D' },
  { id: 'red', label: 'Red', bright: '#F87171', deep: '#B91C1C' },
  { id: 'orange', label: 'Orange', bright: '#FB923C', deep: '#B03A0A' },
  { id: 'gold', label: 'Gold', bright: '#FACC15', deep: '#854D0E' },
];

export const TEXT_SIZES: { id: TextSize; label: string; scale: number }[] = [
  { id: 'small', label: 'Small', scale: 0.92 },
  { id: 'normal', label: 'Normal', scale: 1 },
  { id: 'large', label: 'Large', scale: 1.12 },
  { id: 'huge', label: 'Largest', scale: 1.25 },
];

export const textScale = (text: TextSize | undefined) => TEXT_SIZES.find((t) => t.id === text)?.scale ?? 1;

/** Saved or synced choices, with anything unknown replaced by the default. */
export function readLook(raw: unknown): Look {
  const x = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof Look, unknown>>;
  return {
    theme: THEMES.find((t) => t.id === x.theme)?.id ?? DEFAULT_LOOK.theme,
    accent: ACCENTS.find((a) => a.id === x.accent)?.id ?? DEFAULT_LOOK.accent,
    text: TEXT_SIZES.find((t) => t.id === x.text)?.id ?? DEFAULT_LOOK.text,
    motion: x.motion !== false,
  };
}

const parts = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

/** `share` of `b` mixed into `a`. */
export function mix(a: string, b: string, share: number): string {
  const y = parts(b);
  return `#${parts(a)
    .map((v, i) =>
      Math.round(v + (y[i] - v) * share)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`.toUpperCase();
}

/** How well `a` can be read on `b`: 1 is not at all, 4.5 is fine for small text. */
export function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, bl] = parts(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

export interface Painted {
  colors: Palette;
  /** For the CSS variables behind the Tailwind colours (tailwind.config.js), as "r g b". */
  vars: Record<`--${string}`, string>;
  light: boolean;
}

export function paint(look: Pick<Look, 'theme' | 'accent'>, deviceIsLight = false): Painted {
  const id = look.theme === 'auto' ? (deviceIsLight ? 'light' : 'night') : look.theme;
  const light = id === 'light';
  const { slate200, slate300, sky300, ...base } = BASES[id];
  const accent = ACCENTS.find((a) => a.id === look.accent) ?? ACCENTS[0];
  const pitch = light ? accent.deep : accent.bright;
  const rgb = (hex: string) => parts(hex).join(' ');
  return {
    light,
    colors: { ...base, pitch, pitchDark: mix(pitch, '#000000', 0.25), pitchLight: mix(pitch, '#FFFFFF', 0.25) },
    vars: {
      '--pitch': rgb(pitch),
      '--ink': rgb(base.ink),
      '--card': rgb(base.card),
      '--line': rgb(base.line),
      '--soft': rgb(base.soft),
      '--white': rgb(base.white),
      '--amber': rgb(base.amber),
      '--rose': rgb(base.rose),
      '--slate-200': rgb(slate200),
      '--slate-300': rgb(slate300),
      '--sky-300': rgb(sky300),
      '--sky-500': rgb(base.sky),
    },
  };
}

/** The bright colours of drills, skills and levels, and what they become on a light background. */
const DEEP: Record<string, string> = { '#10B981': '#047857', '#38BDF8': '#0369A1', '#A78BFA': '#6D28D9', '#F59E0B': '#A34A06', '#F43F5E': '#BE123C', '#94A3B8': '#4B5B72' };
export const deepen = (hex: string) => DEEP[hex.toUpperCase()] ?? hex;

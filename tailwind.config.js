/** Colours come from CSS variables, so the player can change them (lib/look.ts sets them, global.css has the defaults). */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        pitch: { DEFAULT: v('pitch') },
        ink: { DEFAULT: v('ink'), card: v('card'), line: v('line'), soft: v('soft') },
        // The main text colour. Dark in the light theme.
        white: v('white'),
        slate: { 200: v('slate-200'), 300: v('slate-300') },
        sky: { 300: v('sky-300'), 500: v('sky-500') },
        amber: { DEFAULT: v('amber') },
        rose: { DEFAULT: v('rose') },
      },
    },
  },
  plugins: [],
};

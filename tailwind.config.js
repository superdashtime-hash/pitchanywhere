/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        pitch: { DEFAULT: '#10B981', dark: '#059669', light: '#34D399', muted: '#064E3B' },
        ink: { DEFAULT: '#0F172A', card: '#1E293B', line: '#334155', soft: '#94A3B8' },
        amber: { DEFAULT: '#F59E0B' },
        rose: { DEFAULT: '#F43F5E' },
      },
    },
  },
  plugins: [],
};

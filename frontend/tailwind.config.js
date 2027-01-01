/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        jarvis: {
          bg: '#030712',
          navy: '#0a1128',
          panel: '#0f172a',
          border: '#1e293b',
          blue: '#3b82f6',
          cyan: '#06b6d4',
          glow: '#22d3ee',
        },
      },
      boxShadow: {
        cyanGlow: '0 0 25px rgba(6, 182, 212, 0.45)',
        blueGlow: '0 0 30px rgba(59, 130, 246, 0.35)',
      },
      animation: {
        pulseSlow: 'pulse 2.6s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [],
};

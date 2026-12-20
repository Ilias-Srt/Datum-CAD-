/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', '"IBM Plex Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        cad: {
          bg: 'var(--cad-bg)',
          panel: 'var(--cad-panel)',
          surface: 'var(--cad-surface)',
          surfaceHover: 'var(--cad-surface-hover)',
          border: 'var(--cad-border)',
          borderStrong: 'var(--cad-border-strong)',
          text: 'var(--cad-text)',
          textMuted: 'var(--cad-text-muted)',
          textSubtle: 'var(--cad-text-subtle)',
          accent: 'var(--cad-accent)',
          accentSoft: 'var(--cad-accent-soft)',
          hover: 'var(--cad-hover)',
          construction: 'var(--cad-construction)',
          constrained: 'var(--cad-constrained)',
        },
      },
    },
  },
  plugins: [],
};

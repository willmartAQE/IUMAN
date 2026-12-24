/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './src/renderer/index.html',
    './src/renderer/src/**/*.{js,ts,jsx,tsx}'
  ],
  theme: {
    extend: {
      colors: {
        'lg-bg': '#0f0f11',
        'lg-surface': '#1a1a1f',
        'lg-surface2': '#22222a',
        'lg-border': '#2e2e38',
        'lg-text': '#e4e4e8',
        'lg-text-dim': '#8888a0',
        'lg-accent': '#6366f1',
        'lg-accent-hover': '#818cf8',
        'lg-success': '#22c55e',
        'lg-warning': '#f59e0b',
        'lg-error': '#ef4444'
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace']
      }
    }
  },
  plugins: []
}

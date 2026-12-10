/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'sans-serif',
        ],
        mono: [
          'JetBrains Mono',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace',
        ],
      },
      colors: {
        club: {
          bg: '#09090B',
          surface: '#111115',
          elevated: '#18181E',
          border: 'rgba(255, 255, 255, 0.08)',
        },
      },
      boxShadow: {
        bento: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 8px 24px -12px rgba(0,0,0,0.65)',
        'bento-hover': '0 1px 0 0 rgba(255,255,255,0.08) inset, 0 16px 36px -14px rgba(0,0,0,0.8)',
      },
    },
  },
  plugins: [],
};

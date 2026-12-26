/** Palette: terra preta charcoal, terracotta, river indigo, muiraquita jade, parchment. */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        earth: { DEFAULT: '#1C1917', soft: '#292524', line: '#57534E' },
        terracotta: { DEFAULT: '#B45309', light: '#D97706' },
        river: { DEFAULT: '#1E3A5F', light: '#2F5C8F' },
        jade: { DEFAULT: '#10B981', dark: '#047857' },
        parchment: { DEFAULT: '#F3E9D2', dark: '#E2D3B1', ink: '#2A2018' },
      },
      fontFamily: {
        display: ['"Iowan Old Style"', '"Palatino Linotype"', 'Palatino', 'Georgia', 'serif'],
        ui: ['system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

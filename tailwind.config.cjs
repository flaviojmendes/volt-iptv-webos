/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx,js,jsx}'],
  theme: {
    borderRadius: {
      none: '0px',
      DEFAULT: '0px',
      sm: '0px',
      md: '0px',
      lg: '0px',
      xl: '0px',
      full: '0px',
    },
    extend: {
      colors: {
        obsidian: '#0D0D0D',
        panel: '#1A1A1A',
        panelAlt: '#141414',
        volt: '#CCFF00',
        coral: '#FF3366',
        cyan: '#00E5FF',
        paper: '#F4F4F0',
        muted: '#A0A09A',
        ink: '#000000',
        gridline: '#333330',
      },
      fontFamily: {
        display: ['"Archivo Black"', '"Space Grotesk"', 'Impact', '"Arial Black"', 'sans-serif'],
        sans: ['"Space Grotesk"', 'Helvetica', 'Arial', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Space Mono"', '"Courier New"', 'monospace'],
      },
      boxShadow: {
        brutal: '6px 6px 0px #000000',
        'brutal-sm': '4px 4px 0px #000000',
        'brutal-lg': '8px 8px 0px #000000',
        'brutal-volt': '8px 8px 0px #CCFF00',
        'brutal-coral': '6px 6px 0px #FF3366',
        'brutal-cyan': '6px 6px 0px #00E5FF',
        'brutal-paper': '6px 6px 0px #F4F4F0',
      },
    },
  },
  plugins: [],
};

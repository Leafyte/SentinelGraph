/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Comic Relief"', 'sans-serif'],
        sans: ['"Comic Relief"', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['"Comic Relief"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        // Remap dark ink/borders across the entire UI to deep forest teal
        black: '#1f5757',
        canvas: '#f7f9ff',
        surface: '#FFFFFF',
        ink: '#1f5757',
        // Core pastel + neo-mint palette
        periwinkle: '#c2cdff',
        lavender: '#d8c7fa',
        lilac: '#e2cbf6',
        orchid: '#edcbf6',
        blush: '#fce2e8',
        sage: '#d9f4cd',
        mintfoam: '#c2ffe1',
        aqua: '#c2f6ff',
        powder: '#c2dcff',
        tealdeep: '#1f5757',
        neomint: '#5cfbb0',
      },
      boxShadow: {
        brutal: '4px 4px 0px 0px #1f5757',
        'brutal-sm': '2px 2px 0px 0px #1f5757',
        'brutal-lg': '6px 6px 0px 0px #1f5757',
      },
    },
  },
  plugins: [],
}

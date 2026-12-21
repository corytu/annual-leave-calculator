/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // Body text uses each platform's own Traditional Chinese sans-serif
      // (黑體); headings and key numerals use the display serif defined as
      // --font-display in src/index.css. Colors all come from the semantic
      // tokens in src/index.css, so no palette is configured here.
      fontFamily: {
        sans: [
          'system-ui',
          '"PingFang TC"',
          '"Noto Sans TC"',
          '"Microsoft JhengHei"',
          'sans-serif',
          '"Apple Color Emoji"',
          '"Segoe UI Emoji"',
          '"Noto Color Emoji"',
        ],
      },
    },
  },
  plugins: [],
}

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        nepalred: '#DC143C',
        nepalblue: '#003893',
      }
    },
  },
  plugins: [],
}

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './index.html',
    './app.js',
    './seedData.js',
    './src/**/*.js'
  ],
  theme: {
    extend: {
      screens: {
        xs: '360px'
      },
      colors: {
        brand: {
          50: '#f0f9ff',
          100: '#e0f2fe',
          600: '#0284c7',
          700: '#0369a1',
          900: '#0c4a6e'
        }
      }
    }
  },
  plugins: []
};

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    // The browser only talks to Vite, which forwards API calls to Express.
    // This avoids CORS configuration during development.
    proxy: {
      '/api': 'http://127.0.0.1:5000',
    },
  },
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// During dev the React app runs on :5173 and proxies /api to the backend.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
});

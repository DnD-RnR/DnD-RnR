import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The browser code uses no environment variables. Not reading .env keeps local
  // work possible for accounts that must not see production credentials.
  envDir: false,
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:3001' } },
});

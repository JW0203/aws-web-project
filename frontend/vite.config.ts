import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // Only used if VITE_API_BASE_URL is not set — avoids CORS in dev
    },
  },
})

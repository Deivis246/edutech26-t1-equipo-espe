import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const repository = fileURLToPath(new URL('..', import.meta.url))
const backend = process.env.FALLARAIZ_DEV_BACKEND ?? 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [react()],
  envDir: repository,
  server: {
    host: '127.0.0.1',
    port: 5173,
    fs: { allow: [repository] },
    proxy: { '/api': backend, '/health': backend },
  },
})

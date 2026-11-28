import { ServerResponse } from 'node:http'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { ProxyOptions } from 'vite'

const repository = fileURLToPath(new URL('..', import.meta.url))
const backend = process.env.FALLARAIZ_DEV_BACKEND ?? 'http://127.0.0.1:8000'
const backendProxy: ProxyOptions = {
  target: backend,
  changeOrigin: true,
  configure(proxy) {
    proxy.on('error', (_error, _request, response) => {
      if (!(response instanceof ServerResponse) || response.headersSent || response.writableEnded) return
      response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({
        detail: 'El panel no puede conectar con FastAPI. Inicia el backend o arranca todos los servicios con docker compose up --build.',
      }))
    })
  },
}

export default defineConfig({
  plugins: [react()],
  envDir: repository,
  server: {
    host: '127.0.0.1',
    port: 5173,
    fs: { allow: [repository] },
    proxy: { '/api': backendProxy, '/health': backendProxy },
  },
})

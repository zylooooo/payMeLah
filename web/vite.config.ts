/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Local API (docker compose) by default; Playwright points this at the e2e stack.
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:8010' },
    watch: process.env.VITE_POLL ? { usePolling: true, interval: 300 } : undefined, // docker compose web service
    allowedHosts: ['.ngrok-free.app', '.ngrok-free.dev', '.lhr.life'], // real-Telegram tunnels: ngrok or localhost.run
  },
  test: {
    globals: true, // test/expect/vi globals + Testing Library auto-cleanup between tests
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
})

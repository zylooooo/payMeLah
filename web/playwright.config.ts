import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 390, height: 844 },
    baseURL: 'http://localhost:5174',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'mocked', testDir: 'e2e/mocked' },
    { name: 'fullstack', testDir: 'e2e/fullstack', fullyParallel: false },
  ],
  webServer: {
    // Mock mode; /api is intercepted in "mocked" and proxied to the e2e stack in "fullstack".
    command: 'npm run dev:mock -- --port 5174 --strictPort',
    url: 'http://localhost:5174',
    reuseExistingServer: !process.env.CI,
    env: { API_PROXY_TARGET: 'http://localhost:8001' },
  },
})

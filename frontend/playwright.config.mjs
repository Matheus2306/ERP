import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  outputDir: '../.local/browser-results',
  workers: 1,
  use: {
    baseURL: process.env.ERP_URL ?? 'http://127.0.0.1:8080',
    channel: process.env.ERP_BROWSER_CHANNEL ?? (process.env.CI ? undefined : 'chrome'),
    trace: 'retain-on-failure',
  },
})

import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.mjs',
  timeout: 90000,
  retries: 0,
  outputDir: 'data/test-results',
  use: {
    actionTimeout: 8000,
    channel: 'chrome',
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
  webServer: {
    command: 'node dist/server/main.js',
    url: 'http://127.0.0.1:4210',
    env: { DESK_PORT: '4210', ROOM_PORT: '4211', USFLIX_DB: ':memory:' },
    reuseExistingServer: false,
  },
})

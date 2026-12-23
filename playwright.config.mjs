import { defineConfig } from '@playwright/test'
const server = (port) => ({
  command: 'node dist/server/main.js',
  url: 'http://127.0.0.1:' + port,
  env: {
    DESK_PORT: String(port),
    ROOM_PORT: String(port + 1),
    USFLIX_DB: ':memory:',
    // Never this PC's own ngrok key.
    USFLIX_KEY_FILE: 'data/test.key',
    USFLIX_GIFS: 'data/test-gifs',
    USFLIX_SURPRISES: 'data/test-surprises',
  },
  reuseExistingServer: false,
})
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
  // One room per server, so each spec gets its own and they can run side by side.
  workers: 3,
  webServer: [server(4200), server(4210), server(4240), server(4260), server(4280)],
})

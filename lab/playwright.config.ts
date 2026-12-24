import { defineConfig } from '@playwright/test'
// The transfer tests run without the fake camera flags. Allowing capture makes a browser reveal
// local addresses, and that would hide a connection problem.
export default defineConfig({
  testDir: 'tests',
  outputDir: '../data/lab/test-results',
  timeout: 75000,
  // Three browsers use all of a four-core PC, and then the measurements mean nothing.
  workers: 2,
  fullyParallel: true,
  use: { channel: 'chrome', actionTimeout: 10000 },
  projects: [
    { name: 'transfer', testMatch: 'transfer.spec.ts', use: { launchOptions: { args: ['--autoplay-policy=document-user-activation-required'] } } },
    {
      name: 'call',
      testMatch: 'call.spec.ts',
      use: { launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } },
    },
  ],
})

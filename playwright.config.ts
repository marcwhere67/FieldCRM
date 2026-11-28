import { defineConfig, devices } from '@playwright/test'

// E2E config for the offline field-app path (AUDIT-vs-SPEC P2-11 Phase 5 / P3-16).
//
// Runs only when E2E_BASE_URL points at a running instance and E2E_STORAGE_STATE
// points at a saved authed session (the (app) routes redirect to /login without
// one). Locally and in the default CI job it self-skips — nothing to configure,
// nothing flakes. See docs/plans/offline-outbox-plan.md §Phase 5 for setup.
const baseURL = process.env.E2E_BASE_URL

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL,
    storageState: process.env.E2E_STORAGE_STATE || undefined,
    trace: 'on-first-retry',
    // Service workers are irrelevant to the outbox test and add flake.
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
})

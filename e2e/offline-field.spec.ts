import { test, expect } from '@playwright/test'

// Offline field-app happy path (AUDIT-vs-SPEC P2-11 Phase 5; also closes P3-16's
// first e2e path). Proves the full stack the unit/integration tests exercise in
// isolation actually wires together in the browser:
//   submitOrQueue → IndexedDB outbox → SyncProvider drain → server idempotency.
//
// Requires a running instance + a seeded authed session + a job to write against:
//   E2E_BASE_URL       e.g. http://localhost:3000
//   E2E_STORAGE_STATE  path to a Playwright storageState json (a logged-in field user)
//   E2E_JOB_PATH       e.g. /jobs/<uuid> — a job the user can add notes to
// Without E2E_BASE_URL the whole file skips (see playwright.config.ts).

const BASE = process.env.E2E_BASE_URL
const JOB_PATH = process.env.E2E_JOB_PATH ?? ''

test.describe('offline field app', () => {
  test.skip(!BASE || !JOB_PATH, 'set E2E_BASE_URL + E2E_JOB_PATH to run the offline e2e path')

  test('a note added offline is queued optimistically and syncs on reconnect', async ({ page, context }) => {
    await page.goto(JOB_PATH)

    // The sync indicator starts connected.
    const indicator = page.getByRole('button', { name: /Sync status:/ })
    await expect(indicator).toBeVisible()

    // Go offline and add a note.
    await context.setOffline(true)
    const unique = `offline note ${Date.now()}`
    await page.getByPlaceholder('Add a note...').fill(unique)
    await page.getByRole('button', { name: 'Add', exact: true }).click()

    // Optimistic: the note renders immediately with a "Pending sync" affordance,
    // and the indicator flips to Offline with a pending badge.
    await expect(page.getByText(unique)).toBeVisible()
    await expect(page.getByText('Pending sync')).toBeVisible()
    await expect(page.getByRole('button', { name: /Sync status:.*pending/ })).toBeVisible()

    // The queued item is listed in the pending sheet.
    await indicator.click()
    await expect(page.getByText('Working offline')).toBeVisible()
    await page.keyboard.press('Escape')

    // Reconnect → the outbox drains, the pending chip clears, exactly once.
    await context.setOffline(false)
    await expect(page.getByText('Pending sync')).toBeHidden({ timeout: 15_000 })
    await expect(page.getByText(unique)).toHaveCount(1) // no duplicate from replay

    // Indicator returns to a clean, unbadged state.
    await expect(page.getByRole('button', { name: /Sync status: Online/ })).toBeVisible()
  })
})

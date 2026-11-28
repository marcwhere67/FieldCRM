import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  resolve: {
    // Mirror the tsconfig "@/*" -> "src/*" path alias so tests can import it.
    alias: { '@': path.resolve(__dirname, './src') },
  },
  test: {
    // Unit/integration tests live under src. `e2e/` is Playwright's domain and
    // must not be collected by vitest (different runner + API).
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
})

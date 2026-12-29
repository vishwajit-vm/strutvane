/**
 * Vitest config. Server tests run in Node; the hydration test opts into jsdom with a
 * `// @vitest-environment jsdom` comment. The Vite dev/build tests start real Vite servers and
 * builds, so they get longer timeouts.
 */
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 180_000,
    fileParallelism: false,
  },
})

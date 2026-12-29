/**
 * The site's Vite config (one per app, beside the admin's). Its root is the site folder (`app/`
 * here, `resources/site/` in an app), so server-only code (`server/`, `src/server/`) is outside
 * it; `node strut dev` adds strict `fs.allow` limits on top (see test/vite.test.ts). The client
 * build writes a manifest so the server can name the hashed entry and CSS; the SSR build
 * (`--ssr server/entry-server.ts`) is what production imports.
 */
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: join(import.meta.dirname, 'app'),
  // Only VITE_-prefixed keys may reach the browser, and only from the project's .env files.
  envDir: import.meta.dirname,
  envPrefix: 'VITE_',
  plugins: [react()],
  build: {
    manifest: true,
    rollupOptions: { input: join(import.meta.dirname, 'app', 'client.tsx') },
  },
})

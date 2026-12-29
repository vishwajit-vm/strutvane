/**
 * The site's Vite config (one per app, beside the admin's). The client build writes a manifest so
 * the server can name the hashed entry and CSS; the SSR build (`--ssr app/entry-server.ts`) is
 * what production imports. `outDir` is overridden by the tests (they build into .tmp/).
 */
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  build: {
    manifest: true,
    rollupOptions: { input: 'app/client.tsx' },
  },
})

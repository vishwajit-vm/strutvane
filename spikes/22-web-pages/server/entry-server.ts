// The SSR entry: what the server build (`vite build --ssr app/entry-server.ts`) exports, and what
// `node strut dev` loads through Vite's module runner on every request (so edits apply at once).
// The renderer and the kit come from the same module graph as the pages, so React contexts
// (`useRouter`) are one instance on the server, as they are in the browser.
export { renderDocumentToString } from '../src/server/render.tsx'
export { SessionStore } from '../src/server/session.ts'
export { createWebApp } from '../src/server/web.ts'
export { SiteLayout } from '../app/layout.tsx'
export { eagerResolver } from '../app/pages.server.ts'
export { apiRoutes, webRoutes } from './routes.ts'

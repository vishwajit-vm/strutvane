// The SSR entry: what the server build (`vite build --ssr app/entry-server.ts`) exports, and what
// `node strut dev` loads through Vite's module runner on every request (so edits apply at once).
export { SiteLayout } from './layout.tsx'
export { eagerResolver } from './pages.ts'
export { apiRoutes, webRoutes } from './routes.ts'

// The browser entry (one per site, like resources/ui/main.tsx is for the admin).
import { boot } from '../src/client/boot.tsx'
import './design.css'
import { SiteLayout } from './layout.tsx'
import { lazyResolver } from './pages.client.ts'

void boot({
  document,
  resolve: lazyResolver(),
  layout: SiteLayout,
  deps: {
    origin: window.location.origin,
    fetch: (input, init) => fetch(input, init),
    hardNavigate: (url) => window.location.assign(url),
    pushState: (url) => window.history.pushState(null, '', url),
  },
})

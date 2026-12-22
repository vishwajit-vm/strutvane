#!/usr/bin/env node
// Builds docs/architecture/index.html: one offline page that shows every HLD and LLD in this
// folder, in the Strutvane docs theme, with its Mermaid diagrams drawn.
//
// Why a build step: browsers refuse fetch() on file:// pages, so the viewer cannot read the .md
// files itself. This script puts everything into index.html: the pages, the viewer
// (_viewer/template.html, viewer.css, viewer.js), the two libraries and the fonts. Re-run it after
// editing any .md file here or anything in _viewer/:
//
//   node docs/architecture/build-viewer.mjs [path/to/node_modules]
//
// It needs, from any node_modules folder (the strutvane-docs repo has all of them):
//   mermaid (dist/mermaid.min.js), marked (lib/marked.umd.js), and the fonts
//   @fontsource-variable/{bricolage-grotesque,inter,jetbrains-mono} (all SIL OFL).
// Without the fonts the page still works, with system fonts. Nothing is downloaded and nothing
// outside this folder is written.

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const viewer = join(here, '_viewer')

/** A node_modules folder holding mermaid and marked: the argument first, then known places. */
function findModules() {
  const work = join(here, '..', '..', 'packages', '_work')
  const candidates = [
    process.argv[2],
    join(here, 'node_modules'),
    join(here, '..', '..', 'node_modules'),
    join(here, '..', '..', 'packages', 'docs', 'node_modules'),
    ...(existsSync(work) ? readdirSync(work).map((d) => join(work, d, 'node_modules')) : []),
  ].filter(Boolean)
  const has = (dir) =>
    existsSync(join(dir, 'mermaid', 'dist', 'mermaid.min.js')) && existsSync(join(dir, 'marked', 'lib', 'marked.umd.js'))
  // Prefer a folder that also has the fonts.
  return (
    candidates.find((d) => has(d) && existsSync(join(d, '@fontsource-variable', 'bricolage-grotesque'))) ??
    candidates.find(has)
  )
}

const modules = findModules()
if (!modules) {
  console.error('Could not find mermaid and marked. Pass a node_modules folder that has both:')
  console.error('  node docs/architecture/build-viewer.mjs C:/path/to/node_modules')
  process.exit(1)
}

// "</script" inside inline code would end its <script> early; "<\/script" means the same to JS.
const safe = (text) => text.replace(/<\/(script)/gi, '<\\/$1')
const read = (...parts) => readFileSync(join(...parts), 'utf8')

/** @font-face rules with the Latin subsets embedded as data: URLs (about 130 KB in all). */
function fonts() {
  const faces = [
    ['Bricolage Grotesque Variable', 'bricolage-grotesque', '200 800'],
    ['Inter Variable', 'inter', '100 900'],
    ['JetBrains Mono Variable', 'jetbrains-mono', '100 800'],
  ]
  let out = ''
  for (const [family, dir, weight] of faces) {
    const file = join(modules, '@fontsource-variable', dir, 'files', `${dir}-latin-wght-normal.woff2`)
    if (!existsSync(file)) continue
    const data = readFileSync(file).toString('base64')
    out += `@font-face{font-family:'${family}';font-style:normal;font-display:swap;font-weight:${weight};src:url(data:font/woff2;base64,${data}) format('woff2-variations');}\n`
  }
  return out
}

/** Every .md file in this folder, as { path: 'auth/HLD.md', text }. Folders starting with _ are skipped. */
function collect(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name)
    if (name === 'node_modules' || name.startsWith('_')) continue
    if (statSync(full).isDirectory()) collect(full, out)
    else if (name.endsWith('.md')) out.push({ path: relative(here, full).split(sep).join('/'), text: readFileSync(full, 'utf8') })
  }
  return out
}
const pages = collect(here)

// The sidebar and home page groups, in reading order, each with its pastel. A folder not listed
// lands in "Other".
const groups = [
  { title: 'Start here', colour: 'orange', folders: ['00-ecosystem'] },
  { title: 'Core', colour: 'sky', folders: ['framework', 'auth', 'ui'] },
  { title: 'Designs', colour: 'rose', folders: ['design-strata', 'design-crisp', 'design-vivid'] },
  { title: 'Getting started', colour: 'mint', folders: ['create-strutvane', 'skeleton', 'npx'] },
  {
    title: 'Add-ons (released)',
    colour: 'lilac',
    folders: ['social-login', 'files', 'redis', 'health', 'search', 'import-export', 'charts', 'log-viewer', 'inspector', 'dashboards', 'observability', 'queue-dashboard'],
  },
  {
    title: 'Add-ons (not released)',
    colour: 'butter',
    folders: ['activity-log', 'agent-tools', 'api-explorer', 'backup', 'comments', 'privacy', 'settings', 'tags'],
  },
  { title: 'Infrastructure', colour: 'peach', folders: ['tooling', 'docs-site'] },
]
const folders = [...new Set(pages.map((p) => p.path.split('/')).filter((p) => p.length > 1).map((p) => p[0]))]
const listed = new Set(groups.flatMap((g) => g.folders))
const other = folders.filter((f) => !listed.has(f))
if (other.length) groups.push({ title: 'Other', colour: 'paper', folders: other })

// Package facts for the home page cards, from the folder table in README.md:
// | [folder](folder/HLD.md) | npm name | version read | code read from | role |
const packages = {}
const readme = pages.find((p) => p.path === 'README.md')?.text ?? ''
const plain = (s) => s.replace(/`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
for (const line of readme.split('\n')) {
  const cells = line.split('|').slice(1, -1).map((c) => c.trim())
  const m = /^\[([^\]]+)\]\(([^)/]+)\//.exec(cells[0] ?? '')
  if (!m || cells.length < 5) continue
  const from = plain(cells[3])
  const notReleased = /not released/i.test(cells[4]) || /^feat\//.test(from)
  const inReview = /PR open/i.test(from)
  packages[m[2]] = {
    npm: plain(cells[1]).replace(/^\(.*\)$/, ''),
    version: plain(cells[2]),
    role: plain(cells[4]).replace(/\s*\(not released\)\s*$/i, ''),
    status: notReleased ? 'Not released' : inReview ? 'In review' : undefined,
    statusColour: notReleased ? 'butter' : 'rose',
  }
}

const diagramCount = pages.reduce((n, p) => n + (p.text.match(/```mermaid/g) ?? []).length, 0)
const lineCount = pages.reduce((n, p) => n + p.text.split('\n').length, 0)
const date = /\*\*Snapshot date:\*\*\s*([0-9-]+)/.exec(readme)?.[1] ?? new Date().toISOString().slice(0, 10)
const data = JSON.stringify({ pages, groups, packages, pageCount: pages.length, diagramCount, lineCount, date })

// Plain string replacement (a function, so "$" in the inserted code is never special).
const fill = (template, marker, value) => template.replace(marker, () => value)
const fontCss = fonts()
let html = read(viewer, 'template.html')
html = fill(html, '/*FONTS*/', fontCss)
html = fill(html, '/*CSS*/', read(viewer, 'viewer.css'))
html = fill(html, '/*DATA*/', safe(data))
html = fill(html, '/*MARKED*/', safe(read(modules, 'marked', 'lib', 'marked.umd.js')))
html = fill(html, '/*MERMAID*/', safe(read(modules, 'mermaid', 'dist', 'mermaid.min.js')))
html = fill(html, '/*VIEWER*/', safe(read(viewer, 'viewer.js')))
writeFileSync(join(here, 'index.html'), html)
console.log(
  `Wrote ${relative(process.cwd(), join(here, 'index.html'))}: ${pages.length} pages, ${diagramCount} diagrams, ` +
    `fonts ${fontCss ? 'embedded' : 'not found (system fonts)'}, libraries from ${modules}`,
)

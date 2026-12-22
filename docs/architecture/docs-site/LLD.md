# docs-site: Low-Level Design

> **npm name:** none (private) · **Code read from:** `main` (snapshot `snap/docs/`) · **Laravel equivalent:** `laravel/docs` · **Status:** deployed
>
> Overview: [HLD](HLD.md). Back to the [architecture index](../README.md).

## 1. Source layout

```text
strutvane-docs/
  astro.config.ts                 # config for ONE version; site, base, sidebar, components
  docs.sources.ts                 # content source per line; reads versions.json
  versions.json                   # support table
  hub-snapshot.json               # imported hub commit
  vercel.json                     # Vercel install, build, headers
  tsconfig.json                   # type check of scripts, tests, sources
  src/content.config.ts           # docs collection pointed at the version folder
  src/route-middleware.ts         # edit link and canonical per page
  src/components/*.astro          # Header, Banner, VersionSwitcher, Sidebar, SidebarToggle,
                                  # PageTitle, PageSidebar, PageTools, PackageCatalogue,
                                  # PackagePage, SupportTable, ReleaseLines, MermaidDiagrams
  src/lib/markdown-pages.ts       # collection to plain Markdown and llms groups
  src/lib/packages.ts             # validated packages.json
  src/pages/[...slug].md.ts       # every page as Markdown
  src/pages/llms.txt.ts           # menu for AI tools
  src/pages/llms-full.txt.ts      # all pages in one file
  src/data/packages.json          # package catalogue data
  src/styles/docs.css             # theme
  scripts/build.ts                # build all versions and merge
  scripts/dev.ts                  # live preview of one version
  scripts/preview.ts              # static server like GitHub Pages
  scripts/check-links.ts          # link checker command
  scripts/package-pages.ts        # regenerate package page shells
  scripts/sync-from-hub.mjs       # import from the hub
  scripts/v1-redirects.mjs        # old v1 URLs
  scripts/vercel-build.mjs        # Vercel wrapper
  scripts/lib/*.ts                # pure logic (table below)
  test/*.test.ts                  # node --test suites
  versions/<line>/                # pages and navigation.json
  .github/workflows/ci.yml        # pull request gate and Vercel-like build
  .github/workflows/deploy.yml    # build, verify, publish to Pages
```

## 2. Public API

Commands (npm scripts) and served URLs.

| Script | Runs |
|---|---|
| `dev` | `node scripts/dev.ts [--version 0.1.x] [--port n]` |
| `build` | `build.ts` then `v1-redirects.mjs` |
| `preview` | static server on `127.0.0.1:4321` |
| `check:links` | link check of `dist` |
| `test` | `tsc` plus `node --test test/*.test.ts` |
| `verify` | build, link check, test |
| `packages:pages` | write package page shells |
| `sync` | import from the hub (`--hub`, `--ref`, `--allow-dirty`, `--dry-run`) |

| URL under the base | Content |
|---|---|
| `/`, `/docs/`, `/docs/latest/` | redirect to the current introduction |
| `/docs/<line>/<page>/` | a page |
| `/docs/latest/<page>/`, `/docs/<page>/` | redirect to the current line |
| `/docs/<line>/<page>.md`, `llms.txt`, `llms-full.txt` | Markdown exports |
| `/versions.json` | support table for tools |
| `/404.html` | current version's 404, with a `/docs/latest/` rescue script |

## 3. Module by module

### 3.1 `scripts/lib`

| File | Main functions |
|---|---|
| `versions.ts` | `parseSupportTable`, `resolveDocsVersions`, `currentVersion`, `findVersion` |
| `build-settings.ts` | `resolveSiteLocation`, `createManifest`, `resolveBuildSettings` |
| `content-source.ts` | `resolveContentDir`, `materializeGitSource` |
| `navigation.ts` | `parseNavigation`, `checkNavigation`, `loadNavigation`, `listContentPages`, `toStarlightSidebar` |
| `site-context.ts` | `createSiteContext`, `versionTarget`, `switcherOptions`, `versionNotice`, `editUrl`, `canonicalUrl`, `exportLinks`, `guidePath` |
| `paths.ts` | `normalizeBase`, `versionPath`, `pagePath`, `markdownPath`, `absoluteUrl` |
| `redirects.ts` | `planRedirects`, `redirectHtml`, `notFoundRescueScript` |
| `link-checker.ts` | `checkLinks` |
| `markdown-export.ts` | `toPlainMarkdown`, `llmsTxt`, `llmsFullTxt` |
| `packages-data.ts` | `parsePackagesData`, `packageGroups`, `statusBanner`, `packageMenuGroups`, `packagesMarkdown` |
| `package-pages.ts` | `packagePageSource`, `writePackagePages` |
| `support-table.ts` | `supportRows`, `supportTableMarkdown`, `releaseLineRows`, `releaseLinesMarkdown` |
| `errors.ts`, `cli.ts` | `DocsBuildError`, `describeError`, `runMain`, `runAstro`, `readFlag` |

### 3.2 Version types

```mermaid
%% Types of the version model.
classDiagram
  class SupportTable {
    +current string
    +lines List~SupportLine~
  }
  class SupportLine {
    +line string
    +branch string
    +distTag string
    +node string
    +released string
    +securityUntil string
    +docs string
    +status SupportStatus
  }
  class DocsVersion {
    +id string
    +line string
    +role VersionRole
    +branch string
    +source ContentSource
    +prerelease boolean
    +editBaseUrl string
  }
  class ContentSource {
    +folder string
    +git GitRef
  }
  SupportTable *-- SupportLine
  SupportLine ..> DocsVersion : resolved into
  DocsVersion --> ContentSource : reads
```

1. `status` is `active`, `security` or `eol`; `role` is `current`, `maintained`, `eol` or `next`.
2. A source is either a folder or a git ref and path.

Rules of `parseSupportTable`: branch like `0.2.x`; `docs` must be `/docs/<branch>/`; no duplicates; the current line exists and is not `eol`; dates are `YYYY-MM-DD` or null. `resolveDocsVersions`: a source for an unknown line fails; a supported line without a source fails; an end-of-life line without a source is skipped.

### 3.3 Navigation

A navigation file has `home` and `groups`. A group has `label`, `items` (slug or `{ slug, label }`), optional `parent`, or `generate: "packages"` which builds the menu from `packages.json`. `checkNavigation` reports all problems: invalid slug, duplicate, missing page, page not listed, missing home.

### 3.4 Package data

```mermaid
%% Package catalogue entry.
classDiagram
  class PackageEntry {
    +id string
    +kind PackageKind
    +npm string
    +title string
    +summary string
    +status PackageStatus
    +phase number
    +since string
    +replacement string
    +docs string
  }
  class PackagesData {
    +categories List~PackageCategory~
    +packages List~PackageEntry~
  }
  PackagesData *-- PackageEntry
```

1. `kind` is `package`, `design` or `feature`; `status` is `available`, `preview`, `in-development`, `planned`, `shelved` or `retired`.
2. A retired entry needs a replacement, a shelved one a note; retired and shelved have no phase, others need one.

`writePackagePages` creates a short `.mdx` shell per entry whose body is `<PackagePage id="..." />`, so banners and menus follow the data.

## 4. Flows in detail

### 4.1 `build.ts`

```mermaid
%% build.ts main.
sequenceDiagram
  autonumber
  participant B as build.ts
  participant C as content-source
  participant S as build-settings
  participant A as runAstro
  participant R as redirects
  B->>C: materializeGitSource for git versions
  B->>S: createManifest
  B->>B: write .build/manifest.json
  loop versions
    B->>B: delete the Astro cache of this version
    B->>A: build with DOCS_VERSION and DOCS_MANIFEST
  end
  B->>B: copy builds into dist/docs
  B->>R: planRedirects and write each
  B->>B: 404.html, versions.json, .nojekyll
```

1. Only used when a line is read from git; refs starting with `-` are refused.
2. and 3. The manifest lists every version's pages.
4. to 6. Each build is a fresh process.
7. to 9. `writeNew` refuses to overwrite an existing file.

`astro.config.ts` sets `base` to `<base>docs/<line>`, `outDir` `.build/<line>`, a virtual module `virtual:strutvane-docs/context` for components, the Starlight component overrides and a tiny inline script that restores the collapsed sidebar before first paint.

### 4.2 `sync-from-hub.mjs`

```mermaid
%% The import, in order.
flowchart TB
  a["parse args"]:::pkg
  b{"repo clean or dry run?"}:::pkg
  c["readSnapshot: ls-tree + cat-file --batch"]:::pkg
  d["checkGitignore"]:::pkg
  e["adjust: package.json, lock,<br/>docs.sources.ts, test/site.test.ts"]:::pkg
  f["targetOf: rename README to DESIGN,<br/>refuse repo-owned paths"]:::pkg
  g["compute stale files and kept files"]:::pkg
  h{"dry run?"}:::pkg
  i["print and stop"]:::app
  j["delete stale, write, record snapshot"]:::app
  x["SyncError: exit 1"]:::planned
  a --> b
  b -- "no" --> x
  b -- "yes" --> c --> d --> e --> f --> g --> h
  h -- "yes" --> i
  h -- "no" --> j
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Any check that fails throws `SyncError` with a hint before anything is written.
2. `replaceOnce` demands the anchor text exactly once, so a changed hub file is noticed.
3. Empty folders left by deletions are removed with `rmdir`, which removes only empty ones.

Repo-owned files: `NEXT.md`, `RELEASE-READINESS.md`, `CLAUDE.md`, `README.md`, `LICENSE`, `TRADEMARKS.md`, `.gitignore`, `.gitattributes`, `.editorconfig`, `scripts/sync-from-hub.mjs` and its test, `scripts/v1-redirects.mjs`, `vercel.json`, `scripts/vercel-build.mjs` and its test; folders `.claude/` and `.github/`.

### 4.3 Vercel build

`vercelLocation(env)`: an explicit `DOCS_SITE` wins; else the production URL (production only), the branch URL, then the deployment URL; base defaults to `/`. It then runs `npm run build`. `vercel.json` sets `npm ci`, output `dist`, trailing slashes, no deployment for `0.1.x`, and immutable caching for `_astro/` files.

### 4.4 GitHub Actions

| Workflow | Job | Steps |
|---|---|---|
| `ci.yml` | `verify` | full checkout, Node 24, `npm ci`, `npm run verify`, tests of repo-owned scripts |
| `ci.yml` | `vercel-build` | build with base `/`, check links |
| `deploy.yml` | `build` | `npm ci`, configure Pages, verify with `DOCS_SITE` and `DOCS_BASE`, script tests, upload artifact |
| `deploy.yml` | `deploy` | `actions/deploy-pages` |

### 4.5 Link checker

`checkLinks(distDir, base)` reads every HTML page, checks `href`, `src` and `option` values that are paths, resolves folders to `index.html`, and checks `#anchor` targets by `id` or `name`. Code samples are skipped. External links are not checked.

### 4.6 Markdown export (`toPlainMarkdown`)

```mermaid
%% How a page becomes plain Markdown.
flowchart TB
  p["page body"]:::app
  l{"line inside a code fence?"}:::pkg
  k["keep as is"]:::pkg
  a["asides become quotes"]:::pkg
  m["MDX: drop imports, turn TabItem, LinkCard, Card into text,<br/>fill data components"]:::pkg
  r["relative links become absolute"]:::pkg
  o["title, description, Source line + body"]:::app
  p --> l
  l -- "yes" --> k --> o
  l -- "no" --> a --> m --> r --> o
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Code is never changed.
2. Data components (`SupportTable`, `ReleaseLines`, `PackageCatalogue`, `PackagePage`) are replaced by Markdown built from the same data as the page.
3. `llms.txt` lists the menu as links to the `.md` pages; `llms-full.txt` joins all pages in menu order with rules between them.

### 4.7 Components

| Component | Role |
|---|---|
| `Header.astro` | wordmark, search, version switcher, GitHub, theme toggle, sidebar toggles |
| `Sidebar.astro` | Starlight menu; adds the switcher on phones |
| `SidebarToggle.astro` | hide or show a sidebar; state saved in `localStorage` |
| `VersionSwitcher.astro` | same page in another version, else its home |
| `Banner.astro` | end of life, security only, unreleased or prerelease notice |
| `PageTitle.astro`, `PageSidebar.astro`, `PageTools.astro` | "Copy as Markdown", "View as Markdown", `llms.txt` |
| `MermaidDiagrams.astro` | draws Mermaid code blocks in the browser |
| `PackageCatalogue.astro`, `PackagePage.astro` | package list with filters, one package page |
| `SupportTable.astro`, `ReleaseLines.astro` | rendered from `versions.json` |

The package menu groups are built by `packageMenuGroups`: Overview, Core, Designs, released Add-ons, Next up, Planned for 1.0, later phases, then Retired and shelved. The banner text of a package page comes from `statusBanner`, so a page cannot claim a status its data does not have.

## 5. Types and schemas

`versions.json` row: `line`, `branch`, `distTag`, `node`, `released`, `bugFixesUntil`, `securityUntil`, `docs`, `status`.

`hub-snapshot.json`: `hub`, `path`, `commit`, `committedAt`, `note`.

## 6. State machines

```mermaid
%% Support status of one docs line.
stateDiagram-v2
  [*] --> active : released as current
  active --> security : a newer line is released
  security --> eol : security window ends
  active --> eol : shipped only pre-releases
  eol --> [*]
```

1. The transitions are edits to `versions.json`; the code only reads the status.
2. The notice shown to readers follows the role computed from it.

## 7. Errors

| Error | Where | Meaning |
|---|---|---|
| `DocsBuildError` (message and hint) | `scripts/lib` | fixable build problem |
| `SyncError` (message and hint) | `sync-from-hub.mjs` | the import stopped before writing |
| `v1 redirect ...` | `v1-redirects.mjs` | target page not built or would overwrite |
| `Not a Vercel build` | `vercel-build.mjs` | no site URL available |

There are no runtime HTTP error codes: the site is static.

## 8. Configuration resolution

1. `DOCS_SITE` and `DOCS_BASE`, else the GitHub Pages defaults.
2. `DOCS_VERSION`, else the current line from `versions.json`.
3. `DOCS_MANIFEST`, else build the manifest from the sources.
4. `DOCS_BASE` is normalised to `/name/` or `/`.

## 9. Extension points

| Need | How |
|---|---|
| New docs line | add to `versions.json`, add `versions/<line>/`, add to `docs.sources.ts` (all in the hub) |
| Read a released line from its branch | use a `git` source, needs `fetch-depth: 0` |
| New page | add the file and list it in `navigation.json` |
| New package | add an entry to `packages.json`, run `packages:pages` |
| Redirects for moved pages | `scripts/lib/redirects.ts` or `v1-redirects.mjs` |

## 10. Tests

`test/` covers content sources, content rules (the writing guide, npm only, no other framework named), link checker, Markdown export, navigation, package pages and data, redirects, site context, support table, versions and the built site (skipped until `dist/` exists). `scripts/*.test.mjs` cover the sync and Vercel wrapper and run in CI with `node --test`, because `package.json` comes from the hub.

## 11. Limits and open items

- Pages are not pulled from package repos; the hub is the only source.
- One branch per docs line is designed, not yet used *(planned)*.
- A custom domain needs the built-site tests in the hub updated, because they pin `/strutvane-docs/`.
- External links are not checked.

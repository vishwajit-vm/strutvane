# docs-site: High-Level Design

> **npm name:** none (private) · **Version read:** no package version; documents lines 0.1 to 0.5 · **Code read from:** `main` (snapshot `snap/docs/`, hub commit recorded in `hub-snapshot.json`) · **Laravel equivalent:** `laravel/docs` and laravel.com/docs · **Status:** deployed
>
> Function-level detail is in the [LLD](LLD.md). Back to the [architecture index](../README.md).

## 1. At a glance

The public documentation site, built with Astro and Starlight. It builds **each version separately** and merges them into one static site, with one menu, search index and sidebar per version.

| Question | Answer |
|---|---|
| Where is it live? | Vercel (primary) and GitHub Pages (mirror) |
| Where are pages written? | In the **hub**, under `spikes/15-versioned-docs-site/`. This repo is a deploy mirror. |
| How do pages arrive here? | `npm run sync` imports the hub's **committed** snapshot |
| Which versions? | 0.5 (current), 0.4 and 0.3 (security fixes only), 0.2 and 0.1 (end of life) |
| Where does the support table live? | `versions.json` |
| Package catalogue pages | generated from `src/data/packages.json` |

Note: the pages are **not** pulled from the package repositories. The hub holds them, and the site copies them from the hub.

## 2. Where it sits

```mermaid
%% From the hub to the reader.
flowchart LR
  hub["hub repo<br/>spikes/15-versioned-docs-site"]:::pkg
  sync["sync-from-hub.mjs"]:::pkg
  repo["strutvane-docs repo<br/>(versions/, src/, scripts/)"]:::pkg
  gha[("GitHub Actions")]:::ext
  pages[("GitHub Pages")]:::ext
  vercel[("Vercel")]:::ext
  reader(["Reader"]):::actor
  ai(["AI tool"]):::actor
  %% A file import from a git commit, not one of the six package connections.
  hub -- "git blobs at a commit" --> sync
  sync --> repo
  repo -- "push to main" --> gha
  gha --> pages
  repo -- "git push" --> vercel
  reader --> vercel
  reader --> pages
  ai -- "llms.txt, page.md" --> vercel
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Writers edit pages in the hub and commit.
2. The sync copies the committed files, never uncommitted ones.
3. A push to `main` builds and deploys.
4. Vercel also builds its own copy at the site root.

## 3. Responsibilities and non-goals

| It does | It does not |
|---|---|
| Build one site per version and merge them | Let you edit pages here (the next sync overwrites them) |
| Show old-version and security-only banners | Run a server: the output is static |
| Offer "Copy as Markdown", `llms.txt`, `llms-full.txt` | Generate API docs from package source |
| Check every internal link | Check external links |
| Redirect old v1 URLs | Cut a branch per version yet *(planned)* |

## 4. Building blocks

```mermaid
%% The main parts of the site code.
flowchart TB
  vj["versions.json<br/>support table"]:::pkg
  src["docs.sources.ts<br/>where each version's pages are"]:::pkg
  content["versions/&lt;line&gt;/<br/>pages + navigation.json"]:::app
  data["src/data/packages.json"]:::app
  lib["scripts/lib/<br/>versions, navigation, redirects,<br/>link checker, markdown export"]:::pkg
  build["scripts/build.ts"]:::pkg
  astro["astro.config.ts<br/>+ Starlight"]:::pkg
  comps["src/components/<br/>header, banner, switcher, catalogue"]:::pkg
  sync["scripts/sync-from-hub.mjs"]:::pkg
  vj --> src
  src --> build
  lib --> build
  build --> astro
  content --> astro
  data --> astro
  comps --> astro
  sync --> content
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `versions.json` decides which versions exist and their status.
2. `docs.sources.ts` says where each version's Markdown is read from (a folder today, or a git ref).
3. `build.ts` runs Astro once per version with `DOCS_VERSION`.

## 5. Key flows

### 5.1 Updating the docs

```mermaid
%% Import from the hub and publish.
sequenceDiagram
  autonumber
  actor W as Writer
  participant H as hub
  participant S as sync-from-hub.mjs
  participant R as docs repo
  participant CI as GitHub Actions
  W->>H: commit pages
  W->>S: npm run sync
  S->>H: ls-tree and cat-file at HEAD
  S->>S: validate everything first
  S->>R: delete stale files, write the snapshot, apply 4 adjustments
  S->>R: write hub-snapshot.json
  W->>R: npm ci, npm run verify, commit, push
  R->>CI: deploy workflow
  CI-->>W: site updated
```

1. to 3. Only committed files are read, so another writer's half-finished page is never published.
4. Problems stop the run before any write.
5. and 6. Files this repo owns are never touched.
7. to 9. `verify` is the gate: a broken link or test stops the deploy.

### 5.2 Building every version

```mermaid
%% One Astro build per version, then merged.
sequenceDiagram
  autonumber
  participant B as build.ts
  participant G as git
  participant A as Astro
  participant D as dist
  opt a version read from git
    B->>G: materialize content into .cache/versions
  end
  B->>B: createManifest (pages of every version)
  loop each version
    B->>A: astro build with DOCS_VERSION and DOCS_MANIFEST
    A-->>B: .build/version
  end
  B->>D: copy to dist/docs/version
  B->>D: add 404, redirects, versions.json, .nojekyll
```

1. Not used today: every version is a folder.
2. All builds receive the same manifest, so switchers and banners agree.
3. and 4. A fresh cache per version avoids stale stylesheet links.
5. and 6. The merged site is assembled; a redirect never overwrites a real page.

### 5.3 A reader switching version

```mermaid
%% The version switcher.
sequenceDiagram
  autonumber
  actor R as Reader
  participant P as page in 0.3
  participant S as VersionSwitcher
  R->>P: open a page
  P->>S: options for this page
  alt the other version has the same page
    S-->>R: link to that page
  else
    S-->>R: link to that version's home
  end
  P-->>R: banner for an old or security-only line
```

1. and 2. The manifest tells each build which pages other versions have.
3. and 4. `versionTarget` picks the same page or the home.
5. A notice links to the current version.

### 5.4 What a reader and an AI tool get

| Need | Feature |
|---|---|
| Read one version only | its own menu and search index |
| Know a page is old | banner with a link to the current version |
| Stable link for a README | `/docs/latest/<page>/` |
| Paste into an AI tool | `<page>.md`, `llms.txt`, `llms-full.txt` |
| See which versions are supported | `versions.json` and the support table |
| Find a package | catalogue page with status badges and filters |

## 6. Data it owns

No database. Content data:

| File | Holds |
|---|---|
| `versions.json` | current line and one row per line with dates, dist-tag, Node range, status |
| `versions/<line>/navigation.json` | menu groups and the home page |
| `src/data/packages.json` | the package catalogue shown on the site |
| `hub-snapshot.json` | which hub commit was imported |

## 7. Configuration

| Variable | Default | Effect |
|---|---|---|
| `DOCS_SITE` | `https://vishwajit-vm.github.io` | site origin used in links and canonical tags |
| `DOCS_BASE` | `/strutvane-docs` | URL prefix; `/` on Vercel |
| `DOCS_VERSION` | current line | which version an Astro run builds |
| `DOCS_MANIFEST` | built on demand | shared manifest file for all builds |
| `VERCEL_ENV`, `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_BRANCH_URL`, `VERCEL_URL` | from Vercel | how `vercel-build.mjs` finds the site URL |
| `ASTRO_TELEMETRY_DISABLED` | set in CI | no telemetry |

## 8. Security

| Concern | Protection |
|---|---|
| Publishing uncommitted or unfinished text | sync reads blobs from a commit |
| Hub overwriting repo files | repo-owned list; the sync refuses such a path, compared case-insensitively |
| Symlinks, submodules or path escapes in the import | only regular files; `..` and absolute paths refused |
| Script injection in redirects | paths are escaped and JSON-encoded |
| Third-party requests | fonts are self-hosted |
| Deploy permissions | only the deploy job has `pages: write` and `id-token: write`; actions pinned by SHA |
| Vercel responses | `X-Content-Type-Options: nosniff` and a referrer policy |
| Preview server | binds to `127.0.0.1`; only GET and HEAD; stays inside `dist` |

## 9. Failure handling

| Failure | Result |
|---|---|
| Page missing from navigation, or listed but missing | build fails and lists every problem |
| Broken link or anchor | `check:links` fails the gate |
| Bad `versions.json` or `packages.json` | friendly error with a hint |
| Hub ref missing, dirty repo, `.gitignore` rule missing | sync stops before writing |
| Redirect would overwrite a page | build fails |
| Outside Vercel without `DOCS_SITE` | the Vercel wrapper explains |

## 10. Install and enable

No `node strut` command. Locally: `npm ci`, `npm run dev`, `npm run build`, `npm run preview`, `npm run verify`. To deploy: push `main`.

## 11. Decisions and references

- [ADR-0020](../../adr/0020-versioning-branches-and-support-policy.md) (proposed): versioning and support
- [Production readiness R7](../../19-production-readiness.md): docs gate
- [tooling](../tooling/HLD.md): the `site` profile
- Repo `DESIGN.md` and `docs/WRITING-GUIDE.md`

Where the docs differ from the code: the README and design notes still say "both versions" build from `main` and mention 0.2 as current and 101 tests; `docs.sources.ts` builds five versions and 0.5 is current. A comment in `docs.sources.ts` calls the site a prototype and describes per-line branches that do not exist yet.

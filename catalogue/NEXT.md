# NEXT: hub `catalogue/` (branch `feat/catalogue`)

## `catalogue/1229-released-addons`: checker fixes for the offline job (2026-12-29, later the same day)

The offline job failed `check --offline --docs` with 198 errors (run 52543304642). Two of the causes
were checker bugs, fixed here with tests:

- **Every display-length problem was reported twice** (`src/checks/manifest-block.ts`): Zod's `.max()`
  and the display-text refinement both say "is too long". Now one line per distinct problem (30 of the
  60 such lines were duplicates).
- **Phase on released packages** (`src/checks/docs.ts`): the source drops `phase` on release, but the
  docs site's own validator requires a phase on every active entry (phase 1 is how it groups the core
  packages), so the two could never agree. The phase is now compared only until a package is released.

Not changed: display text that is too long stays an **error** in `check`. That is deliberate (README
"Wording never hides a released package": the build forgives it, `check` keeps reporting it until a
release shortens it). The docs data drift (repo links, design-glass npm name, the renamed log-viewer
repo) is fixed in the hub docs site by PR `docs/catalogue-drift-1229`; this job reads strutvane-docs
`main`, so it turns green only after that is synced there.

Local result (Windows, against the fixed docs data): 94 errors. 5 docs (design-strata has no source
entry yet; it is on npm as 0.5.0) and 89 manifest (30 display length, 59 others such as old releases
without `manifestVersion`, `strutvane.name`, installs.env shape, health pre-release ranges). Each is fixed
by the package's next release, not here. The npm snapshot is also behind: framework 0.5.9 is live.

## `catalogue/1229-released-addons` (2026-12-29, agent for the account A coordinator): PR into `catalogue/1215-search`, not merged

Goal: create-strutvane offers the add-ons released on 2026-12-28/29 (question 22 showed them only with
`--preview-catalogue`).

- **Live `build`** (`snapshots/npm.json` recorded from npm on 2026-12-29, 55 names): the 0.5 framework
  line now ends at 0.5.8; newer versions of auth, ui, charts, dashboards, inspector, log-viewer,
  observability, redis, search, social-login, strutvane and create-strutvane are listed with their own ranges.
- **`source.json`:** 15 add-ons `released` since `0.5`, `framework` = the range each 0.1.0 declares
  (`npm view <name> peerDependencies strutvane`): activity-log, agent-tools, api-explorer, backup,
  privacy, settings `^0.4.0 || ^0.5.0`; comments, feature-flags, media-library, notification-channels,
  oauth-server, tags, webhooks `^0.5.0`; mail-templates, pdf `^0.5.8`. The agent-tools description now
  says what 0.1 installs: "AGENTS.md from your app and a local read-only MCP server" (no skills).
- **`src/source/merge.ts` `fallsBackToSource`:** media-library and notification-channels 0.1.0 publish
  `installs.env` as bare strings, and oauth-server 0.1.0 has two key names that the secret rule reads as
  credentials (`OAUTH_SERVER_ACCESS_TOKEN_TTL`, `OAUTH_SERVER_KEY_ROTATION_DAYS`) without `"secret": true`.
  Each one stopped the whole build. A manifest whose problems are all under `strutvane.installs` (or
  display length) now falls back to the source, like N-07: source text, nothing installed, a build
  warning. Any other problem still fails closed. **The three packages should fix their `strutvane` block
  in their next release** (`check` keeps reporting it).
- **Not added:** design-strata. create-strutvane#33 adds its catalogue entry together with the default
  switch; the hub source should get a `strata` entry once that is decided.
- Result: 49 entries, 33 published. Gate (Windows): `npm run ci` 285 passed; `build --offline --check`
  exit 0 *(agent-reported)*.

## `catalogue/1215-search` (2026-12-15, agent for the account A coordinator): PR into `feat/catalogue`, not merged

Goal: the hub tool builds exactly what create-strutvane 0.5.2 ships (`src/data/catalogue.json`), with
search described by its database default (acceptance N-14), so the next installer rebuild starts here
instead of from a scratch copy.

- **Ported the 2026-12-13 scratch rebuild** that produced create-strutvane 0.5.0/0.5.1's snapshot
  (it was never committed): `source.json` framework lines `0.4`/`0.5` and the released statuses and
  ranges listed in create-strutvane `c2ab4bc` NEXT.md; `snapshots/npm.json` recorded from npm on
  2026-12-13 (unchanged, not doctored); `src/manifest/schema.ts` `installs.providers`; regenerated
  `schema/*.json`.
- **inspector, observability, queue-dashboard:** `released`, since `0.4`. Their published manifests
  break only the display-length rules, so the build now lists them with the source's text and warns
  (`src/source/merge.ts` `onlyDisplayLength`, README "Wording never hides a released package"), the
  rule the installer follows since 0.5.1 (N-07). Any other manifest problem still fails the build.
- **search:** description "Search: the database (no server), Meilisearch or Typesense" (what 0.5.2
  shows). The seed fixture's search manifest (spike 21 data, also the shape search should publish once
  it adopts `manifestVersion: 1`) now asks `engine` with `database` first and default, and lists the
  real keys (`SEARCH_DRIVER`, `MEILISEARCH_HOST`, `MEILISEARCH_KEY`); `test/fixtures/seed/catalogue.json`
  rebuilt (that change plus `providers: []` everywhere).
- **Result:** `build --offline` gives 49 entries, 18 published, and is identical, entry by entry and
  field by field, to create-strutvane 0.5.2's `src/data/catalogue.json` (checked with a script; the
  installer's copy is Biome-formatted, so bytes differ). `build --offline --check` exit 0.
- Gate (Windows, Node 24.21): `npm ci`, `npm run ci` exit 0: 11 files, 282 tests *(agent-reported)*.
- `check --offline` still exits 1 on older ecosystem problems (catalogue fields without
  `manifestVersion` in design-crisp, log-viewer, search, social-login; `strutvane.name`; the three long
  descriptions). Not build errors; each package fixes them in a release.
- **Not done:** a live `build` (npm moved on since 2026-12-13: search 0.1.1, inspector 0.2.1, …); the
  live installer catalogue shows no search `engine` question until search publishes a
  `manifestVersion: 1` block with it (create-strutvane only passes `--engine` from
  `--feature-option search.engine=…`).


Updated 2026-11-18. Not pushed; not merged into the hub's `main`.

## Done

- Promoted spike 21 into `catalogue/` (own package.json, npm only, `.npmrc` guards copied from tooling): manifest rules, index schema (format 2 + optional `repo`), pure builder, verified verdict.
- `source.json`: 63 entries (49 listed packages and designs, 6 shelved or retired packages, 5 retired framework features, 3 non-package repos). Phases follow the docs site (agent-tools and social-login in phase 2).
- Builder: `buildFromSource` merges the source with the recorded npm state; `--offline` replays `snapshots/`.
- Checks: manifest conformance (runtime + catalogue keys, secret values, paths, ranges, framework compatibility), npm drift, repo drift (`gh repo list`), docs drift (`strutvane-docs` data and pages).
- `check-manifest` for package CI.
- Workflow `.github/workflows/catalogue.yml` (offline on PRs, online nightly; autocommit gated by `CATALOGUE_AUTOCOMMIT`).
- Tests: see the session report (vitest, 3 runs).

## Open (in order)

1. **Docs drift (48 errors today):** the docs site's `src/data/packages.json` has `repo: null` for 43 planned packages whose repos now exist, `strutvane-logs` for log-viewer and logs (renamed to `strutvane-log-viewer`), `npm: null` for design-glass (reserved on npm), and no repo for `strutvane` (`strutvane-npx`). Fix in `strutvane-docs`, or better, make the docs site read `catalogue.json`. Until then the offline PR job is red on the docs step.
2. **Manifest dialects:** the published `strutvane` blocks use the framework's runtime keys (`compat`, `commands`, `migrations`, `allowConsole`); design-crisp declares catalogue fields without `manifestVersion`. Decide whether packages publish `manifestVersion: 1` in the same block (what this tool expects) or a nested `strutvane.catalogue`.
3. Move the resolver (spike 21 `src/resolver/*`) into the framework or the installer, reading `catalogue.json`.
4. Turn on `CATALOGUE_AUTOCOMMIT` after the first nightly run is reviewed (and confirm `main`'s protection lets `github-actions[bot]` push, or switch to a PR-opening step).
5. Hub CI has no lint step (no Biome config in the hub); add one if the hub gets shared configs.

## How to verify

```bash
cd catalogue && npm ci && npm run ci
node src/cli/catalogue.ts build --offline --check
node src/cli/catalogue.ts check --offline --docs ../../packages/docs   # from the worktree; adjust the path
```

# NEXT: hub `catalogue/` (branch `feat/catalogue`)

## `catalogue/0102-land` (2027-01-02, agent for the account A coordinator): lands the tool on hub `main`

Brings #107 (`catalogue/1229-released-addons`) and #118 (`catalogue/1229-strata`) onto `main` as one
PR (merge commit; the only conflict was decision #130 in `spikes/CONSISTENCY-2026-11-15.md`).

- **Offline CI was red on `check`:** 183 errors, none of them fixable in the hub: immutable npm
  releases with long descriptions or catalogue fields without `manifestVersion` (90 unique), the docs
  site's package data (62), the repo snapshot. New `known-findings.json` + `check --known`
  (`src/checks/known.ts`): recorded errors are printed apart, anything new fails, and a recorded entry
  that is no longer found fails too, so the file only shrinks. 154 entries recorded with the docs at
  strutvane-docs `main` 74826e7. The builder's fail-closed rules don't read it.
- **Repo snapshot:** `gh repo list --visibility public` (a maintainer's login also lists private
  repos, which must not land in this public snapshot); refreshed: design-strata is there now.
  `strutvane-files` was renamed to `strutvane-storage` (repo description: `@strutvane/storage`);
  the source still says files / strutvane-files. Recorded as two known findings: someone must
  decide the source entry (rename the package, or a new one).
- **Builder:** a version npm has deprecated is never listed, so an invalid manifest there is now a
  warning, not fatal. Needed because workflows 0.1.0–0.1.3 can never become valid: after 0.1.4
  is live they must be deprecated (the lead, with 2FA) or the build stays red. Not deprecated, an
  invalid release still fails the build (test in `builder.test.ts`).
- **Source:** form-builder (`content`), translations (`data`) and workflows (`back-office`) are
  `released` since `0.5`, categories as their packages publish them; `framework` = each 0.1.0's
  range. Needs the live npm snapshot (recorded 2027-01-02, 56 names). notification-channels 0.1.5
  (category `integrations`, notification-channels#29/#30) is live, so the build accepts it. **Still
  red:** workflows 0.1.0–0.1.3 (61-character description, tag `state machines`). Fix: workflows#23,
  version PR workflows#24 (0.1.4). Then the lead approves 0.1.4 and deprecates the old ones:
  `npm deprecate @strutvane/workflows@"<0.1.4" "catalogue manifest fixed in 0.1.4"`.
- **To finish:** `node src/cli/catalogue.ts build` (live; records the snapshot, writes
  catalogue.json), `check --offline --docs <strutvane-docs main> --record-known known-findings.json`,
  review the known-findings diff, `npm run ci`, commit, push; merge on green CI.
- `known-findings.json` on the live snapshot: 309 entries (manifest 248, docs 59, repos 2). Most
  manifest ones are add-on releases since 2026-12-29 whose description is over 60 characters (the
  build lists those with the source's text).

## `catalogue/1229-strata` (2026-12-29, agent for the account A coordinator): PR into `catalogue/1229-released-addons`, not merged

Goal: the Strata default switch (ADR-0024, RFC-0028 §4) takes Strata's catalogue entry from this source,
not from a hand-added entry in create-strutvane (create-strutvane#33 copies `catalogue.json` from here).

- **`source.json`:** new `strata` design (`@strutvane/design-strata`, released since `0.5`, framework
  `^0.5`, "Bold, clear and clean: ink outlines on paper (default)"). Crisp's description drops
  "(default)" and says what it is for: "Clean, minimal and business-first; good for dense data".
- **Live `build`** (npm, 2026-12-29 evening): adds design-strata 0.5.0 to `snapshots/npm.json`, and
  framework 0.5.9 (released 2026-12-29, GitHub Release v0.5.9) moves the 0.5 line to 0.5.9.
  50 packages (34 published), 6 in history.
- **design-strata 0.5.0's `strutvane` block** has catalogue fields without `"manifestVersion": 1`, so
  the source speaks for it (its description, 67 characters, would also be too long). `check` reports
  it; fix in design-strata's next release.
- **`snapshots/repos.json`** is not refreshed here: a live `check` run with a maintainer's `gh` login also
  records the org's private repositories, which must not land in this public snapshot. So offline `check`
  reports `strutvane-design-strata` as missing from the org until the nightly job (public repos only)
  records it. Every other `check` finding is unchanged, apart from design-strata's manifest note above.
- Gate: see the PR.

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

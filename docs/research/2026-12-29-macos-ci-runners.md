# macOS CI runners: why they block merges and releases, and what to change (2026-12-29)

**What this is:** research behind the strutvane-tooling draft PR `ci/macos-not-blocking`. It explains why macOS jobs on GitHub-hosted runners held up Strutvane merges and releases for hours in late December 2026, measures it from our own runs, and proposes a CI layout that keeps real macOS coverage without making anyone wait for it.

**Legend:**

- **[docs]**: GitHub documentation or changelog, read on 2026-12-29.
- **[ours]**: measured from our own GitHub Actions runs with `gh api` on 2026-12-29 (method in §2).
- **[oss]**: read from another project's workflow file on 2026-12-29.
- **[UNVERIFIED]**: a single secondary source, or an inference we could not confirm.

## 1. Summary

1. **Waiting, not failing.** In one week (22–29 Dec) across 11 of our repos, 630 macOS `verify` jobs were created. Half (312) ever got a runner. 219 (35%) were cancelled by GitHub without running a single step, with the annotation "The job was not acquired by Runner of type hosted even after multiple attempts" and "Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times" [ours]. When a macOS job did start, it finished in minutes (median 1.6 min, p90 10.3 min) [ours].
2. **No macOS-specific test failure that week.** All 15 macOS jobs that failed in the quality gate failed the same way on Linux and Windows too (mostly Dependabot dev-dependency bumps) [ours]. The historical macOS-only bugs (fsevents under `strict-allow-scripts`, `/var` vs `/private/var`) are real, but they are rare. The cost is the waiting.
3. **Two limits stack** [docs]:
   - our plan's cap of **5 concurrent macOS jobs**, shared by every repo in the org (~40 repos);
   - GitHub-side **macOS arm64 capacity**, which was short in December: jobs gave up after hours in the queue.
4. **Recommendation** (implemented as a draft PR in strutvane-tooling, §5):
   - stop running macOS on pull requests;
   - require it in the release run, on pushes to main of repos without releases, nightly and on manual runs;
   - make one aggregator job, `ci passed`, the only required check;
   - a nightly macOS run per repo opens an issue when it fails.
   Expected effect for this sample: about 80% fewer macOS jobs a week, and PRs no longer wait for macOS at all (§6).

## 2. Our own data [ours]

**Method.** For 11 repos (framework, auth, ui, create-strutvane, charts, dashboards, search, redis, design-vivid, observability, skeleton) we read every `CI` and `Release` run created since 2026-12-22 18:30 UTC (23 Dec 00:00 IST), with all re-run attempts (`gh api repos/<repo>/actions/runs/<id>/jobs?filter=all`). Snapshot: 2026-12-29 ~17:45 UTC.

- **Queue time** is the job's `started_at` minus `created_at`.
- **Run time** is `completed_at` minus `started_at`.
- A job **never got a runner** when it has no `runner_name` and no step ran.
- The scripts were throwaway, kept in the session scratchpad, not committed.

### 2.1 Queue and run times of `verify` jobs (minutes)

| Scope | OS | Jobs | Got a runner | Queue median | Queue p90 | Queue max | Run median | Run p90 | Never got a runner (ended) | Still queued at snapshot |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 29 Dec (IST day) | Linux | 210 | 208 | 0.1 | 3.3 | 16.8 | 3.8 | 10.4 | 2 | 0 |
| 29 Dec | Windows | 210 | 208 | 0.0 | 3.9 | 16.6 | 6.2 | 9.5 | 2 | 0 |
| 29 Dec | **macOS** | 184 | **72** | 13.0 | **93.0** | **176.9** | 8.8 | 11.3 | **57** (waited median 65 min, max 243) | **55** (oldest 235 min) |
| week | Linux | 672 | 670 | 0.1 | 2.1 | 16.8 | 2.7 | 10.0 | 2 | 0 |
| week | Windows | 672 | 670 | 0.0 | 1.4 | 16.6 | 3.5 | 9.1 | 2 | 0 |
| week | **macOS** | 630 | **312** | 7.0 | **94.3** | **317.3** | 1.6 | 10.3 | **263** (waited median 41 min, max 449) | 55 |

Linux and Windows queue maxima of ~17 min are the plan's 20-concurrent-jobs cap showing at peak times. It is a much smaller effect.

### 2.2 Why macOS jobs did not succeed (week, 630 jobs)

| Class | Count | Evidence |
|---|---:|---|
| (a) cancelled with 0 steps, never got a runner (capacity) | **219** | e.g. framework [job 161847347567](https://github.com/vishwajit-vm/strutvane-framework/actions/runs/52330300127/job/161847347567), queued 449 min then cancelled. In a sample of 30 such jobs across all 11 repos, 28 carry the "not acquired by Runner … capacity constraints" annotations and 2 were cancelled by hand. |
| (b) superseded while still queued (a newer push or a newer Release run in the same concurrency group) | **44** | e.g. framework Release [job 161429927166](https://github.com/vishwajit-vm/strutvane-framework/actions/runs/52203320030/job/161429927166), queued 263 min. A newer pending run replaces an older pending one in the release group; that is the intended behaviour, but the older one waited for nothing. |
| (c) timed out after starting | **0** | The longest macOS run was 12.7 min (framework), under the 20-minute timeout. |
| (d) quality-gate failure | **15** | **All 15 also failed on Linux and Windows in the same attempt**, so none is macOS-specific. 14 of the 15 are Dependabot dev-dependency PRs, e.g. [charts](https://github.com/vishwajit-vm/strutvane-charts/actions/runs/52185287616/job/161372053594), [ui](https://github.com/vishwajit-vm/strutvane-ui/actions/runs/52123793761/job/161174494882), [dashboards](https://github.com/vishwajit-vm/strutvane-dashboards/actions/runs/52185260975/job/161371965861). |
| (e) setup or network failure (npm ci, setup-node) | **0** | — |
| cancelled while running (by hand) | 1 | framework [job 161575283910](https://github.com/vishwajit-vm/strutvane-framework/actions/runs/52248896384/job/161575283910) |
| still queued at the snapshot | 55 | — |

There were no macOS-specific test flakes in the sample, so there is nothing to fix in package tests. For comparison, the real red runs that week were on Linux (42 failures) and Windows (30): for example framework's Windows × Node 26 legs and Linux-only database suites. They are out of scope here.

### 2.3 What macOS cost a PR or a release

These are runs where all Linux and Windows `verify` legs were green on the first attempt.

| Run kind | Runs | Linux + Windows green after (median / p90) | macOS Node 24 green after (median / p90 / max) | macOS **not** green on the first attempt |
|---|---:|---|---|---:|
| Pull request CI | 134 | 6.9 / 11.8 min | 12.5 / 117.7 / 327.1 min (n = 55) | **79 (59%)** |
| Release | 39 | 3.3 / 42.1 min | 27.3 / 108.3 / 212.4 min (n = 12) | **27 (69%)** |

So on most PRs, the required macOS check either needed a manual re-run or was still queued when Linux and Windows were long green. The same holds for most release runs, and nothing is staged until the macOS job is green.

### 2.4 Where the macOS jobs came from (week)

| Trigger | Node 24 | Node 26 | Total |
|---|---:|---:|---:|
| `CI` on pull requests | 241 | 211 | **452 (72%)** |
| `CI` on pushes to main | 44 | 38 | 82 (13%) |
| `Release` (calls `CI`) on pushes to main | 51 | 45 | 96 (15%) |

- **Node 26 on macOS is still running.** tooling#15 excluded macOS × Node 26 in the canonical CI on 28 Dec, but the package repos have not received that sync yet: auth#46 and the other sync PRs are still open.
- **macOS runs twice per merge in repos with releases enabled:** once in the push-triggered `CI` run and once inside the `Release` run.

## 3. GitHub facts [docs]

- **Concurrency limits**, standard GitHub-hosted runners ([Actions limits](https://docs.github.com/en/actions/reference/limits), read 2026-12-29):
  - Free: 20 jobs in total, of which at most **5 macOS**;
  - Pro: 40 / 5;
  - Team: 60 / 5;
  - Enterprise: 500 / 50.
  - "The maximum concurrent macOS jobs is shared across standard GitHub-hosted runners and GitHub-hosted larger runners." GitHub Support can raise the limits.
  - The page does not say whether the limit is per org or per repo. Our data (every repo waiting at the same times) fits **one shared pool for the org** [UNVERIFIED as a documented rule].
  - Moving to Team would not raise the macOS cap.
- **Labels for public repos** ([GitHub-hosted runners reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), read 2026-12-29):
  - `macos-latest`, `macos-15` and `macos-26`: arm64 (M1), 3 vCPU, 7 GB RAM;
  - `macos-15-intel` and `macos-26-intel`: Intel x64, 4 vCPU, 14 GB.
  - The page warns: "During periods of high demand, jobs that run on macOS runners may take longer to start."
- **`macos-latest` is macOS 26 arm64.** The migration from macOS 15 started 2026-06-15 and took 30 days ([changelog 2026-05-14](https://github.blog/changelog/2026-05-14-github-actions-upcoming-image-migrations); completion not separately announced [UNVERIFIED]).
- **macOS 14 was retired** on 2026-11-02, after brownouts in October. GitHub warned that capacity for the retiring image could be reduced beforehand ([changelog 2026-10-01](https://github.blog/changelog/2026-10-01-github-actions-macos-14-runner-image-retirement/)). The current arm64 labels are `macos-latest` (`macos-26`) and `macos-15`.
- **Intel macOS ends** when the macOS 15 image retires in fall 2027 ([changelog 2025-09-19](https://github.blog/changelog/2025-09-19-github-actions-macos-13-runner-image-is-closing-down/)). Moving to `-intel` labels to dodge arm64 queues would only be a stopgap. It is also untested for us, and Intel and arm64 may draw on different capacity [UNVERIFIED].
- **Timeouts and queues.** A job may run for 6 hours on a GitHub-hosted runner. The documented 24-hour queue limit is for self-hosted runners; for hosted runners we observed GitHub giving up after up to ~7.5 hours [ours]. `timeout-minutes` limits run time only, not queue time.
- **Required checks and skipped jobs** ([troubleshooting required status checks](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks), read 2026-12-29):
  - a job **skipped by its `if` condition reports "Success"**;
  - a workflow skipped by path or branch filters leaves the check **"Pending"** and blocks the merge ("Avoid requiring workflows that can be skipped");
  - successful states are `success`, `skipped` and `neutral`.
  - So an aggregator job must use `always()`, and path filters on a required workflow are a trap.
- **YAML anchors** (`&` / `*`) are supported in workflow files since 2025-09-18; merge keys (`<<`) are not ([changelog 2025-09-18](https://github.blog/changelog/2025-09-18-actions-yaml-anchors-and-non-public-workflow-templates/)).
- **Merge queue** needs a `merge_group` trigger on every workflow that reports a required check ([managing a merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)). Plan availability for public org repos is not stated on that page [UNVERIFIED].
- **githubstatus.com, December 2026:**
  - Actions incidents on 2 Dec (16:26–20:51 UTC, webhooks and Actions), 4 Dec (01:00–02:30), 7 Dec (19:29–20:09) and 10 Dec (17:16–17:32);
  - **no incident was declared for the macOS queueing of 22–29 Dec**: the capacity shortfall showed only as job annotations.
  - Source: the status API `https://www.githubstatus.com/api/v2/incidents.json`, read 2026-12-29.

## 4. What other large Node projects do [oss]

| Project | macOS on PRs? | Pattern |
|---|---|---|
| [vitejs/vite](https://github.com/vitejs/vite/blob/main/.github/workflows/ci.yml) | one leg | Linux × Node 20/22/24/26; macOS and Windows on **one Node version only** (26). `cancel-in-progress: true`. Docs-only changes skip tests through a "changed files" job, not path filters. Required checks are aggregator jobs ("Build & Test Passed or Skipped" / "… Failed"). |
| [vitest-dev/vitest](https://github.com/vitest-dev/vitest/blob/main/.github/workflows/ci.yml) | one leg | "macOS runs one e2e leg as an Apple-hardware smoke; unit/coverage are redundant". A comment says one job "runs on ubuntu to keep macOS under its ~5 concurrent-runner limit". `cancel-in-progress: true`. |
| [fastify/fastify](https://github.com/fastify/fastify/blob/main/.github/workflows/ci.yml) | full | macOS × Node 24/26 on every PR, `paths-ignore` for docs and `*.md`, cancel superseded runs. |
| [nodejs/undici](https://github.com/nodejs/undici/blob/main/.github/workflows/ci.yml) | full | Node 22/24/25/26 × Linux/Windows/macOS on PRs (the Node.js org; its plan and limits may differ [UNVERIFIED]). |

The common thread among projects that hit the cap: **macOS is a smoke leg on one Node version, not a matrix dimension**, superseded runs are cancelled, and the required check is an aggregator.

Teams that need macOS on every PR at scale move off the shared pool. Options are self-hosted Mac runners (TomTom reported p90 queue falling from about 90 to under 15 minutes with its own controller, [engineering.tomtom.com](https://engineering.tomtom.com/macos-actions-runner-cotroller/) [UNVERIFIED figures]) or a paid third-party runner. Both cost money and add operations work, so they are not proposed here.

## 5. Recommendation (tooling draft PR `ci/macos-not-blocking`)

Already done before this note:

- macOS on Node 24 only (tooling#15, merged 28 Dec, not yet synced: §2.4);
- `cancel-in-progress` for pull-request runs (already in the canonical CI).

The draft PR adds:

1. **`verify` is Linux + Windows × Node 24/26.**
2. **`verify-macos`** is a separate job with the same steps (YAML anchor, so it can't drift), Node 24, named **`verify (macos-latest, node 24)`**, the name the ruleset already requires. It runs:
   - in the **release run** (`github.workflow == 'Release'`): nothing is staged without a green macOS run;
   - on the **nightly** schedule (00:23 UTC = 05:53 IST) and on **manual** runs. To check one PR on macOS before merging: `gh workflow run ci.yml --ref <branch>`;
   - on **pushes to main in repos without releases** (skeleton, tooling). Where releases are enabled, the Release run covers the push, so macOS no longer runs twice per merge.
   - It is **skipped on pull requests**. A job skipped by `if` reports success, so PRs stop waiting even before the ruleset changes.
3. **`ci passed`** is an aggregator: `if: always()`, `needs:` every gate, and it runs `check-gates.mjs`. Every gate must be `success`. Only `verify-macos` may be `skipped`, and only when the run is not a release, nightly or manual run. It fails closed on unknown results and on a malformed input.
4. **`nightly-report`** runs on the schedule only, when `ci passed` failed. It opens or comments on one "Nightly CI failed on main" issue, with `issues: write` on that job only.
5. **Release fallback.** When the macOS job in a release run never gets a runner, nothing is staged. The fallback is `gh run rerun <id> --failed`, **never a skip**: there is no switch that releases without macOS. Staging still waits for the lead's 2FA approval anyway, so a delayed release run costs no one's time.

**Ruleset step (the lead's decision, not done by the PR):** in each repo's "Protect main" ruleset, replace the required checks `verify (ubuntu-latest, node 24)`, `verify (windows-latest, node 24)` and `verify (macos-latest, node 24)` with the single check **`ci passed`**. Keep `security (audit, secrets)` where it is required today. It is redundant, because `ci passed` needs it, but harmless. Do this only after the sync PR has merged in that repo, otherwise the check never appears and PRs wait.

**Considered and not chosen:**

- *Path filters* would leave required checks pending (§3).
- *`continue-on-error` on macOS* would make a real macOS failure invisible in releases.
- *Merge queue with macOS only in the queue* would still put every merge behind the five-slot pool.
- *Intel labels* retire in 2027, and capacity is unverified.
- *Self-hosted Mac runners* cost money and operations work.

## 6. Expected effect

For the measured week and these 11 repos, the macOS job count drops from 630 to roughly 130:

- 452 PR jobs → 0 (manual opt-in only);
- 82 push-CI jobs → only skeleton-type repos without releases (single digits);
- 96 Release jobs → about 51 (the Node 26 half disappears);
- nightly adds about 11 a night (77 a week), at 05:53 IST.

That is roughly **80% fewer macOS jobs**, and most of the rest run at night or in release runs that nobody watches.

Time saved per PR:

- the merge no longer waits for the macOS leg: **median about 6 minutes, p90 about 106 minutes, worst case about 5.4 hours** (§2.3);
- for the **59% of PRs** whose macOS job never went green on the first attempt, it also removes a manual re-run and a second wait (median 41 min before GitHub gave up).

Release runs keep the wait, but against a pool that is about 80% emptier.

**Trade-off:**

- a macOS-only bug can now land on main and is caught by the release run or the nightly issue, not before the merge;
- risky PRs (file watching, paths, install scripts) can opt in with a manual run;
- org-wide (~40 repos), the nightly run puts about 40 macOS jobs and about 360 small Linux/Windows jobs into the morning pool for roughly 1–1.5 hours. If that collides with morning work, change the cron to weekly (`'23 0 * * 1'`).

## 7. Open points

- The lead: ruleset change (§5) per repo, after each repo's sync PR merges.
- Supersede auth#46 and the other open "macOS on Node 24" sync PRs with one sync of the new canonical files.
- After a week of nightly runs, re-measure with the same method and compare.

# RFC-0026: Access tokens for developer tools (`INSPECTOR_TOKEN`, aligned with `LOG_VIEWER_TOKEN`)

- **Status:** Accepted (2026-12-28, delegated by the project lead; decision #158). Revised 2026-12-15 after a security review and 2026-12-28 after an architecture review (changelog at the end)
- **Created:** 2026-12-15
- **Affects:** `@strutvane/inspector` (new token access), `@strutvane/log-viewer` (aligned to the same rules), `@strutvane/observability` (shares the comparison rule only), `@strutvane/framework` (two small devkit/core helpers, proposed), create-strutvane (Ready-box text)
- **Amends:** [RFC-0012](0012-inspector.md) §6 (access) and [RFC-0004](0004-logs-package.md) §6–§7 (viewer token and its `.env` key). Both are accepted; each carries a pointer to this RFC, which is now in force for §6/§7 of RFC-0004 and §6 of RFC-0012.
- **Source:** acceptance run 2026-12-13 (Docker): **D-07**, "the inspector's local mode never opens in Docker mode", and the log-viewer part of **D-10** (`packages/_work/_acceptance/ACCEPTANCE-2026-12-13-docker.md`, local). STATE.md "Still open": "`INSPECTOR_TOKEN` (RFC amendment)" and "the Ready box should tell Docker users the log-viewer/inspector need a token or gate".

## Summary

A developer tool served by the app should be reachable from the developer's own browser when the app runs in Docker, without signing in through `@strutvane/auth` and without weakening local mode. The inspector and the log viewer are both such tools.

This RFC gives both tools the **same token mechanism**:

- **One secret per tool in `.env`:** `INSPECTOR_TOKEN`, `LOG_VIEWER_TOKEN`. The installer generates it, 32 random bytes, and it never goes into `.env.example`.
- **Two ways to present it:** `Authorization: Bearer <token>` for scripts, or a short-lived, path-scoped, HttpOnly session cookie that a browser gets once from a small sign-in form.
- **Comparison:** constant time.
- **Never logged.**
- **Rotation:** one command.
- **CSRF on every state-changing request made with the cookie.**
- **What it unlocks:** exactly what local mode unlocks, and never more. Like local mode, it works only with `APP_ENV=local` unless the app names other environments explicitly (§4). A token never overrides a gate the app bound, and it never switches the inspector on in production.

## Motivation

- **Local mode refuses Docker on purpose.** A published port reaches the container from the bridge gateway (for example `172.18.0.1`), not from loopback. Whether that gateway stands for the developer's laptop or the whole network depends on how the port is published on the host, which the container can't see. Docker Desktop, rootless Docker and Podman also deliver LAN clients from that same address. So the inspector's `access.ts` deliberately has no gateway exception, and since 0.2.1 the provider warns at boot when `STRUTVANE_IN_CONTAINER=1`. This RFC keeps that decision and adds a credential instead of an address rule.
- **Binding a gate needs auth.** Without `@strutvane/auth` (or before the developer has made a platform user with the exact `inspector.view` grant), a Docker user can't open the inspector at all.
- **The log viewer already has a token, and both tools should feel the same.** Its rules differ in small ways that matter, though:
  - the installer writes it empty;
  - it accepts 16 characters (observability's metrics token requires 32);
  - a wrong token gets 401, which tells a scanner the tool exists;
  - the sign-in form is offered on any host name;
  - the CSRF token is per process, not per session;
  - RFC-0004 calls the key `LOGS_VIEWER_TOKEN`, but the package reads `LOG_VIEWER_TOKEN`.

## Design

### 1. Naming and generation

| Tool | `.env` key | Written by |
|---|---|---|
| inspector | `INSPECTOR_TOKEN` | `node strut add inspector` / `install:inspector` |
| log-viewer | `LOG_VIEWER_TOKEN` (unchanged; RFC-0004's `LOGS_VIEWER_TOKEN` is corrected to it) | `node strut add log-viewer` / `install:log-viewer` |
| observability | `OBSERVABILITY_METRICS_TOKEN` (unchanged: it opens one machine endpoint, not a tool, so the name says which) | unchanged |

- **Pattern:** `<PACKAGE>_TOKEN` for a token that opens a whole tool, next to the tool's `<PACKAGE>_ENABLED`. Both keys sit in the same `.env` block.
- **Generation:** the installer declares the key with `secret: true`. The framework's devkit already turns that into 32 crypto-random bytes, base64url (43 characters), written to `.env` only, while `.env.example` gets the key with an empty value and the comment (`devkit/env-editor.ts`). No package generates secrets itself. Re-running the installer never overwrites an existing value (`InstallEnv.add` keeps existing keys).
- **Minimum length: 32 characters** for every tool (observability's rule today). A configured token that is shorter is treated like this:
  - **inspector:** a boot error when `config/inspector.ts` sets it explicitly; ignored with one boot warning when it comes from `.env`, and token access stays off (fail closed);
  - **log-viewer:** 16–31 characters keep working in the next minor with a boot warning saying to run `node strut log-viewer:token`; they are refused from the minor after that, the same way as for the inspector.
- **The installer never prints the value.** It says: "a token was written to `.env` as INSPECTOR_TOKEN; open `<path>/login` and paste it".

### 2. Presenting the token

1. **Header:** `Authorization: Bearer <token>`, for curl, scripts and API clients.
   - **Why not a custom header:** `Authorization` is already redacted everywhere, and nothing new has to be added to every redaction list:
     - framework `DEFAULT_SENSITIVE_KEYS` contains `authorization` and `token`;
     - the inspector's header allow-list refuses it;
     - log records never carry headers.
   - **With `@strutvane/auth` installed:** a bearer that is not a personal access token resolves to no actor (auth's native engine never falls back to the cookie for a bearer request). Token access does not need an actor, so the two don't clash. A request can't carry both a PAT and a tool token; the tool token wins only where the tool is served.
2. **Browser:** `GET <path>/login` shows a minimal form (no scripts, strict CSP with a nonce, `form-action 'self'`, `frame-ancestors 'none'`), and `POST <path>/login` with `token=<token>` (form or JSON body) sets the session cookie and redirects (303):
   - inspector: to `<path>/api/entries` (see §4 for why the admin screen is not the target yet);
   - log-viewer: to its page.

   **The token is never read from the URL.** A `?token=` parameter is ignored, never accepted, because query strings end up in browser history, `Referer` headers and proxy logs. A malformed JSON body is answered with a generic message: the parse error is caught on the spot and never reaches a log, the exception reporter or the inspector, because recent V8 `JSON.parse` messages quote part of the input (the token). One test sends a malformed body and scans everything recorded.
3. **The session cookie** (the log viewer's design, made uniform):

   | Attribute | Value |
   |---|---|
   | Name | `sv_inspector_session` / `sv_log_viewer_session` |
   | Flags | `HttpOnly; SameSite=Strict; Path=<path>`, and `Secure` when the request is https |
   | Lifetime | `Max-Age` 8 h |
   | Value | `<expiresMs>.<nonce>.<HMAC-SHA256(k, "<tool>:session:" + expiresMs + "." + nonce)>`, with a 16-byte random `nonce` per sign-in (so two sessions never share a value, and the CSRF token of §5 differs per session) |
   | Key | `k = HMAC-SHA256(token, "strutvane:<tool>:session:v1")` |

   - The `__Host-` prefix is not used, because it requires `Path=/` and we scope the cookie to the tool's path.
   - The key is derived from the token, so **rotating the token ends every session at once**. Nothing is stored on the server.
   - `POST <path>/logout` clears the cookie (CSRF-checked, §5). It cannot revoke a copied cookie: nothing is stored on the server, so a stolen cookie works until it expires (8 h) or the token is rotated (§6). That trade-off is deliberate for a developer tool; rotation is the revocation.
   - The path scope keeps the cookie off the app's other requests. It is **not** a security boundary: script running anywhere on the same origin (an XSS in the app) can still call the tool with it.

**When the form is offered.** Only when all of these hold; otherwise `GET <path>/login` is the app's 404 like every other refusal:

- token access is possible: a valid token is configured and **no gate is bound**;
- the client passes the IP allow-list, if one is set;
- the `Host` header is a loopback name (`localhost`, `127.0.0.1`, `[::1]`, any port) or the host of `APP_URL`.

The host rule keeps the form, which is proof that the tool exists, from showing up to DNS-rebinding pages and to casual scanners that use the bare IP. It only hides: a client on the network can send `Host: localhost` itself, which is why the form is never the protection (the token is). The Docker case (`Host: localhost:3002`) passes it.

### 3. Comparing and never logging

- **Comparison:** both sides are hashed with SHA-256 and compared with `timingSafeEqual`, so neither content nor length leaks through timing (the log viewer's `safeEqual`). Bearer parsing follows observability's `bearerMatches`: one scheme, case-insensitive, header length capped.
- **Never logged or echoed:**
  - error messages and problem details never contain the presented or configured value;
  - `node strut doctor` reports `set` / `empty` / `too short`, never the value;
  - the manifest and screen registrations never carry it;
  - the inspector records neither the `Authorization` nor the `Cookie` header (refused by its allow-list) nor any body, so a login request is recorded as its path only;
  - framework request logging records the path without the query string.
- **Rate limit:** at most **10 failed attempts per minute per client address** (`clientAddress`; one shared bucket when it is unknown). This covers a wrong bearer and a wrong form token. A cookie with a bad or stale signature (for example after a rotation) is not counted: the answer clears it (`Max-Age=0`) and refuses, so a screen polling with an old cookie can't lock its developer out. A valid bearer or cookie is never blocked by the limit, only new token presentations are. In Docker every host-side client shares the gateway address, so another machine that reaches the port can block new sign-ins for up to a minute; the window is kept short for that reason. The counter lives in the framework rate-limit store (`RateLimitStoreToken`) when it is bound, otherwise in a bounded in-process limiter. Over the limit, a bearer or cookie request gets the app's **404**, like every other refusal (§4), so a scanner can't learn from the status that the tool exists. Only `POST <path>/login`, where §2 offers the form, answers `inspector_rate_limited` / `log_viewer_rate_limited` (429) with `Retry-After`. A stale cookie is cleared (`Max-Age=0`) only on a request that passes the §2 host rule and the IP allow-list, so the clearing header is never a tell either. Only wrong credentials count; requests without a credential don't. The random 43-character default makes guessing pointless anyway; the limit protects hand-chosen tokens.

### 4. What a valid token unlocks, and in which order

The decision order is the same for both tools. The first rule that applies decides:

1. **Cross-site browser request** (`Sec-Fetch-Site` present and not `same-origin`/`none`): refused (inspector today; the log viewer adds it for reads, it already has it for writes).
2. **IP allow-list,** when configured (the log viewer today; the inspector may add `ipAllowList` with the same semantics): outside it, refused.
3. **A bound gate is the only rule** (`InspectorGateToken` / `LogViewerGateToken`). A token is ignored while a gate is bound. An app that chose who may see debug data must not have that choice widened by a secret in `.env`.
4. **Local mode.** The inspector's rules are unchanged: a loopback peer, a loopback `Host` header and URL host, no forwarding headers, no trusted proxies, and `APP_ENV=local`. The log viewer's local mode is looser today: it admits a request whose peer is unknown on the `Host` check alone, and it checks neither forwarding headers nor `TRUST_PROXY`, so a tunnel on the same machine that forwards with `Host: localhost` opens it. This RFC aligns the log viewer with the inspector's rules (an unknown peer is refused), which is also the open STATE item "log-viewer unknown-peer Host-only fallback".
5. **Token:** a valid bearer or session cookie **and** an environment where token access applies: `APP_ENV=local`, or one the app lists explicitly (`token.environments` in `config/inspector.ts` / `config/log-viewer.ts`, for example `['local', 'staging']`). The installer generates a token in every new app, so a `.env` copied to another server must not open the tool there by accident. Production always needs a gate for the inspector (`INSPECTOR_ALLOW_PRODUCTION` does not make the token valid there unless `production` is listed too, and the boot warns when it is). The environment condition belongs to this step only: it never refuses access that a bound gate (step 3) or local mode (step 4) admits.
6. **Otherwise refused.**

"Refused" is always the app's own 404, whether the credential is missing, wrong or expired, and also when the failure limit is reached (§3). Today the log viewer answers 401 for a wrong token; that changes to 404. The one exception is `POST <path>/login`, which is only reachable where §2 offers the form: a wrong token re-shows the form with an error (401), a malformed body is 400, and the failure limit is 429.

**Codes** (RFC-0003: lowercase `snake_case`, messages from each tool's catalog, never echoing the presented value):

| Code | Status | When |
|---|---|---|
| `inspector_token_invalid` / `log_viewer_token_invalid` | 401 | `POST <path>/login` with a wrong token (the form re-shown) |
| `inspector_login_invalid` / `log_viewer_login_invalid` | 400 | `POST <path>/login` with a body that is not a form or JSON object with one string `token` (never logged) |
| `inspector_rate_limited` / `log_viewer_rate_limited` | 429 | `POST <path>/login` over the failure limit, with `Retry-After` |
| `inspector_csrf_failed` / `log_viewer_csrf_failed` | 403 | an admitted caller's unsafe request without a valid CSRF token or same-origin proof (§5) |

**What it unlocks:** exactly what local mode unlocks.

| Tool | A valid token gives |
|---|---|
| inspector | The read-only JSON API (`GET`/`HEAD` entries). **Not the admin screen yet:** the cookie is scoped to `<path>`, so the request that builds the ui manifest never carries it and the screen's `visible` check can't see a token session. Widening the cookie to `Path=/` is refused (it would ride on every app request). The screen follows once ui can ask a tool whether a session is open, by fetching `<path>/api/session` itself (a small RFC-0016 follow-up); until then a token user reads the JSON or uses the log viewer's own page |
| log-viewer | Its page, tail, search, download and clear (clear stays CSRF-checked, §5) |

**What it never does:**

- switch the inspector on (`INSPECTOR_ENABLED`) or let it run in production (`INSPECTOR_ALLOW_PRODUCTION` rules are unchanged);
- make the caller an actor;
- grant tenant scope: a token holder is a platform-level viewer, which is why the token is a secret for developers and operators only.

### 5. CSRF

- **Bearer requests** need no CSRF token: browsers never attach the header on their own.
- **Every mode keeps a CSRF check on unsafe methods**, not just token sessions: local mode and gate mode have no tool cookie and (in gate mode) maybe no token to derive a key from. There, the tool uses the framework's own CSRF protection for signed-in requests where it applies, else a per-process random token as the log viewer does today, always together with the `Origin`/`Sec-Fetch-Site` check.
- **Cookie sessions:** every unsafe method (`POST`, `PUT`, `PATCH`, `DELETE`) needs both of these:
  1. an `Origin` that equals the app origin, or else a `Sec-Fetch-Site` of `same-origin`;
  2. `X-CSRF-Token` equal to `HMAC-SHA256(k, "csrf:" + <cookie value>)`, which `GET <path>/api/session` returns to an admitted caller.

  For token sessions, the session-bound value replaces the log viewer's per-process token: it survives restarts, dies with the session, and can't be replayed under another session (the nonce of §2 makes every session's value different).
- **`POST <path>/login`** checks `Origin`/`Sec-Fetch-Site` and accepts only form or JSON content types (login CSRF).
- **inspector:** it has no state-changing endpoint in 0.2. Any it adds later (`DELETE <path>/api/entries`, prune) must follow this section, and `logout`, the one it adds now, does.

### 6. Rotation

- `node strut inspector:token` and `node strut log-viewer:token` generate a new 32-byte value and **replace** the one in `.env` (the only command that may overwrite it).
  - They print no secret, only the key name.
  - `--show` prints the value once to an interactive terminal (refused when stdout is not a TTY or `CI` is set).
- The effect: every bearer client and every cookie session is out at the next restart of the server (whether `npm run dev` restarts by itself on a `.env` change is not assumed here *(unverified)*; the command says to restart).
  - In Docker mode, `.env` reaches the container through the bind mount since create-strutvane 0.5.2 (D-06 removed `env_file`), so a server restart is enough.
- Both commands need a devkit helper that does not exist yet, `replaceEnvSecret(root, key)`, because `InstallEnv.add` never overwrites (§8). Until it ships, the commands print the manual step instead of editing the file.

### 7. UX: the same words in both tools

- **Boot (Docker):** when `STRUTVANE_IN_CONTAINER=1`, `APP_ENV=local`, no gate is bound and token access is possible, one `info` line per tool: "open http://localhost:<port><path>/login and paste <KEY> from .env". When no token is set, the inspector's existing warning gains "or set INSPECTOR_TOKEN (node strut inspector:token)".
- **create-strutvane Ready box (Docker mode):** per picked tool, one line: "Inspector: http://localhost:3002/_strutvane/inspector/login (token: INSPECTOR_TOKEN in .env)". The installer never prints the value.
- **`node strut doctor`:** per tool, whether token access is possible and why not (gate bound, token empty or too short).

## Changes each package needs

| Package | Changes |
|---|---|
| **inspector** (minor) | `settings.token` (from `INSPECTOR_TOKEN`; the length rules of §1) and `token.environments`; token mode in `access.ts` at step 5 of §4; `GET/POST <path>/login`, `POST <path>/logout`, `GET <path>/api/session`; session cookie and CSRF (§2, §5); failure rate limit and `inspector_rate_limited` (429); the screen unchanged (§4 table); the installer adds `INSPECTOR_TOKEN` with `secret: true`; the `inspector:token` command; the boot message (§7); README and RFC-0012 §6. Tests: Docker-shaped requests (gateway peer, `Host: localhost:3002`) with and without the token; wrong token, missing token and expired cookie all give 404; the 401 form only where offered; a bound gate ignores the token; activation is never changed by a token; constant-time compare (existing timing test pattern); the token never appears in entries, logs or problems (a scan over everything recorded during the suite); rate limit; CSRF on logout; `?token=` ignored; fuzzing of the cookie parser |
| **log-viewer** (minor) | The installer writes `LOG_VIEWER_TOKEN` with `secret: true` instead of empty; `token.environments` (§4 step 5, with the one-minor grace of the compatibility section); local mode aligned with the inspector's (§4 step 4); minimum 32 characters (16–31 warn for one minor, §1); a wrong credential gives 404, not 401 (except the login form); the form is offered only on loopback or `APP_URL` hosts (§2); `Sec-Fetch-Site` on reads; a CSRF token derived from the session for token sessions, kept in every other mode (§5); malformed JSON login bodies never logged (§2); the failure rate limit; `Secure` on https; the `log-viewer:token` command; the boot message (§7). Tests matching the inspector's list. Separate and still open: **D-10** (the viewer answers 404 even with a valid token against framework 0.5), which needs its own reproduction and fix |
| **observability** | No behaviour change. It moves to the shared comparison helper once the framework exports it (§8) |
| **framework** (follow-up, its own RFC) | `@strutvane/framework/devkit` `replaceEnvSecret(root, key)` (writes a new generated secret over an existing key, `.env` only, atomically). `@strutvane/framework/core`: `compareSecret(a, b)` and `toolSession` helpers (sign/verify the cookie, derive the CSRF token) so three packages stop carrying copies (ecosystem rule: no duplicated logic). These are public API, so their signatures, failure behaviour and tests are defined in a short framework RFC (in the style of RFC-0029) before they ship ([strutvane-framework#87](https://github.com/vishwajit-vm/strutvane-framework/issues/87)). Until then each package keeps its own copy, written to this RFC; as in RFC-0029 §4.4, the framework helper first passes a parity test against each copy, then the copies are deleted |
| **create-strutvane** (patch) | The Ready-box lines of §7 for Docker mode; nothing else (the add-on installers generate the tokens) |
| **hub** | Pointers in RFC-0012 §6 and RFC-0004 §6/§7, and docs/12 §3.8 (this PR); integration map: no new connection (it is HTTP, mechanism 6) |

## Threat model (additions)

| Threat | Mitigation |
|---|---|
| Token leaks through history, logs or `Referer` | Never in URLs; `Authorization` and `Cookie` redacted or refused everywhere; never printed by the installer, `doctor` or errors |
| Token guessing | 32-byte random default, 32-character minimum, constant-time compare, 10 failures per minute per address |
| Cross-site use of a browser session | `SameSite=Strict` cookie, `Sec-Fetch-Site` check, CSRF token bound to the session on every unsafe method, login CSRF check |
| Discovering that a tool exists | Every refusal is the app's 404; the login form only on loopback or `APP_URL` hosts and only where token access is possible |
| A token widening a deliberate gate | A bound gate is the only rule (§4); the token never makes an actor or changes activation |
| A token copied into another server's `.env` | Token access works only in `local` or the environments the app lists (§4 step 5). The log viewer's operators who use the token in production list `production` explicitly, and the boot says so |
| A stale token after a laptop is shared | `*:token` rotation ends every session and bearer at once (key derived from the token) |

## Compatibility & migration

- **inspector:** additive. Existing apps get no token until they run `node strut inspector:token` (or re-run the installer, which adds the missing key).
- **log-viewer:**
  - **401 → 404 for a wrong token** changes behaviour only for clients that relied on the status.
  - **Short tokens** are warned for one minor, then refused.
  - **Empty tokens** keep token access off, as today.
  - **Existing cookie sessions** end once, on upgrade, because the cookie format changes.
  - **Token access outside `APP_ENV=local`** now needs `token.environments`. RFC-0004 meant the token for operators in production, so for one minor a log viewer that sees a token outside `local` without the setting keeps honouring it and warns at boot with the one-line fix; after that it refuses.
  - **Local mode** refuses an unknown peer, forwarding headers and trusted proxies, as the inspector does.

## Alternatives

1. **Trust the Docker gateway in local mode when `STRUTVANE_IN_CONTAINER=1` and the compose file publishes on `127.0.0.1` only** (suggested in the D-07 report). Rejected: the container can't verify the host-side binding, a hand-edited compose or another runtime breaks the assumption silently, and Docker Desktop delivers LAN clients from the same gateway address.
2. **Require `@strutvane/auth` plus a gate.** Kept as the production answer (and the only rule once a gate is bound), but too heavy for "I just want to see my queries in Docker".
3. **A custom header (`X-Strutvane-Token`).** Rejected: it would need adding to every redaction list, and `Authorization` already gets the right treatment everywhere.
4. **Token in the URL (`?token=`) for one-click links.** Rejected: query strings leak.
5. **Separate tokens for reading and clearing (log-viewer).** Deferred: clear is already CSRF-checked and refused for scoped viewers; a second secret adds friction without a clear threat.

## Open questions (answered 2026-12-28)

Answered on 2026-12-28 by the coordinator on the project lead's delegation ("wherever you need my permission … I approve"), taking the RFC's own proposals (decision #158).

1. How should `@strutvane/ui` learn that a path-scoped tool session is open?
   - **Decision:** the proposed `session` endpoint: a screen entry may name `<path>/api/session`, which the ui fetches itself, through a separate RFC-0016 amendment. Until it lands, the login redirects to the JSON API. Why: the cookie stays path-scoped (never `Path=/`), and the manifest request needs no new credential.
2. Should `token.environments` default to `['local']` only?
   - **Decision:** `['local']` (fail closed). A staging app without auth adds one explicit line. Why: the installer writes a token into every new app, so a copied `.env` must not open a tool on another server.
3. Should one `STRUTVANE_TOOLS_TOKEN` open every developer tool?
   - **Decision:** no; one key per tool. Why: a leaked log-viewer token must not open the inspector, and rotation stays per tool.

## Changelog

- 2026-12-15: draft, revised after a security review.
- 2026-12-28: **accepted** on the project lead's delegation (decision #158) after an architecture review: the environment rule moved into the token step, so it never overrides a gate or local mode; over the failure limit only the login form answers 429 and everything else is the app's 404; a stale cookie is cleared only behind the host and allow-list rules; codes named (`*_token_invalid`, `*_login_invalid`, `*_rate_limited`, `*_csrf_failed`); the framework helpers moved to a follow-up framework RFC (strutvane-framework#87) with parity before deletion; RFC-0004 §7, RFC-0012 §6, docs/12 §3.8 and docs/17 §7 updated; open questions answered.

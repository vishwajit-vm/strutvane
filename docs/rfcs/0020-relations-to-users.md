# RFC-0020: Relations to users (author pickers and `?include=author`) through a user directory
- Status: Draft
- Created: 2026-12-13
- Affects: framework (a read-only `DirectoryController`, the boot check for internal tables, `resources.json`, `?include=`, foreign-key checks on writes, the manifest), auth (a users directory served at `/api/users`, its tenancy fence and limiter, `config/auth.ts`), ui (the sidebar hint, the picker when it has no target), skeleton (`UserPolicy`, `config/auth.ts`), create-strutvane (re-vendor)
- Amends: [RFC-0009](0009-model-relations-in-resources.md) §2 (relations to internal tables), [RFC-0001](0001-contracts-v0.md) (`ResourceDescriptor.ui`, additive)
- Source: acceptance run 2026-12-12, defect **J-06** (`packages/_work/_acceptance/ACCEPTANCE-2026-12-12.md`, local); the open question in framework `release/0.5.0` `NEXT.md` ("Open question (J-06, needs a decision beyond RFC-0009)")

## Summary

An app table with a foreign key to `users` (`posts.author_id`) gets a working **author picker** and a working **`?include=author`**, but only through a **user directory**: a read-only resource that `@strutvane/auth` serves at `/api/users`.

The directory is the only way an app request can read a `users` row:
- it shows a fixed allow-list of fields (`id` and `name` by default; `email` only when the app opts in), never password hashes, tokens, 2FA secrets or recovery codes;
- auth adds a **tenancy fence** that the app's policy can't widen: inside a team, only that team's members exist;
- the app's own `UserPolicy` decides `viewAny`, `view` and the list scope, deny by default.

Includes, the picker and the foreign-key check on writes all go through the directory. A user the actor can't see answers exactly like a user that doesn't exist: absent from lists and includes, 404 on show, and 422 `not_found` when a write names it. So a write can't be used to test whether an id belongs to another tenant.

The manifest describes the directory as a normal resource with a new hint, `ui.navigation: false` (no sidebar entry), and points `relation.target` at it. Without the directory (no auth, or `directory: false`), nothing changes: framework 0.5's behaviour for J-06 stays.

## Motivation

`users` is an internal table, and RFC-0009 §2 says a relation whose related table is internal is never listed or includable. The 0.5 fix for J-06 (framework commit 925f99f, on `release/0.5.0`) applies that rule consistently:
- the manifest describes such a key as a plain `integer` with no `relation-picker` (`src/http/app/manifest.ts`, `fullField`, the comment "A key to a table with no resource (an internal one such as `users`, acceptance J-06) has nothing to pick from");
- `migrate` says once that `author()` works in code but can't be included, instead of warning on every run.

It is consistent, but the result is still poor. "Author", "owner" and "assignee" are the most common foreign keys in a business app. Today:
- an admin form shows a number box for `author_id`, so the admin has to know user ids;
- `GET /api/posts?include=author` answers 422 `include_not_allowed` (acceptance J-06, step 2);
- a write that sets `author_id` to another user is refused for everyone except that user. `assertReferencesVisible` (`src/http/app/resource-controller.ts`) checks each foreign key against the related model's `view()`, and the skeleton's `UserPolicy` (skeleton `template/app/policies/user.policy.ts`) allows `view` only on the actor's own record and has no `before()`. So even an admin can set `author_id` only to their own id. *(This follows from the code; the acceptance run did not test it.)*

Why `users` was kept out, and why that was right:
- **Secrets on the row.** The skeleton's `User` model hides only `password` and `remember_token` (skeleton `template/app/models/user.ts`). auth adds `two_factor_secret`, `two_factor_confirmed_at`, `two_factor_last_step` and `current_team_id` (auth `migrations/2026_11_18_000001_add_auth_columns_to_users_table.ts`). Most are protected by `.hidden()` or by the secret-name rule (`isSensitiveColumn`, framework `src/schema/columns.ts`). But an include runs with `readableFieldsFor(relatedPolicy)` (framework `src/auth/gate.ts`), which returns "every field" for an admin, so the row's safety rests on every column being flagged correctly.
- **No tenant column.** `users` is created `{ global: true }` (skeleton `template/database/migrations/0001_01_01_000000_create_users_table.ts`): one person can belong to several teams, and membership lives in auth's `team_members` table. A users query has no tenant scope of its own. A plain include or reference check would see every user in the database, across tenants.
- **No API to point at.** The boot check refuses any `ResourceController` on an internal table (`internal_table_exposed`, framework `src/foundation/application.ts`, `#checkController`), and the manifest lists only resources a `ResourceController` serves (`src/http/app/manifest.ts`, module comment). So there is no `users` resource for `relation.target` to name, and the ui picker (`useRelationOptions`, ui `src/react/relations.ts`) has nothing to load.

So the fix is not to drop the rule but to add one narrow, read-only door that has the fence and the field allow-list built in.

## Design

### 1. Scope

In scope:
- `belongsTo` relations from an app table to `users`: `Post.author()` on `posts.author_id`, `Task.assignee()`, `Deal.owner()`;
- the admin picker for those keys, `?include=` of them, and the check when a write sets them.

Out of scope (each stays as today):
- **Managing users** (create, update, delete, roles, passwords, 2FA): that stays in auth's own flows and commands. The directory is read-only.
- **Relations from `users`** (`User.posts()`, hasMany) and **many-to-many with users** (`project_user`). The directory serves no includes of its own. Many-to-many with users would build on this RFC and RFC-0011 in a later change.
- **Other internal tables** (`teams`, `sessions`, …). The framework part (§3) is generic, but only auth's users directory is specified here.

### 2. The user directory (auth)

#### 2a. What it is

`@strutvane/auth` ships one read-only resource, served under the API prefix. `node strut add auth` writes its route into the app's `routes/api.ts`, so the route is owned app code like every other (`Route.apiResource('users', UsersDirectoryController).only(['index', 'show'])`, §3f; whether the router has `.only()` today is *(unverified)*, otherwise two `Route.get` lines):

| Route | What |
|---|---|
| `GET /api/users` | the list: search, `filter[id][in]`, paging. No totals |
| `GET /api/users/{id}` | one user, or 404 |

Its controller, `UsersDirectoryController`, extends the framework's new `DirectoryController` (§3a). It never offers `store`, `update` or `destroy`.

It is configured in `config/auth.ts`:

```ts
// config/auth.ts (excerpt; the defaults)
export default defineAuthConfig({
  // …
  directory: {
    // What other records may show of a user. `id` is always included.
    // Add 'email' only if every actor who may list users may also see their addresses.
    fields: ['id', 'name'],
    // Which of those fields ?search= looks in.
    search: ['name'],
    // The largest page the picker may ask for.
    maxPerPage: 50,
  },
  // directory: false  → no /api/users; foreign keys to users stay plain numbers (as in framework 0.5)
})
```

Boot refuses (fail closed, `BootError` with the fix in the message):
- a field that isn't a column of `users`;
- a field that is hidden or secret in the schema, or matches the secret-name rule (`isSensitiveColumn`);
- a field on a fixed deny-list, whatever its flags say: `password`, `remember_token`, every `two_factor_*` column, `current_team_id`, every `*_token` and `*_secret`;
- a `search` field that isn't in `fields`.

The deny-list is a second line of defence. The first is that the directory **selects** only the allowed columns, so a column added later never shows up by accident.

#### 2b. Who may see whom: three layers, ANDed

1. **The tenancy fence (auth, not overridable).** With teams on and an actor inside a team (`actor.tenantId` set), the directory holds only that team's members: `users.id IN (SELECT user_id FROM team_members WHERE team_id = :tenant)` *(column names unverified: they follow auth's store, `src/engine/store/`)*. An actor outside any team (a platform administrator, `scope: 'global'` in hub `docs/07-package-auth.md` §4.4) gets no fence. With teams off, there is no fence. The fence is part of the SQL of every directory query, never a filter applied afterwards.
2. **The app's `UserPolicy`** (discovered for the `User` model, as includes and reference checks already do: `registry.discover(related)` in `src/http/app/resource-controller.ts`). `viewAny` decides whether the actor may list the directory at all. `viewScope` (the SQL form of `view`) narrows the rows. `view` checks one row. A missing method denies.
3. **The field ceiling.** The fields shown are `directory.fields` ∩ the policy's `readableFields(actor)`. Even an admin, whose `before()` returns `true` and who therefore reads "every field" elsewhere (`readableFieldsFor`, `src/auth/gate.ts`), never gets more than `directory.fields`.

The skeleton's `UserPolicy` changes, so that admins can pick users and everyone else sees only themselves:

```ts
// app/policies/user.policy.ts (skeleton, new version)
import { type AuthUser, hasAdminRole } from '@strutvane/framework'
import type { User } from '../models/user.ts'

export default class UserPolicy {
  // Who may open the user picker. Inside a team, auth limits the list to that team's members.
  viewAny(actor: AuthUser | null): boolean {
    return hasAdminRole(actor)
  }
  // The rows a list shows: everyone (within the team) for an admin, else only yourself.
  viewScope(actor: AuthUser | null) {
    if (actor === null) return false
    return hasAdminRole(actor) ? true : [{ column: 'id', equals: actor.id }]
  }
  view(actor: AuthUser | null, user: User): boolean {
    return actor !== null && (hasAdminRole(actor) || String(actor.id) === String(user.id))
  }
}
```

A teams app where every member may pick a teammate writes `viewAny(actor) { return actor !== null }` and `viewScope() { return true }`. The fence still keeps the list inside the team.

The skeleton's current `UserPolicy` has a `view` that reads the record and no `viewScope`. `listScope` refuses such a policy for lists (`unscopedViewMessage`, `src/auth/gate.ts`). The directory's boot check (§3a) therefore names the missing `viewScope` and how to add it. An existing app whose policy has no `viewAny` is denied, as everything is by default: its pickers stay plain numbers, exactly as in framework 0.5.

#### 2c. Search, paging and rate limits

- `?search=` looks only in `directory.search` fields **the actor may read**. A field the actor can't read can't be searched, so its values can't be guessed one query at a time. This is the rule `PermissionProvider.filterableFields` already follows (hub `docs/17-integration-map.md` §3).
- Filters: only `filter[id][in]=…` (what the ui's label batcher sends, `createRecordBatcher`, ui `src/core/record-batcher.ts`) and `filter[id][eq]`. Sorting: `name` and `id`.
- `page[size]` is at most `directory.maxPerPage` (default 50). `page[total]=true` is refused: no counts, so the size of a team, or of the whole platform, is not something an actor can read off.
- A limiter of its own, `throttle:users-directory`: 60 requests per minute per actor by default (the key is the actor id; guests are denied before the limiter). It runs on top of the app's `api` limiter (skeleton `template/routes/api.ts`). Refused requests get the framework's usual 429 problem.
- A search shorter than 2 characters is treated as no search (it lists the first page instead), so a one-letter search is not a cheaper way to read the list. *(Proposed default; see open question 3.)*

#### 2d. What a directory row looks like

```json
GET /api/users?search=oli&page[size]=20
{ "data": [{ "id": 7, "name": "Olivia Park" }],
  "meta": { "page": { "size": 20, "hasMore": false } } }
```

The list format is the existing one (ADR-0011). Nothing in a row depends on which tenant, role or policy produced it.

### 3. Framework changes

#### 3a. `DirectoryController`: the one way to serve an internal table

A new class in `@strutvane/framework` (next to `ResourceController`, `src/http/app/`). It is a `ResourceController` cut down to reading:
- only the `index` and `show` actions; a `store`, `update` or `destroy` route to it is a boot error;
- an explicit `fields` list, selected in SQL (never `SELECT *`);
- an abstract `fence(actor)` that returns constraints, `'all'` or `'none'`. A subclass must decide it; there is no default;
- no `?include=` from it, no aggregates (RFC-0014), no `page[total]`;
- filters limited to `id` (`eq`, `in`); search limited to its declared search fields, narrowed per actor;
- a `limiter` name, applied to both routes.

The boot check in `#checkController` (`src/foundation/application.ts`) keeps refusing a `ResourceController` on an internal table (`internal_table_exposed`). It accepts a `DirectoryController` on one, after checking the rules of §2a (fields exist, none hidden, secret or deny-listed) and that the policy has a `viewScope` wherever its `view` reads the record.

The framework never names auth: any package, or the app itself, may serve a directory over an internal table this way. At most one directory per table; a second is a boot error (`duplicate_directory`).

*Why a framework class and not an auth-only controller:* includes, reference checks and the manifest are framework code. They need to find "the directory for table `users`" from the routes, the same way they find resources today. A purpose-built controller outside `ResourceController` (what the boot error suggests today) is invisible to all three.

#### 3b. `resources.json` and `migrate` (amends RFC-0009 §2)

RFC-0009 §2 drops every relation whose related table is internal. That changes for `belongsTo` only:

> A declared `belongsTo` whose related table is internal is listed with `"directory": true`. Whether it can be included is decided at runtime: only when a `DirectoryController` serves that table (§3c). `hasMany` and `belongsToMany` to or through internal tables stay left out, as before.

```json
{ "name": "author", "kind": "belongsTo", "resource": "users",
  "foreignKey": "author_id", "ownerKey": "id", "directory": true }
```

`migrate` can't know whether the running app will serve a directory (that depends on installed packages and config), so it writes the entry either way and reports one of two lines when it writes `author()`:
- with `@strutvane/auth` in `package.json` and its `directory` not `false`: "Added Post.author() (belongsTo users), so ?include=author works through the user directory";
- otherwise: the 0.5 line (it works in code, but can't be included) plus "install @strutvane/auth for a user directory".

*(How `migrate` reads auth's `directory` setting without running app code is open question 5.)*

The field metadata does not change: `posts.author_id` keeps `input: 'relation'` and `references: 'users'`. The manifest decides per actor (§3e).

#### 3c. Includes

`readAccess` (`src/http/app/resource-controller.ts`) resolves an include name through `includableModel` (`src/database/orm/resource.ts`), which today only allows relations listed in `resources.json`. For a `"directory": true` relation the rules are:

1. The relation must be in `resources.json` with `"directory": true` and pass RFC-0009 §1b (shape check, then compare). Unchanged.
2. A `DirectoryController` must serve the related table. If none does, the answer is today's: 422 `include_not_allowed`. The problem's hint says how to get a directory (the hint is in the response, not only in the log as J-06 found).
3. The actor must pass the directory policy's `viewAny`, else 403, as for every include.
4. The related rows are loaded **through the directory**: its fence AND its list scope in the SQL, its `view` on each row, and only `directory.fields` ∩ readable fields selected. An author the actor can't see is left out of the include, so the post shows `author_id` but no `author`. The ui then shows "hidden record" (as RFC-0011 §3 does for links).
5. Nested includes through it (`author.posts`) stay refused: directories serve no includes.

#### 3d. Writes: the foreign-key check goes through the directory

`assertReferencesVisible` (`src/http/app/resource-controller.ts`) already refuses a foreign key that names a row the actor may not `view`, and answers "missing" and "not visible" alike: 422 with a `not_found` issue on the field. For a key whose target table is served by a directory, it changes in three ways:

1. **One query, fence included.** Today `referenceVisible` loads the row (`resolveRouteBinding`) and then asks `view`. For a directory target the check is one query, `SELECT id FROM users WHERE id = ? AND <fence> AND <list scope>`, followed by `view` on the row found. A user who doesn't exist and a user in another team take the same path and produce the same answer.
2. **No directory, deny as today.** Without a directory, today's check stays (`UserPolicy.view` through the registry, else `ADMIN_ONLY`). In a teams app that has no fence, so this RFC also adds the fence to the no-directory path whenever auth provides one (§3f). Otherwise an admin inside team A could write a team-B user's id and get 201.
3. **Unchanged values aren't checked again.** On `PATCH`/`PUT`, a foreign key whose value equals the stored one is not a new reference and is not checked. Without this, editing a post whose author has left the team would fail with 422 on a field nobody touched, because the ui form sends every field. The value was already in the row, so skipping the check reveals nothing.

Then, as today, the write and the re-read run in one transaction (`assertStillReachable`), so a write can't move a row out of the actor's reach.

**Mass assignment.** Whether a client may write `author_id` at all is the model's `fillable` (unchanged). The directory decides **which** users it may name. With the skeleton's `UserPolicy` (§2b), a member can name only themselves, and an admin can name anyone in their team. An app that wants "the author is always whoever creates the post" sets it on the server (`prepareForStore`) and leaves `author_id` out of `fillable`. The docs recommend this for `created_by`-style columns (open question 4).

#### 3e. The manifest

- **The directory is a resource.** It is described like any resource the actor may use: name `User`, path `users`, its readable directory fields, `titleField: 'name'` (or `id` when `name` isn't readable), and capabilities `list`/`view` only (`create`, `update`, `delete`, `restore`, `export` all `false`). An actor who fails `viewAny` doesn't get it, as with any resource (`capabilitiesFor`, `src/http/app/manifest.ts`).
- **A new optional hint: `ui.navigation: false`.** The directory exists for pickers and labels, not as a screen. This is the hint RFC-0009 deferred ("Decided defaults" 1):

  ```ts
  readonly ui?: {
    readonly icon?: string
    readonly group?: string
    readonly listColumns?: readonly string[]
    /** `false`: no sidebar entry and no list screen; the resource is still used by pickers and labels (RFC-0020). Absent means `true`. */
    readonly navigation?: false
  }
  ```

  `manifestVersion` stays `1` (additive).
- **Foreign keys to `users`, per actor.** When `User` is in **this actor's** manifest, `posts.author_id` is described like any `belongsTo`: `type: "belongsTo"`, `relation: { kind: "belongsTo", target: "User", foreignKey: "author_id" }`, widget `relation-picker`. When it isn't (no directory, or the actor fails `viewAny`), it is described as framework 0.5 does: `type: "integer"`, no relation, no picker.
- The final pass that drops relations to vanished targets (`pruneManifestRelations`, `src/http/app/manifest-relations.ts`) also checks `belongsTo` fields whose target is a directory. If a `manifest.build` hook removed `User`, the field falls back to the plain form.

#### 3f. How auth gives the framework the fence

No new connection mechanism is needed (hub `docs/17-integration-map.md` §2):
- **The directory itself** is an ordinary framework route to auth's exported controller, written into `routes/api.ts` by auth's installer (mechanism 5, installer contributions). The framework finds it from the routes, like any resource, and the ui finds it in the manifest (mechanism 6). It is deliberately **not** answered from auth's `http.onRequest` hook, the way auth's sign-in endpoints are today (auth `src/provider.ts`, `createAuthHandler` from `src/engine/http/routes.ts`): a hook-answered endpoint is invisible to the manifest, includes and reference checks. Existing apps get the route from `node strut add auth` (re-run) or by adding the one line by hand; the changeset says which.
- **The fence on the no-directory path** (§3d item 2): auth already provides `TenantResolver` and `PermissionProvider` (container tokens, §3 of the map). The fence for `users` is added to auth's existing `PermissionProvider.filterFor()` answer for the `user` resource type. *(Whether the v2 `ResourceController` consults `filterFor()` for reference checks today is unverified; if it doesn't, this is a new use of an existing token and gets a line in the map's §3 table.)*

### 4. ui changes

- **`ui.navigation: false`:** no sidebar entry and no list route for the resource. Pickers, labels and links to the record still use it. A link to a resource with no screen shows the title as text.
- **A picker with no target** (`relation.target` missing, or not in the manifest) renders a plain input of the field's type instead of an empty select. This fixes J-06 from the ui side for any framework, including 0.4.x.
- **A label that can't be resolved** (the batcher gets no row back) shows "hidden record", as RFC-0011 §3 does. Never an empty cell, and never a lookup some other way.
- Strings ("hidden record", "No users match", the limiter's "Too many searches, try again in a minute") live in the ui message catalog (RFC-0003).
- `useRelationOptions` (ui `src/react/relations.ts`) already loads options from the target's list API with `search` and a page size no larger than the target allows. No other picker change is needed.

### 5. Security: threat model

| Threat | How it is closed |
|---|---|
| **Cross-tenant user-id oracle on writes** (an actor in team A sends `author_id` values and compares 422 with 201 to learn which ids are users of team B) | §3d: missing, other team and not visible all give the same 422 `not_found` from one SQL query with the fence in it. The no-directory path gets the fence too. Attack test: the same request with a nonexistent id and with a team-B id gives byte-identical problem bodies. Timing is a single indexed lookup on both paths *(no timing measurement yet)* |
| **Cross-tenant oracle on reads** (`GET /api/users/{id}`, `filter[id][in]`, `?include=author`) | Show answers 404 for "missing" and "fenced" alike (`visible()` semantics). Lists and includes simply leave fenced rows out. A post can carry the id of an author who has left the team. The id was already in the post, and the include doesn't resolve it |
| **Enumeration of users** (paging through everyone, or guessing emails with search) | Deny by default (`viewAny`); the fence; no totals; search only on fields the actor may read; a page cap of 50; the directory limiter. An actor may page through the users they're allowed to see. That's the policy's decision, not a leak |
| **PII and secrets in rows** (password hashes, remember tokens, 2FA secrets, recovery codes, `current_team_id`) | The directory selects only `directory.fields`. Boot refuses hidden, secret and deny-listed columns (§2a). Recovery codes and tokens live in other tables (`two_factor_recovery_codes`, `personal_access_tokens`, auth `src/identity/app-identity.ts`) that the directory never reads. `email` is opt-in, and the field ceiling holds even for admins (§2b) |
| **Mass assignment of `author_id`** (a member attributes posts to someone else) | Who may write the column is `fillable`; whom it may name is the directory's `view`. With the skeleton policy a member can name only themselves (§3d). Server-set authorship is documented |
| **A hook or old policy widening access** | The fence is in the directory's SQL and can't be removed by `UserPolicy` or a `manifest.build` hook. The field ceiling is applied after `readableFields`. The manifest's final pass drops dangling targets |
| **Impersonation** | The directory acts for the actor the request carries. While impersonating, that's the impersonated user, with their team and policy |
| **Search text in logs** | Search terms can be names or emails. The directory doesn't log them. Query recorders (`@strutvane/inspector`) see bound values. Their redaction is the inspector's (RFC-0012), so this RFC adds nothing there |

Attack tests that ship with the implementation (on PostgreSQL, MySQL and SQLite, teams on and off): the write oracle above; show, list, `filter[id][in]` and include across teams; a policy without `viewAny`; an admin inside a team; a directory configured with `password`, `two_factor_secret` or a `.secret()` column (boot refuses); `page[total]=true` (refused); search on a field the actor can't read (ignored); the limiter (429 after the limit).

## Compatibility & migration

- **Without auth, or with `directory: false`:** no change from framework 0.5 (plain integer, include refused, `migrate`'s one line).
- **Existing apps that upgrade auth:** nothing is served until the route line is added (§3f). Once it is, `/api/users` exists, but their `UserPolicy` has no `viewAny`, so it is denied to everyone, and nothing visible changes. To use pickers, they update `user.policy.ts` (the changeset shows the §2b version). An app with its own `/api/users` route gets a boot error naming the clash, and either renames its route or sets `directory.path` *(open question 2)*.
- **`resources.json`:** additive (`"directory": true`). An older framework reading a newer file sees an unknown member on a relation. RFC-0009's reader ignores unknown members *(unverified for `includableModel`)*. Even if it doesn't, it doesn't serve a directory, so the include stays refused.
- **Manifest:** additive (`ui.navigation`). An older ui ignores the hint and shows "Users" in the sidebar as a read-only list for actors who pass `viewAny`. That's a cosmetic difference, and the API enforces everything. Whether the ui parser accepts an unknown key inside `ui` is *(unverified)*. The ui release that reads the hint raises its framework peer floor, as RFC-0011 did.
- **Behaviour change on writes:** unchanged foreign-key values are no longer re-checked on update (§3d item 3). It only refuses less, and only for values already stored.
- **Release:** framework, auth, ui and skeleton change together (the core train, D18). Whether this goes into a 0.5.N patch or waits for 0.6.0 is open question 6.

## Alternatives

1. **Keep RFC-0009 §2 as it is** (framework 0.5's fix). Safe and consistent, but the most common relation in business apps stays a number box and can't be included. Rejected as the end state; it stays the behaviour without a directory.
2. **Let `ResourceController` serve `users` directly**, with a generated policy. Rejected: it reuses a general CRUD surface (writes, includes, aggregates, every column by default) on the most sensitive table, with no fence, because `users` has no tenant column. The directory is narrow on purpose.
3. **Embed picker options in the manifest** (a `source` on the field with the path and title field, and no resource entry). It avoids the sidebar hint, but it breaks RFC-0011's rule that a target is a resource in the same manifest, and the ui's lookups by resource name (`useResource`). The resource plus a hint reuses everything that exists.
4. **A field-level "pick from users" endpoint on each resource** (`GET /api/posts/fields/author_id/options`). Each resource gets its own copy of the users surface, with its own checks. More places to get it wrong; rejected.
5. **Give `users` a tenant column.** Rejected by the skeleton's own design: one account can belong to several teams (the `{ global: true }` comment in the users migration).
6. **Put the fence in the app's `UserPolicy` only.** One forgotten `viewScope` would open every tenant's users. The fence belongs to auth, which owns memberships, and can't be widened.

## Open questions

1. **Default fields: is `name` enough, or should `email` be on by default for platform admins?** The proposal keeps `email` opt-in for everyone, because a field can't be shown to admins only without a second field ceiling per role. `readableFields` can narrow it but not widen it.
2. **Path: `/api/users` or `/api/auth/users`?** `/api/users` matches Laravel's habit and the manifest path, but it can clash with an app's own route. The proposal: `/api/users`, configurable with `directory.path`, and a boot error on a clash.
3. **Search floor and limiter defaults:** 2 characters, 60 per minute per actor, 50 per page. Are these right for large tenants? They could also be tied to `api`.
4. **Server-set authorship:** should `migrate` treat `created_by` / `updated_by` (and maybe `author_id`) as server-set (left out of `fillable`, filled from the actor), or only document the pattern? Proposed: document now, decide in a follow-up.
5. **How `migrate` knows a directory will exist** (§3b) without booting the app: read auth's `strutvane` block in `package.json` plus a static read of `config/auth.ts`, or always print a neutral line. Proposed: the `package.json` check only, with a neutral wording when unsure.
6. **Release line:** 0.5.N (additive, like RFC-0011's plan) or 0.6.0 with the next train?
7. **Should the directory also serve the `id` of the current user as a "Me" option** in the picker (a `meta.self` in the list), or should the ui add "Me" from `/api/auth/me`? Proposed: the ui, with no API change.
8. **Does the no-directory path need the fence (§3d item 2) in the same release**, or is it a separate hardening item? Proposed: the same release. Without it, an admin inside a team can still confirm another team's user ids through 422 vs 201 whenever the app's `UserPolicy` lets admins `view` all users.

## Work split and rough sizes

Sizes are agent-days of work including tests and docs, as estimates *(not measured)*.

| Package | Work | Size |
|---|---|---|
| framework | `DirectoryController` (read-only, selected fields, `fence()`, limiter), boot rules and errors (`duplicate_directory`, field checks, the `viewScope` check) | 1.5 |
| framework | `resources.json` `"directory": true`, `migrate`'s two lines, RFC-0009 amendment note | 0.5 |
| framework | includes through the directory (projection, fence, scope, `view`), the include hint in the 422 | 1 |
| framework | reference check through the directory in one query; fence on the no-directory path; unchanged values not re-checked | 1 |
| framework | manifest: the directory resource, `ui.navigation`, per-actor `belongsTo` to users, final pass; contracts type and tests | 1 |
| framework | attack tests on three engines, teams on and off; changeset; README | 2 |
| auth | `UsersDirectoryController`, `config/auth.ts` `directory`, the fence for the Postgres and SQLite stores, the limiter, the installer's route line, the `filterFor` fence; tests including cross-tenant | 3–4 |
| skeleton | `UserPolicy` (§2b), the `directory` block in `config/auth.ts`, integration tests | 0.5 |
| create-strutvane | re-vendor the skeleton | 0.25 |
| ui | `ui.navigation`, a picker with no target as a plain input, "hidden record" labels, catalog strings, tests | 2 |
| hub | accept this RFC, amend RFC-0009 §2 and RFC-0001, `docs/07-package-auth.md` §6 (users in v2 apps), `docs/17-integration-map.md` §3 if `filterFor` is a new use | 0.5 |

About 13–14 agent-days in all. The framework goes first (auth and ui need its class and manifest shape), then auth, skeleton and ui in parallel.

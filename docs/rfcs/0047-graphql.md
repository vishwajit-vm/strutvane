# RFC-0047: `@strutvane/graphql`, an optional GraphQL API beside REST (outline)

- **Status:** Draft outline (2027-01-01). Requested by the project lead ("while setting up the project the command line will ask rest or graphql… that will be great?"). Not scheduled. Work starts only after [RFC-0046](0046-resource-api-extras.md) (resource API extras) is accepted and shipped, because GraphQL reuses its rules.
- **Created:** 2027-01-01
- **Affects (when built):** a new add-on repo `strutvane-graphql` (`@strutvane/graphql`); the installer (`create-strutvane`: one question); the package catalogue. The framework gains nothing GraphQL-specific. If a seam is missing, it gets its own framework RFC.
- **Related:** RFC-0046 (the resource API extras: `include`, nesting, counts, bulk, trash, options), RFC-0029 and RFC-0042 (extension seams), ADR-0007 (tenancy and RLS), ADR-0008 (two-valued policy semantics), RFC-0003 (errors and messages), docs/17 (integration map).

## 1. Decision sketch

**REST stays the foundation. GraphQL is an optional add-on, not an alternative to REST.**

- The installer asks one question, "Also add a GraphQL API? (No / Yes)", default No. `node strut add graphql` adds it later. It never replaces the REST API.
- Why not "REST *or* GraphQL": the admin UI, the manifest, OpenAPI docs and most add-ons (dashboards, charts, import-export, search, activity-log, comments, media-library and others) talk to the REST API. A GraphQL-only app would lose them, or every package would need a second implementation and a second security review each release.
- The GraphQL schema is **generated from the same models, relations, allow-lists and policies** as REST. One migration updates both, and there is one permission system, so nothing drifts.

## 2. Scope of a first version

| GraphQL | Maps to (REST, after RFC-0046) |
|---|---|
| `customers(filter, sort, search, first/after \| page, perPage)` connection | `GET /customers` (page or cursor) |
| `customer(id)` | `GET /customers/{id}` |
| nested fields `customer { orders { items } }` | `?include=orders.items` (same depth and size caps) |
| `ordersCount` field | `?withCount=orders` |
| `customerOptions(search)` | `GET /customers/options` |
| `createCustomer`, `updateCustomer`, `deleteCustomer`, `restoreCustomer` | store, update, destroy, restore |
| `createCustomers`, `updateCustomers`, `deleteCustomers` | the bulk routes (all-or-nothing) |

Not in v1: subscriptions (wait for the realtime RFC, RFC-0043), federation, file uploads (use the REST upload routes), schema stitching with app-written resolvers beyond a documented extension hook.

## 3. Challenges (why this is a real project, not a switch)

1. **One permission system, not two.** Every field and every nested hop must use the same policy, readable fields, tenant scope and hidden or secret field rules as REST. The risk is a resolver that reads the ORM directly and skips a check. Mitigation: resolvers call the same resource layer REST uses; a shared conformance suite runs every REST security test against GraphQL too.
2. **Unbounded queries.** One GraphQL request can ask for deep nesting and huge lists (`customers { orders { items { product { orders … } } } }`). We need depth limits, a cost or complexity budget per request, per-list caps, timeouts and rate limits. These are the same budgets RFC-0046 defines, so both APIs refuse the same abuse.
3. **The N+1 problem.** Naive resolvers run one query per row per relation. This needs batched loading (DataLoader style) per request and per tenant, reusing the ORM's eager loading, with tests that count queries.
4. **Information leaks through the schema.** Introspection shows every type and field. In production it is off by default (or filtered per caller), error messages are the RFC-0003 catalog text, and "not allowed" looks the same as "not found".
5. **Errors don't fit HTTP status codes.** GraphQL answers 200 with an `errors` array and partial data. RFC 9457 `Problem` codes go into `errors[].extensions` (`code`, `issues`), and clients and logs must still see them.
6. **Caching and CDN behaviour.** REST GETs cache by URL; GraphQL POSTs don't. Options: persisted queries (hash to GET), per-field cache hints. Probably persisted queries as an opt-in production mode.
7. **CSRF and auth.** GraphQL over POST with cookies needs the same CSRF rules as REST, and GET queries must never mutate. Tokens and sessions work the same through the framework's auth guard.
8. **Type naming and evolution.** Table and relation names have to become stable GraphQL type and field names (collisions, reserved words, pluralisation). Renaming a column is a breaking schema change, so we need deprecation markers and a schema-diff check in CI like the OpenAPI one.
9. **Tenancy and RLS under batching.** Batched loaders must never mix tenants in one query. Each request runs inside the tenant's transaction-local context exactly as REST does.
10. **Keeping both APIs equal.** Every new REST feature (a filter operator, a new extra) needs its GraphQL mapping or a documented gap. A parity matrix in the docs and the conformance suite keep them honest.
11. **Dependencies and supply chain.** A GraphQL engine (for example `graphql-js`) and optional DataLoader. Pick small, well-maintained libraries, pinned and audited, with no install scripts.
12. **Developer experience.** A GraphiQL playground in development only (like `/docs`), typed client generation (GraphQL Code Generator or our own), and docs that show the same example in REST and GraphQL.

## 4. Rough size

About 3–4 weeks for a v1 after RFC-0046 ships: the schema generator, resolvers on the resource layer, limits and batching, the conformance suite, installer and docs. A full RFC with the exact schema rules replaces this outline before work starts.

## 5. Open questions (for the lead)

1. Installer default: No (recommended), or ask with Yes preselected?
2. Subscriptions in v1, or wait for realtime (RFC-0043)? Recommended: wait.
3. Persisted-queries-only mode in production by default? Recommended: optional, off by default, documented.

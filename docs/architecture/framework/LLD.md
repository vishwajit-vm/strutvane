# @strutvane/framework: Low-Level Design

> **npm:** `@strutvane/framework` · **Version read:** 0.5.8 · **Code read from:** branch `fix/0.5.8-cli-errors-v2` (the same content as merged `main`) · **Laravel equivalent:** `laravel/framework` · **Status:** merged, waiting for npm approval.
>
> **Other files:** [HLD](HLD.md) · [all packages](../README.md)

## Contents

The framework is too large for one file, so the low-level design has three parts.

| File | Covers `src/` folders |
|---|---|
| **LLD.md** (this file): the application core | `contracts`, `core`, `devkit`, `console`, `foundation`, `runtime`, `http`, `routing`, `security`, `auth`, `exceptions`, `logging`, `facades`, `maintenance`, `testing`, `openapi`, `entries`, `support`, `session`, `validation`, and `index.ts`, `provider.ts`, `tokens.ts`, `commands.ts`, `messages.ts`, `serve-main.ts` |
| [**LLD-data.md**](LLD-data.md): the data layer | `database`, `schema`, `migrations`, `query`, `model`, `data` |
| [**LLD-background.md**](LLD-background.md): background work and IO | `cache`, `queue`, `mail`, `notifications`, `schedule`, `storage` |

Sections of this file: [1 Source layout](#1-source-layout) · [2 Public API](#2-public-api) · [3 Module by module](#3-module-by-module) · [4 Flows](#4-flows-in-detail) · [5 Types](#5-types-and-schemas) · [6 State machines](#6-state-machines) · [7 Errors](#7-errors) · [8 Configuration](#8-configuration-resolution) · [9 Extension points](#9-extension-points) · [10 Tests](#10-tests) · [11 Limits](#11-limits-and-open-items)

## 1. Source layout

Every file in this part's folders, with a one-line comment taken from its own documentation. Files of the data and background folders are listed in the other two parts.

```text
src/
  index.ts                          # @strutvane/framework: the backend and database core of Strutvane
  provider.ts                       # frameworkProvider(): registers the framework's services in a core Application
  tokens.ts                         # Container tokens the framework provides (integration map §3)
  commands.ts                       # CLI commands contributed by @strutvane/framework (package.json strutvane.commands)
  messages.ts                       # The framework's message catalog and error codes (RFC-0003)
  serve-main.ts                     # Process entry for node strut dev: node --watch-path=… serve-main.mjs <root> <port> <host>
  contracts/
    actor.ts                        # Who is making a request
    events.ts                       # Audit event and domain event shapes
    field-type.ts                   # The extension point for custom field types (e.g. money, phone, geoPoint from a plugin)
    http-hooks.ts                   # HTTP hook payloads and names (http.onRequest, http.onResponse)
    index.ts                        # @strutvane/framework/contracts: the shared language of the Strutvane ecosystem
    installer.ts                    # The installer protocol: how node strut add <package> sets a package up completely, with config files
    list-query.ts                   # How a client asks for a page of records, and what it gets back
    logger.ts                       # The logging contract (RFC-0004)
    manifest.ts                     # The resource manifest: a machine-readable description of every resource an app exposes
    permission.ts                   # The bridge between "who is this?" and "may they do that?"
    problem.ts                      # Problem and validation-issue shapes (RFC 9457)
    query-filter.ts                 # A portable description of "which rows?"
    queue.ts                        # The queue-driver contract (RFC-0006 §10): what a queue backend must do so the framework's worker
    resource-catalog.ts             # What the framework tells a PermissionProvider about the resources it serves
    screens.ts                      # The screen registry contract (RFC-0016 §3.3): how an add-on declares its admin pages
    standard-schema.ts              # Standard Schema v1 interface (https://standardschema.dev)
    storage.ts                      # The storage contract (RFC-0002)
    tenancy.ts                      # Which tenant (customer organisation) the current request belongs to
  core/
    application.ts                  # The application: config + container + service providers, with a predictable lifecycle
    clock.ts                        # Time, behind an interface
    config.ts                       # Typed, immutable application configuration
    container.ts                    # The service container: a small, typed dependency-injection container without reflection or decorators
    context.ts                      # The request context: who is calling, for which tenant, with which trace id, in which language
    env.ts                          # Environment-variable validation
    events.ts                       # The in-process event bus
    hooks.ts                        # Hooks: typed interception points where packages plug into each other's pipelines (integration map §4)
    index.ts                        # @strutvane/framework/core: the Strutvane kernel
    inflection.ts                   # Inflection, Laravel-style: posts table ⇄ Post model ⇄ "Posts" label, and slugs
    package-manager.ts              # Which package manager a project uses, so every hint the framework or the CLI prints names the command
    tokens.ts                       # Well-known container tokens (integration map §3)
    uuid.ts                         # UUID version 7 (RFC 9562): time-ordered, random, globally unique ids
    errors/
      errors.ts                     # Strutvane's error classes (RFC-0003 §3)
      legacy-codes.ts               # The compatibility window for the uppercase error codes (CONSISTENCY #123)
      problem.ts                    # Turning any thrown value into an RFC 9457 Problem (RFC-0003 §3, "one error handler")
      registry.ts                   # The error-code registry: the single list of every problem code the app can return
    logger/
      escape.ts                     # Characters that must never reach a log file or a terminal raw
      logger.ts                     # The default logger shipped by core (RFC-0004 §2): structured JSON lines, level filtering
      redact-patterns.ts            # Secret patterns in free text: the one implementation shared by core's fallback logger
      serialize.ts                  # Safe conversion of arbitrary values into JSON-ready, redacted data for log records
    messages/
      builtin-en.ts                 # Built-in English messages: the last fallback in the override chain (RFC-0003 §2)
      catalog.ts                    # Message catalogs and the override chain (RFC-0003 §2), Laravel's lang/ idea for TypeScript
      format.ts                     # A small, safe message formatter for {param} placeholders and ICU-style plurals
      locale.ts                     # Locale handling: canonicalising tags, fallback chains and Accept-Language negotiation
  devkit/
    app-patcher.ts                  # Edits the two files a v2 app lists its packages in, for node strut install:<name>
    config-patcher.ts               # Registers service providers in a project's strutvane.config.ts
    deps-editor.ts                  # Edits a project's package.json dependencies for installers
    env-editor.ts                   # Edits .env (local values, never committed) and .env.example (documented, committed) together
    errors.ts                       # DevkitError and its stable codes
    generator.ts                    # Generators: the engine behind node strut make:*
    index.ts                        # @strutvane/framework/devkit: the SDK behind node strut add, node strut make:* and node strut upgrade
    installer.ts                    # The installer runtime behind node strut add <package> / node strut remove <package> (docs/04 §7)
    io.ts                           # The minimal file-system surface devkit needs
    paths.ts                        # Project-relative path handling: the single choke point that keeps installers
    secret-files.ts                 # Secret-bearing env files: recognising them, and keeping their values out of previews
    staged-fs.ts                    # The staged file system behind every installer, generator and editor
    text.ts                         # Text shape helpers (line endings, BOM, final newline), shared by every editor and the merge engine
    transaction.ts                  # Multi-file transactions: either every file operation is applied, or none is
    merge/
      format.ts                     # Optional formatter step that reduces merge noise
      header.ts                     # Every ejected file starts with a one-line header naming the template that produced it
      lock.ts                       # Upgrade state: the smallest amount of information needed to three-way merge ejected files
      merge.ts                      # Three-way merge for ejected (user-owned) generated files (ADR-0012, proven in spike 06)
      upgrade.ts                    # node strut upgrade for ejected files: plan → preview → apply (transactional) → recover
  console/
    bin.ts                          # strutvane-cli executable
    index.ts                        # @strutvane/framework/console: the Strutvane command line, as a library
    main.ts                         # The process entry point's logic, separate from bin.ts so it can be tested
    version.ts                      # The CLI's own name and version
    commands/
      about.ts                      # node strut about: versions of the CLI, Node and every installed Strutvane package (docs/09 §2)
      builtins.ts                   # The built-in command set
      catalogue.ts                  # node strut add with no package name: list what can be added (acceptance N-12, 2026-12-13)
      design.ts                     # node strut design:use <name>: switch the look of the React UI to another design package (blueprint §5.1
      doctor.ts                     # node strut doctor: diagnose the environment and the project (docs/09 §2)
      env.ts                        # node strut env:check and node strut key:generate (docs/09 §2)
      framework.ts                  # Placeholders for the database commands @strutvane/framework provides (docs/09 §4)
      inspect.ts                    # node strut routes, node strut models and node strut permissions: read the registry (docs/09 §5)
      make.ts                       # The make:* generators (docs/09 §3): model, resource, policy, migration, seeder, factory, test
      packages.ts                   # node strut add <package> and node strut remove <package> (docs/09 §2)
      registry.ts                   # node strut registry:build and node strut registry:watch: the typed registry compiler (ADR-0010)
      upgrade.ts                    # node strut upgrade: bump Strutvane packages, then three-way merge owned (ejected) files (ADR-0012)
      app/
        bootstrap-caches.ts         # The optimize family, like artisan's: config:cache/config:clear, route:cache/ route:clear
        cache-store.ts              # The application cache commands (CacheToken; not the bootstrap caches, which optimize:clear removes)
        env-crypt.ts                # node strut env:encrypt / env:decrypt: commit an encrypted .env.production and decrypt it at deploy time
        event-list.ts               # node strut event:list: every event and its listeners (discovered in app/listeners
        index.ts                    # The Laravel-style app commands of node strut: the optimize family, the application cache, key rotation
        inspect.ts                  # node strut models, node strut permissions and the doctor app check for an application (bootstrap/app.ts)
        key-rotate.ts               # node strut key:rotate: replace APP_KEY and keep the old key, first, in APP_PREVIOUS_KEYS
        logs.ts                     # node strut log:tail, log:list and log:clear (ADR-0022 §8)
        mail-test.ts                # node strut mail:test <to> [--mailer=smtp]: send one small test mail through a mailer and say where it
        maintenance.ts              # node strut down and up: maintenance mode, as in Laravel
        make.ts                     # node strut make:command, make:rule, make:observer and make:controller: app generators, like artisan's
        notifications.ts            # The notification commands
        queue.ts                    # The queue commands (RFC-0006 §4, §7.2)
        route-list.ts               # node strut route:list: every route of the app with its method, URI, name, action and middleware
        schedule.ts                 # The scheduler commands (Laravel's schedule:*)
        security-check.ts           # node strut security:check: the deployment checks of blueprint §2.2 in one report
        session-flush.ts            # node strut session:flush: delete every session, which signs everyone out
        storage-link.ts             # node strut storage:link: Laravel's php artisan storage:link
        stubs.ts                    # The files make:command, make:rule and make:observer write (Laravel's stubs)
        support.ts                  # What the app commands (node strut optimize, down, route:list…) share
    framework/
      command.ts                    # The command API: how built-in commands and package/plugin commands are declared
      errors.ts                     # The CLI's error model (RFC-0003 applied to a terminal)
      exit-codes.ts                 # Process exit codes (docs/09 §1.4)
      globals.ts                    # Universal flags (docs/09 §1.3) and the early scan of the command line
      help.ts                       # Help text for node strut help, node strut help <command>
      messages.ts                   # The CLI's message catalog (RFC-0003 §2)
      output.ts                     # Terminal output: human text or a single JSON document, never a mix
      parse.ts                      # Flag and argument parsing for one resolved command, built on node:util.parseArgs
      printable.ts                  # Making untrusted text safe to print
      prompter.ts                   # Prompting, with one rule everywhere: **never block a non-interactive run.**
      router.ts                     # Command lookup: canonical colon names, the space alias and unique prefixes (docs/09 §1.2)
      run.ts                        # The runner: one command line in, one exit code out
      services.ts                   # Side-effecting services commands use: processes, time, environment, terminal facts
    make/
      app-tenancy.ts                # Does the app have teams? Generators ask before they write a table
      app-test-stubs.ts             # The test files node strut make:test writes into an app (one with bootstrap/app.ts)
      apply.ts                      # Running a generator for a command: the behaviour every make:* shares (docs/09 §3)
      fields.ts                     # The field mini-language used by node strut make:model (docs/09 §3.1)
      generators.ts                 # The make:* generators, declared with @strutvane/devkit's defineGenerator
      migration-first.ts            # make:migration for migration-first apps (blueprint §2.3, CONSISTENCY #34, #35, #59, #104)
      migration-stubs.ts            # make:migration naming and stubs, Laravel-style (blueprint §2.3)
      names.ts                      # Name handling for generators: one input (InvoiceLine, invoice-line
      seeder-registration.ts        # Registering a model's seeder in database/seeders/database.seeder.ts
      templates.ts                  # Templates for every make:* generator
    project/
      absorbed.ts                   # Packages that @strutvane/framework absorbed (CONSOLIDATION.md), and the launcher it replaced
      app-env.ts                    # Resolving APP_ENV the way the app will see it, for the production guard (docs/09 §4)
      boundary.ts                   # Which folders may be treated as a Strutvane project
      channel.ts                    # The npm release channel (dist-tag) of a Strutvane version
      contributions.ts              # Loading code that packages and plugins contribute through their package.json
      env-check.ts                  # The .env ↔ .env.example comparison behind node strut env:check and node strut doctor
      env-file.ts                   # A tolerant, read-only .env parser for checks (env:check, doctor, the production guard)
      package-migrations.ts         # Which packages may contribute database migrations ("strutvane": { "migrations"
      plugin-commands.ts            # Commands contributed by installed packages and plugins (strutvane.commands, docs/09 §11)
      project.ts                    # Facts about the user's project: where its root is, what it depends on, which package manager it uses
      semver.ts                     # A deliberately small semver subset for strutvane.compat ranges (docs/09 §11)
    registry/
      analyze.ts                    # Static analysis of one convention file
      ast.ts                        # Minimal, defensive helpers over oxc-parser's ESTree-compatible AST
      compiler.ts                   # The registry compiler: discover → analyze (incrementally) → build registry → emit → write
      conventions.ts                # The file conventions Strutvane discovers
      discover.ts                   # Discovery: find every convention file under a project root
      emit.ts                       # Code generation for .strutvane/registry.gen.ts
      errors.ts                     # Structured diagnostics, shaped like RFC-0003 issues: a stable code, a human message
      names.ts                      # Naming rules shared by analysis, registry building and code generation
      paths.ts                      # Path helpers that make output identical on Windows, macOS and Linux
      registry.ts                   # Registry building: combine per-file analyses into one registry and apply the rules that need the whole
      watch.ts                      # Watch mode
  foundation/
    application.ts                  # The application: Laravel's bootstrap/app.php, as a fluent builder over the framework's core
    boot-error.ts                   # The friendly error the application core throws for developer mistakes
    bootstrap-cache.ts              # The bootstrap caches written by config:cache, route:cache and event:cache (and all three by optimize)
    cached-boot.ts                  # How boot uses the bootstrap caches (see bootstrap-cache.ts)
    config-file.ts                  # Reading one config/<name>.ts outside a booted app, the way the app reads it
    config.ts                       # Typed config files (config/app.ts, config/database.ts, …) and the repository that serves them through
    current.ts                      # The *current application*: which app a helper (route(), config(), encrypt()) or a facade (Log, Cache
    database-connections.ts         # Several databases at once (CONSISTENCY #132, RFC-0007): the extra connections an app declares in
    database-safety.ts              # The checks an application's database connections get when they open (CONSISTENCY #132)
    database.ts                     # The application's database, Laravel-style: models just work inside requests and commands
    env.ts                          # Typed, validated environment variables for config/*.ts: Laravel's env('APP_DEBUG', false)
    fingerprint.ts                  # A fingerprint of the app's code, stored in every bootstrap cache
    framework-tables.ts             # The table names an app has configured for the framework's own modules
    helpers.ts                      # Friendly helpers, Laravel's config(), now(), app() and redirect(), without facades
    inject.ts                       # Constructor injection for controllers, middleware, policies and commands
    listeners.ts                    # Event listeners with Laravel 11's discovery: every app/listeners/*.listener.ts file exporting a class
    load.ts                         # Load an app the way node strut does: import bootstrap/app.ts
    mail.ts                         # Binding mail into an application at boot
    method-spoofing.ts              # Form method spoofing, Laravel's <input type="hidden" name="_method" value="DELETE">
    navigation.ts                   # The navigation registry: sidebar entries from the app and its packages
    notifications.ts                # Binding notifications into an application at boot
    package-messages.ts             # Package message catalogs, registered at runtime: app.addMessages(REDIS_MESSAGES_EN) in a provider's
    provider.ts                     # Service providers: Laravel's register() / boot() lifecycle, typed
    queued-notifications.ts         # Queued notifications on the framework's queue (RFC-0006 §14; notifications design in NEXT.md)
    registry.ts                     # The three registries an app fills in with declaration merging
    screen-validation.ts            # Boot-time validation of screen registrations (RFC-0016 §3.2, §3.3)
    screens.ts                      # The application's screen registry (RFC-0016 §3.3, §3.4): where add-ons register their admin pages at
    test-database.ts                # The test database: under APP_ENV=testing every connection uses its own test database (DB_TEST_DATABASE
  runtime/
    app-env.ts                      # APP_ENV, read the same way everywhere: by the CLI's production guard and by the runtime
    boot-validation.ts              # Boot validation: the settings the framework reads from config/*.ts
    boot.ts                         # Boot a loaded project: create the core application with the project's providers and config
    database-config.ts              # Map config/database.ts onto a DatabaseConfig
    default-provider.ts             # The zero-option framework provider (@strutvane/framework/provider), the one strutvane.config.ts registers
    dev-ui.ts                       # The web UI in node strut dev: the project's own Vite, mounted in middleware mode on the app's HTTP
    factory-generation.ts           # node strut migrate / sync: a **new** table's factory gets a definition from the migration
    inverse-relations.ts            # node strut migrate: the **parent side** of each relation a new model gets (acceptance H-01
    migrations.ts                   # node strut migrate for a project: diff the models against the last snapshot
    model-generation.ts             # node strut migrate / sync: a **new** table's model gets its mass-assignment list and its belongsTo
    poll-watch.ts                   # node strut dev restarting the server by **polling** instead of Node's --watch-path (acceptance D-03
    project.ts                      # Load a Strutvane project from disk: .env, strutvane.config.ts, config/*.ts
    resource-generation.ts          # node strut migrate, step 4 of the blueprint (§2.4): every table with a model gets a CRUD API
    schema-commands.ts              # The database commands of migration-first apps (blueprint §2.4, CONSISTENCY #78, #100, #121)
    seeders.ts                      # Seeders (database/seeders/*.seeder.ts) and hand-written migration declarations
    serve.ts                        # A minimal Node HTTP adapter for Web fetch handlers (no extra dependency)
    server-limits.ts                # How long, and how many, the Node server lets clients take
    server.ts                       # Load, boot and serve a project until a shutdown signal arrives
    storage-config.ts               # config/filesystems.ts → storage disks and signed-link serving for a Strutvane app (RFC-0002 §5)
    tenancy-check.ts                # node strut migrate in a teams app refuses a table that tenancy can never serve (acceptance B-01
  http/
    create-http-app.ts              # createHttpApp(app, options): the Hono host for a Strutvane application
    csrf.ts                         # CSRF protection for every unsafe request, on by default (blueprint §5.2; ported from spike 12)
    docs-page.ts                    # GET /docs: a readable page for the app's OpenAPI document
    errors.ts                       # Turning anything thrown during a request into an RFC 9457 problem (RFC-0003), via core's toProblem
    idempotency.ts                  # Idempotency-Key support (IETF httpapi Idempotency-Key draft; ported from spike 12)
    list-query.ts                   # The REST list-query protocol (ADR-0011): one module that both **serializes** (clients) and **parses**
    permissions.ts                  # Resolving the PermissionProvider for HTTP requests: **deny unless provided**
    policy-filter.ts                # The row filter an actor's action is limited to: the one place that turns a PermissionProvider filter
    proxy.ts                        # Reverse-proxy awareness: which client address, protocol and host a request really came from
    request-timeout.ts              # The request timeout: an upper bound on how long the app may take to produce a response
    resource-routes.ts              # The resource engine: every model gets list, show, create, update, delete and restore routes
    resource.ts                     # Resource configuration: how a model is exposed over HTTP
    route.ts                        # Custom API routes (app/http/routes/*.ts): endpoints that don't fit CRUD
    router-path.ts                  # The request path exactly as Hono's router sees it (percent-decoded with decodeURI rules
    security.ts                     # Security defaults for every HTTP response (docs/12 security model), as Hono middleware
    session-cookie.ts               # The session cookie's name, from ONE source (CONSISTENCY #24, #105)
    static-files.ts                 # Serving a built single-page UI (dist/web, the output of node strut build) from the same origin as the
    trusted-hosts.ts                # Trusted hosts: a request whose Host (or, behind a trusted proxy
    ui-paths.ts                     # Which requests the web UI may answer when the app serves it on the API's origin
    app/
      actor-owner.ts                # The owner key of a generated CRUD API (acceptance N-01, 2026-12-13)
      catalog.ts                    # The application core's client-facing problem codes and their English wording (RFC-0003)
      context.ts                    # HttpContext: everything a controller action, middleware or policy check needs about the current request
      csp-report.ts                 # The CSP violation report endpoint (POST /_strutvane/csp-report)
      csrf.ts                       # The csrf middleware for the application kernel
      errors.ts                     # How the HTTP kernel turns anything thrown into a response
      generated-resources.ts        # Who may use a generated CRUD resource that has no app/policies/<model>.policy.ts
      guards.ts                     # The auth, can, signed and idempotent middleware classes
      kernel.ts                     # The HTTP kernel's global stages: what runs for *every* request before routing
      manifest-relations.ts         # Many-to-many relations in the manifest (RFC-0011, acceptance H-02)
      manifest-screens.ts           # The screens and navigation members of the manifest (RFC-0016 §3.3, §3.4; §8 answers 4, 7)
      manifest.ts                   # The resource manifest of an application (GET /.well-known/strutvane.json, ADR-0014)
      memory-cache.ts               # In-memory cache store (memory driver, tests, limiter default)
      middleware.ts                 # Middleware: classes with a handle(ctx, next, ...params) method
      protection.ts                 # The "many ways" rule from the blueprint (§5.2), written once
      protections.ts                # The framework's protections, each usable in every style (see protection.ts)
      request-state.ts              # What the HTTP kernel works out about a request *before* routing
      resource-catalog.ts           # Describes app tables to a PermissionProvider
      resource-controller.ts        # Controllers: a plain Controller base (Laravel's empty App\Http\Controllers\Controller)
      resource-model.ts             # The contract between ResourceController and the ORM (spike 12's README
      role-map-policy.ts            # The policy of a generated CRUD resource that has no app/policies/<model>.policy.ts
      route-middleware.ts           # Work out the middleware a route really runs, from every style at once
      security-profile.ts           # Which protections apply to a route, and which were switched off and where
      served-policies.ts            # The policy each model is served under, as the app's routes decide it (security review of 0.5.6, H-1)
      throttle.ts                   # The throttle middleware: throttle:60,1 (60 requests per minute) or throttle:api (a named limiter
      web-ui.ts                     # The web UI next to the API, for an application (bootstrap/app.ts): one port serves both (docs/05 §1
  routing/
    route-helper.ts                 # The route export: Laravel's route('posts.show', { post }) URL helper
    route.ts                        # The Route builder used in routes/web.ts and routes/api.ts, in both of Laravel's styles
    router.ts                       # Turn routes files into one flat, validated route table: prefixes and name prefixes applied
    types.ts                        # The type-level half of routing: how '/posts/{post:slug}' becomes { post
    url.ts                          # URL generation: route('posts.show', { post }) (Laravel's route() helper) and signed links
  security/
    aead.ts                         # AES-256-GCM sealing and opening, shared by encrypt(), the config cache and env:encrypt
    app-url.ts                      # One rule for "is the app served over https?", read from APP_URL (config('app.url'))
    boot-guards.ts                  # Boot guards (ported from spike 12): settings so dangerous that the app refuses to start with them
    catalog.ts                      # The security kit's client-facing problem codes and their English wording (RFC-0003)
    control-characters.ts           # One check for ASCII control characters (U+0000 to U+001F and U+007F)
    cors.ts                         # CORS (ported from spike 12): off by default (same-origin apps don't need it)
    csrf-config.ts                  # Reads the CSRF settings an app keeps in config/session.ts (csrf
    encrypter.ts                    # encrypt() / decrypt() and the Crypt facade's engine: AES-256-GCM with key rotation
    http-client.ts                  # safeFetch: one HTTP request to a URL that users (or webhooks, or imported data) control
    http.ts                         # The HTTP client, Laravel's Http facade engine (doc 20 row "HTTP client")
    ip.ts                           # IP addresses as numbers: parsing, CIDR ranges and the special-purpose ranges that must never be reached
    keyring.ts                      # The app's keys: APP_KEY plus the retired keys in APP_PREVIOUS_KEYS
    redirect.ts                     # The open-redirect guard and Laravel's redirect() shape (ported from spike 12)
    safe-json.ts                    # Prototype-pollution-safe JSON parsing with depth and key-count limits
    secure-headers.ts               # Security headers on every response, errors included (ported from spike 12)
    setting-error.ts                # The error each security area's resolver throws with *all* the problems it found
    settings.ts                     # The app's security settings, collected (in bootstrap/app.ts
    signer.ts                       # The one URL signer (CONSISTENCY #64): signed routes, temporary signed routes
  auth/
    gate.ts                         # Policies and the gate: Laravel's authorization, with one deliberate change
    policies.ts                     # Policy discovery (CONSISTENCY #73): model Post → app/policies/post.policy.ts
  validation/
    form-request.ts                 # Form requests: Laravel's StorePostRequest with rules() and authorize()
    from-metadata.ts                # Default validation rules derived from a resource's metadata
  session/
    contract.ts                     # The session store seam
    file-store.ts                   # The framework's file session store, storage/framework/sessions
  exceptions/
    code-frame.ts                   # Read an error's stack and show the code around the line that threw, like Laravel's Ignition
    debug-page.ts                   # The developer error page (Ignition-like), its "Copy as Markdown for AI" twin and the JSON debug member
    error-page.ts                   # The plain HTML page a browser gets for a "not found" (acceptance B-18, 0.5.7)
    error-report.ts                 # Everything the developer error page shows, gathered once and **redacted once**, so the HTML page
    handler.ts                      # The exception handler: Laravel's withExceptions(...)
    index.ts                        # Exceptions: withExceptions() settings, the handler, the developer error page with its "Copy as Markdown
    report.ts                       # The exception handler's container token and Laravel's report() helper
  logging/
    app.ts                          # How an application gets its log manager: config/logging.ts
    config.ts                       # config/logging: channels, and how .env fills them in (ADR-0022 §2–§3)
    context.ts                      # Request context carried implicitly through async calls (AsyncLocalStorage)
    files.ts                        # Log file naming, ordering, retention and clearing (ADR-0022 §6, keeping ADR-0015's rules)
    index.ts                        # @strutvane/framework/log: Laravel-style logging, built into the framework (ADR-0022
    levels.ts                       # Log levels: the eight RFC 5424 severities, as in Laravel (ADR-0022)
    logger.ts                       # The logger front end (RFC-0004, ADR-0015, ADR-0022)
    manager.ts                      # The log manager: Laravel's Log facade for Strutvane (ADR-0022 §7)
    noop.ts                         # The no-op logger: every call is a cheap no-op, so code that holds a logger never needs to check whether
    own.ts                          # Writing a key as data, never as the prototype
    queue.ts                        # Bounded, priority-aware queue of serialised log lines (RFC-0004 §6, "log flooding")
    read.ts                         # Reading log files safely while they are being written: backwards in bounded chunks
    record.ts                       # Building one log record in the contracts' LogRecord shape
    redact.ts                       # The sanitiser: turns ANY value into a JSON-safe, size-bounded, redacted copy
    serialize.ts                    # Record → exactly ONE line of NDJSON
    shutdown.ts                     # Flush logs on shutdown without ever blocking it (RFC-0004 §6, ADR-0015)
    sink.ts                         # A sink: the delivery half of one channel (ADR-0015's pipeline, per channel)
    token.ts                        # The container token for the app's log manager (the object behind the Log facade)
    commands/
      list.ts                       # log:list and log:clear (ADR-0022 §8) as pure functions over log sources; the command adapter only parses
      sources.ts                    # Where the log commands look: the file channels of the resolved config/logging, as (directory
      tail.ts                       # log:tail: the newest records, then (with follow) new ones as they are written
    format/
      formatter.ts                  # Choosing a file/console format (LOG_FORMAT, ADR-0022): line (readable, the default) or json (NDJSON
      line.ts                       # The line format (ADR-0022): readable like Laravel's log files, and still exactly one record per line
      parse.ts                      # Read one log line back into a record, whichever format wrote it
    net/
      webhook.ts                    # The slack channel's HTTPS POST (ADR-0022 §2), on top of the framework's SSRF-safe client
    transports/
      console.ts                    # Console transports: the stdout and stderr channels (for containers
      file.ts                       # The file transport behind the single and daily channels: a size cap per file
      slack.ts                      # The slack channel's transport (ADR-0022 §2): important records to an incoming webhook
      types.ts                      # Transport interfaces: where serialised log lines go
  maintenance/
    catalog.ts                      # The client-facing problem code of maintenance mode (RFC-0003), lowercase snake_case (CONSISTENCY #68)
    maintenance.ts                  # Maintenance mode, Laravel's php artisan down / up: the per-request check the HTTP kernel runs between
    page.ts                         # The --render page of node strut down: an .html file inside resources/views
    state.ts                        # The maintenance-mode state file, storage/framework/down (Laravel's)
  facades/
    cache.ts                        # The Cache facade: the current app's caches (config/cache.ts), Laravel's Cache
    coming-soon.ts                  # The facades whose subsystems are not built yet: Hash (Queue and Bus arrived with RFC-0006; Mail and
    crypt.ts                        # The Crypt facade: the current app's encrypter (AES-256-GCM under a key derived from APP_KEY
    db.ts                           # The DB facade: the current app's primary database connection (the Database contract), Laravel's DB
    event.ts                        # The Event facade: the current app's domain event bus (core EventBusToken), Laravel's Event
    facade.ts                       # The machinery behind every facade: resolve a service from the **current application's container** on
    http.ts                         # The Http facade: the current app's SSRF-safe HTTP client (security/http.ts), Laravel's Http
    index.ts                        # Facades: typed static accessors that resolve from the **current application's container** on every call
    log.ts                          # The Log facade and the logger() helper (ADR-0022 §7): Laravel's Log::info(), Log::channel()
    mail.ts                         # The Mail facade: the current app's mail manager (config/mail.ts), Laravel's Mail
    notification.ts                 # The Notification facade: the current app's notification manager, Laravel's Notification
    queue.ts                        # The Queue and Bus facades (RFC-0006 §3): the current app's queue manager, Laravel's Queue:: and Bus
    route.ts                        # The Route facade: read-only questions about the current app's routes and the current request's route
    storage.ts                      # The Storage facade: the current app's disks (config/filesystems.ts), Laravel's Storage
    url.ts                          # The Url facade: the current app's URL generator, Laravel's URL
  openapi/
    document.ts                     # OpenAPI 3.1 for the resource API (ADR-0011), served at /openapi.json
    manifest.ts                     # The resource manifest at /.well-known/strutvane.json: everything @strutvane/ui
  testing/
    app-client.ts                   # Laravel's feature-test helpers for an Application: requests go straight into app.handle() (no port
    define-factory.ts               # defineFactory(): the factory files node strut make:factory / node strut make:model generate
    factory.ts                      # factory(Model): build and persist valid records with sensible, deterministic values per field kind
    index.ts                        # @strutvane/framework/testing: helpers for testing Strutvane apps against a real database
    test-app.ts                     # createTestApp(): a booted application, a migrated real database (SQLite in memory by default
  entries/
    database.ts                     # @strutvane/framework/database: the Strutvane ORM and everything around it
    http.ts                         # @strutvane/framework/http: custom routes and resource definitions for app code
    provider.ts                     # @strutvane/framework/provider: the zero-option provider registered in strutvane.config.ts
    queue.ts                        # @strutvane/framework/queue: jobs, dispatch, the worker and the queue's extension points (RFC-0006)
    schedule.ts                     # @strutvane/framework/schedule: the task scheduler (Laravel's task scheduling)
    schema.ts                       # @strutvane/framework/schema: what migration files import
  support/
    atomic-write.ts                 # Atomic file writes: write a temporary file in the same folder, then rename it over the target
    env-file.ts                     # Safe .env editing for node strut key:rotate (and anything else that changes a few keys)
    lazy.ts                         # Load a heavy dependency the first time it is used, not when the module that needs it loads
    real-path.ts                    # The real path of a project root, resolved once, up front
    source-text.ts                  # Reading TypeScript source as text, without running it or loading a compiler
    str.ts                          # Small string helpers shared by routing, generators and friendly error messages
```

## 2. Public API

Imports are by subpath. The list below covers every exported subpath in `package.json`.

| Subpath | Built from | What it exports |
|---|---|---|
| `.` | `src/index.ts` | The application, routing helpers, controllers, protections, data and model helpers, security, storage, mail, notifications, migrations, errors and messages, server start functions |
| `./provider` | `src/provider.ts` via `entries/provider.ts` | A default provider (`createDefaultFrameworkProvider()`) registered in `strutvane.config.ts` |
| `./http` | `entries/http.ts` | `defineResource`, custom route types, `HTTP_HOOKS`, CSRF options, session cookie names, `route` |
| `./database` | `entries/database.ts` | The ORM, `TableRegistry`, `openDatabase`, factories, seeding, migration runner, sandbox, introspection |
| `./schema` | `entries/schema.ts` | `migration()`, `Blueprint` and column builder types, schema snapshot types, `SchemaError` |
| `./queue` | `entries/queue.ts` | `defineJob`, `QueueManager`, `Worker`, drivers, stores, `registerQueueDriver` |
| `./schedule` | `entries/schedule.ts` | `defineSchedule`, `Scheduler`, `ScheduleWorker`, cron helpers, lock stores |
| `./commands` | `src/commands.ts` | The command list the CLI loads: `migrate`, `migrate:status`, `db:seed`, `migrate:*`, `sync`, `start`, `dev`, `build` |
| `./testing` | `src/testing/index.ts` | `testClient`, `createTestApp`, `defineFactory`, `factory`, `queueDriverContract` |
| `./contracts` | `src/contracts/index.ts` | Shared types and constants (section 3.1) |
| `./core` | `src/core/index.ts` | Kernel (section 3.2) |
| `./devkit` | `src/devkit/index.ts` | Installer and generator SDK (section 3.4) |
| `./console` | `src/console/index.ts` | `runCli`, `defineCommand`, `CliError`, `EXIT`, `BUILTIN_COMMANDS`, `main` |
| `./facades` | `src/facades/index.ts` | `Cache`, `Crypt`, `DB`, `Event`, `Http`, `Log`, `Mail`, `Notification`, `Queue`, `Bus`, `Route`, `Storage`, `Url`, `Hash` (placeholder), `logger()` |
| `./log` | `src/logging/index.ts` | Log manager, channel config, formats, log readers, `report` |

### 2.1 Main signatures used by apps

| Export | Signature (simplified) | Purpose |
|---|---|---|
| `Application.configure` | `({ basePath, env? }) => ApplicationBuilder` | Start building an app |
| `ApplicationBuilder.withConfig` | `(files: ConfigFiles) => this` | Config files |
| `ApplicationBuilder.withProviders` | `(providers: AnyProvider[]) => this` | Service providers |
| `ApplicationBuilder.withRouting` | `({ web, api, apiPrefix, health, bindings }) => this` | Route files |
| `ApplicationBuilder.withMiddleware` | `(configure: (m: MiddlewareConfig) => void) => this` | Aliases, groups, limiters, abilities, security |
| `ApplicationBuilder.withExceptions` | `(configure: (e: ExceptionsConfig) => void) => this` | Error reporting and rendering |
| `ApplicationBuilder.withCommands` / `withSchedule` | `(commands)` / `(definition)` | App commands and schedule |
| `ApplicationBuilder.create` | `() => Application` | Build (no IO) |
| `Application.handle` | `(request: Request, info?: RequestInfo) => Promise<Response>` | The fetch handler |
| `Application.boot` / `shutdown` | `() => Promise<void>` / `(options?) => Promise<ShutdownReport>` | Lifecycle |
| `Application.make` / `env` / `run` | container lookup / env value / run code as this app | Helpers |
| `Application.addRoutes` / `addCommand` / `addSchedule` / `addMessages` | provider hooks | Package contributions |
| `Application.serveUi` / `forceDebug` | before boot only | Server options |
| `defineConfig` | `((env: Env) => T) => ConfigDefinition<T>` | Typed config file |
| `config` / `now` / `app` / `redirect` | helpers without facades | Laravel-style helpers |
| `Route.get/post/put/patch/delete/options/match/any/resource/apiResource/singleton/apiSingleton/group/fallback` | builder | Routes |
| `ResourceController` / `resourceController(model)` | base class / factory | CRUD |
| `allows` / `authorize` / `hasAdminRole` / `currentTeam` / `hasTeamRole` | policy helpers | Gate |
| `ServiceProvider` | `register(app)`, `boot(app)`, `shutdown(app)` | Provider base class |

## 3. Module by module

### 3.1 `contracts`: the shared language

`contracts` imports nothing from the framework. Add-ons type against it, so a change needs an RFC.

| File | Main types and constants |
|---|---|
| `actor.ts` | `Actor` (`id`, `type`, `tenantId?`, `roles`, `permissions?`, `attrs`), `ActorType`, `Permission` |
| `permission.ts` | `PermissionProvider` (`can`, `filterFor`, optional `filterableFields`), `Decision`, `ResourceRef` |
| `query-filter.ts` | `QueryFilter` AST (and, or, not, comparisons, set, null, text, between, constant), `FILTER_OPERATORS`, `ActorRef` |
| `list-query.ts` | `ListQuery`, `PageRequest`, `PageInfo`, `ListResult`, `LIST_QUERY_LIMITS` (default page 25, max 100) |
| `problem.ts` | `Problem`, `ValidationIssue`, `ProblemCode`, `PROBLEM_CODES`, `PROBLEM_CONTENT_TYPE` |
| `http-hooks.ts` | `HTTP_HOOKS`, `HttpRequestHookPayload`, `HttpResponseHookPayload` |
| `manifest.ts` | `ResourceManifest`, field, relation and screen descriptors, `MANIFEST_PATH`, `MANIFEST_VERSION`, `SCREENS_VERSION` |
| `screens.ts` | `ScreenRegistry`, `ScreenRegistrar`, `ScreenRegistration` |
| `installer.ts` | `Installer`, `InstallContext`, `InstallFs`, `InstallEnv`, `InstallDeps`, `InstallConfig` |
| `events.ts` | `DomainEvent`, `AuditEvent`, `ActorStamp`, `FieldChange` |
| `logger.ts` | `Logger`, `LogRecord`, `LOG_LEVELS`, `LOG_LEVEL_SEVERITY` |
| `storage.ts` / `queue.ts` / `tenancy.ts` | `StorageDisk` / `QueueDriver`, `QueueLockStore` / `TenantContext`, `TENANT_STRATEGIES` |
| `resource-catalog.ts` | `ResourceCatalog`, `ResourceDescription` |
| `field-type.ts`, `standard-schema.ts` | `FieldType` extension point, Standard Schema v1 |

```mermaid
classDiagram
  %% The two contracts that connect authorization to the framework.
  class PermissionProvider {
    <<interface>>
    +can(actor, action, resource) Promise~Decision~
    +filterFor(actor, action, resourceType) Promise~QueryFilter~
    +filterableFields(actor, resourceType) Promise~Set~
  }
  class Actor {
    +id string
    +type ActorType
    +tenantId string
    +roles List~string~
    +attrs Record
  }
  class Decision {
    +allowed boolean
    +reason string
  }
  class QueryFilter {
    <<union>>
    +op string
  }
  PermissionProvider ..> Actor : receives
  PermissionProvider ..> Decision : returns
  PermissionProvider ..> QueryFilter : returns
```

1. `can` answers one question about one actor and action.
2. `filterFor` answers "which rows" as data, so it can run in SQL and in memory with the same result ([ADR-0008](../../adr/0008-policy-predicates-two-valued-semantics.md)).
3. `filterableFields` is optional. `tenantId` on `Actor` is optional.

### 3.2 `core`: the kernel

#### Application and providers (`core/application.ts`)

`createApp({ config, providers, clock? })` builds a small application: a frozen config tree, a container and a list of providers. It seeds these bindings: `ClockToken`, `IdGeneratorToken`, `LoggerToken`, `MessagesToken`, `ErrorRegistryToken`, `EventBusToken`, `HooksToken`.

| Method | Behaviour |
|---|---|
| `boot()` | Only from state `created`. Runs all `register()` (must be synchronous), then all `boot()` in order. A failure sets `failed` and throws `ProviderError(provider, phase, cause)` |
| `shutdown({ timeoutMs = 10000 })` | Idempotent. Stops booted providers in reverse order, then `container.dispose()`. Returns `{ timedOut, errors }` |
| `config(path)` | Reads the frozen tree by dot path |

Duplicate provider names are refused.

#### Container (`core/container.ts`)

```mermaid
classDiagram
  %% The dependency injection container. No reflection, no decorators.
  class Container {
    <<interface>>
    +bind(token, factory) Container
    +singleton(token, factory, options) Container
    +scoped(token, factory, options) Container
    +value(token, value) Container
    +make(token) T
    +has(token) boolean
    +createScope() Container
    +onDispose(cleanup) void
    +dispose() Promise~void~
  }
  class Token {
    +id symbol
    +name string
  }
  class ContainerError {
    +code ContainerErrorCode
  }
  Container ..> Token : resolves by
  Container ..> ContainerError : throws
```

1. A `Token<T>` carries the type, so `make()` returns `T` without casts. Two tokens with the same name are still different.
2. Lifetimes: `bind` (new each time), `singleton`, `scoped` (one per child scope; resolving from the root is `scope_required`), `value`.
3. Errors: `unknown_token`, `circular_dependency` (with the chain), `scope_required`, `already_resolved` (rebinding after first use is refused), `disposed`.
4. `dispose()` runs cleanups in reverse order and raises an `AggregateError` if any fail.

#### Events and hooks (`core/events.ts`, `core/hooks.ts`)

| | Event bus | Hook registry |
|---|---|---|
| Purpose | Announce facts | Change a pipeline |
| API | `on`, `once`, `emit`, `listenerCount` | `on(hook, handler, { name, before, after, failSoft })`, `run`, `order` |
| Failure | Listeners run with `allSettled`; errors are returned, not thrown (unless `throwListenerErrors`) | A handler error throws `HookError`, unless `failSoft` |
| Order | Registration | Topological sort of `before`/`after`, then registration; a cycle throws at registration |
| Envelope | `id` (UUIDv7), `type`, `version`, `payload`, `occurredAt`, `idempotencyKey`, `tenantId?`, `actor?`, `correlationId?` | The payload; a handler may return a new one or call `stop()` |

#### Context, errors, messages

- `core/context.ts`: `runWithContext(ctx, fn)` and `currentContext()` use `AsyncLocalStorage`. Nested calls merge. Fields: `requestId`, `traceId`, `actor`, `tenant`, `locale`, `extras`.
- `core/errors/`: `StrutvaneError(code, { status, params, cause, headers })` and subclasses `ValidationError` (422, needs at least one issue), `DomainError` (422), `NotFoundError` (404), `ForbiddenError` (403), `UnauthenticatedError` (401), `ConflictError` (409), `RateLimitedError` (429), `ServiceUnavailableError` (503). `createErrorRegistry()` refuses a duplicate code and a status outside 400 to 599. `toProblem()` never throws: on its own failure it returns a plain 500. `legacy-codes.ts` maps old uppercase codes.
- `core/messages/`: `createMessages()` with three layers (app, package, builtin) plus per-field and per-resource overrides, a locale fallback chain, and a small `{param}`/plural formatter. `negotiateLocale()` reads `Accept-Language`.
- Other: `clock.ts` (`systemClock`, `createTestClock`), `uuid.ts` (`uuidv7`), `config.ts` (`deepFreeze`, `getConfigValue`), `env.ts` (`defineEnv`), `inflection.ts`, `package-manager.ts`, `logger/` (fallback JSON logger with redaction).

```mermaid
classDiagram
  %% Error classes.
  class StrutvaneError {
    +code string
    +status number
    +params Record
    +headers Record
  }
  class ValidationError {
    +issues List~IssueInput~
  }
  StrutvaneError <|-- ValidationError
  StrutvaneError <|-- DomainError
  StrutvaneError <|-- NotFoundError
  StrutvaneError <|-- ForbiddenError
  StrutvaneError <|-- UnauthenticatedError
  StrutvaneError <|-- ConflictError
  StrutvaneError <|-- RateLimitedError
  StrutvaneError <|-- ServiceUnavailableError
  Error <|-- StrutvaneError
```

1. Code, status and parameters travel with the error. The words come from catalogs at render time.

### 3.3 `foundation`: the application

`foundation/application.ts` → `Application` implements the core `Application` interface and **wraps** a core app. There is one container and one lifecycle.

```mermaid
classDiagram
  %% The Application, its builder and the pieces it composes.
  class Application {
    +basePath string
    +navigation NavigationRegistry
    +events ListenerRegistry
    +configure(options) ApplicationBuilder
    +boot() Promise~void~
    +handle(request, info) Promise~Response~
    +shutdown(options) Promise~ShutdownReport~
    +make(token) T
    +env(name) string
    +run(work) T
    +addRoutes(source, options) void
    +addCommand(command) void
    +addSchedule(definition) void
    +addMessages(catalogs) void
    +serveUi(options) Application
    +forceDebug() Application
    +loggingConfig() LoggingConfigResult
  }
  class ApplicationBuilder {
    +withConfig(files) ApplicationBuilder
    +withProviders(list) ApplicationBuilder
    +withRouting(options) ApplicationBuilder
    +withMiddleware(fn) ApplicationBuilder
    +withExceptions(fn) ApplicationBuilder
    +withCommands(list) ApplicationBuilder
    +withSchedule(definition) ApplicationBuilder
    +create() Application
  }
  class ServiceProvider {
    <<abstract>>
    +register(app) void
    +boot(app) Promise~void~
    +shutdown(app) Promise~void~
  }
  class MiddlewareConfig {
    +alias(map) MiddlewareConfig
    +prependToGroup(group, refs) MiddlewareConfig
    +rateLimiter(name, definition) MiddlewareConfig
    +defineAbility(name, check) MiddlewareConfig
    +requestTimeout(ms) MiddlewareConfig
  }
  class ExceptionsConfig {
    +dontReport(classes) ExceptionsConfig
    +report(callback) ExceptionsConfig
    +render(callback) ExceptionsConfig
    +throttle(options) ExceptionsConfig
  }
  ApplicationBuilder ..> Application : creates
  Application o-- ServiceProvider : runs
  Application *-- MiddlewareConfig
  Application *-- ExceptionsConfig
```

1. The builder only collects a "blueprint". `create()` passes it to the constructor.
2. The constructor builds the core app with the provider list `[strutvane.kernel, ...adapted app providers, strutvane.kernel.checks]` and binds the message catalogs, the cache, mail and notification driver registries, and the log manager.
3. `#adapt()` turns a `ServiceProvider` class or a plain provider object into a core provider. `register()` returning a Promise is `async_register`.

**Private helpers of `Application` worth knowing** (names as in the code):

| Method | What it does |
|---|---|
| `#boot()` | Env, config (maybe cached), boot guards, keyring, apply `withMiddleware`/`withExceptions`, core aliases, then `core.boot()` |
| `#bootKernel()` | Defaults, storage, schema snapshot, relation allow list, tenancy, database binding, queue, mail, notifications, session cookie, security settings, error handler, route table, URL generator, global stages, bootstrap caches, listeners |
| `#bootChecks()` | Screen registry checks, then route checks (skipped if a route cache matches) |
| `#checkRoutes()` / `#checkController()` | Abilities, limiters, signed route names, `{param:field}` bindings, controller methods, internal tables, policies |
| `#route()`, `#dispatch()`, `#bindModels()`, `#invoke()` | Request handling |
| `#manifest()` | `GET /.well-known/strutvane.json` |
| `#servedPolicy()` | Which policy a model is served under (used for related checks) |
| `#bindDefaults()` | Fills container tokens a provider did not bind |
| `#asTenant()` | Runs work inside `runWithTenant` when tenancy is on |

Default bindings filled only if missing: `EncrypterToken`, `UsedSignatureStoreToken` (memory), `UrlSignerToken`, `HttpClientToken`, `MaintenanceCheckToken`, `CacheManagerToken`, `CacheToken`, `SessionStoreToken` (file store), `IdempotencyStoreToken` (memory), `RateLimitStoreToken` (the cache store), `PolicyRegistryToken`, `ResourceCatalogToken`.

**Other files in `foundation`:**

| File | Key symbols | Role |
|---|---|---|
| `config.ts` | `defineConfig`, `ConfigRepository`, `ConfigError` | Each `config/*.ts` is a function of `Env`. All problems are collected and reported together |
| `env.ts` | `Env` (`string`, `optional`, `integer`, `boolean`, `oneOf`, `url`), `loadEnvSource`, `shadowedEnvKeys` | `.env` under the process environment; the process wins |
| `provider.ts` | `ServiceProvider`, `isProviderClass` | Provider base class |
| `inject.ts` | `build`, `buildUnchecked`, `resolveKey` | `static inject = [TokenA, ClassB]` constructor injection, with cycle detection |
| `current.ts` | `runInApplication`, `currentApplication` | Lets `config()` and facades find the app (`no_current_application` otherwise) |
| `helpers.ts`, `registry.ts` | `config`, `now`, `app`, `redirect`; `RouteRegistry`, `ConfigRegistry`, `UserRegistry` | Typed helpers by declaration merging |
| `database.ts`, `database-connections.ts`, `database-safety.ts` | `bindDatabase`, `DatabaseManager`, `configureTenancy`, `runtimeRoleGuard` | Lazy connections; extra named connections (`DB_<NAME>_*`, RFC-0007); runtime role checks |
| `bootstrap-cache.ts`, `cached-boot.ts`, `fingerprint.ts` | `writeCache`, `readCache`, `codeFingerprint` | Sealed caches, see 5.3 |
| `listeners.ts` | `discoverListeners`, `ListenerRegistry` | `app/listeners/*.listener.ts` classes with `handle()` |
| `method-spoofing.ts` | `spoofedMethod` | `_method` for HTML forms (`invalid_method_override`) |
| `navigation.ts`, `screens.ts`, `screen-validation.ts` | `NavigationRegistry`, `AppScreenRegistry`, `checkRegistration` | RFC-0016 admin screens; frozen before checks |
| `mail.ts`, `notifications.ts`, `queued-notifications.ts` | `bindMail`, `bindNotifications`, `bindNotificationQueue` | Wire background modules; job name `strutvane.notification.send` |
| `package-messages.ts`, `framework-tables.ts`, `config-file.ts`, `load.ts`, `test-database.ts`, `boot-error.ts` | | Package catalogs, configured table names, reading one config file, loading `bootstrap/app.ts`, separate test database, `BootError(code, message, hint)` |

### 3.4 `devkit`: installers and generators

Devkit is the SDK for `add`, `remove`, `make:*` and `upgrade`. Its promise: **all files change, or none**.

```mermaid
classDiagram
  %% The installer context and the staged file system under it.
  class DevkitInstaller {
    <<interface>>
    +name string
    +enhances List~string~
    +install(context) Promise~void~
    +uninstall(context) Promise~void~
  }
  class DevkitInstallContext {
    +projectRoot string
    +answers Record
    +dryRun boolean
    +has(name) boolean
    +fs StagedFs
    +env EnvEditor
    +deps DepsEditor
    +config ConfigPatcher
    +app AppPatcher
  }
  class StagedFs {
    <<interface>>
    +write(path, content, options) Promise~void~
    +remove(path) Promise~void~
    +changes() Promise~List~
    +diff(options) Promise~string~
    +commit() Promise~List~
    +discard() void
  }
  DevkitInstaller ..> DevkitInstallContext : receives
  DevkitInstallContext *-- StagedFs
```

1. `runInstaller()` builds a `StagedFs`, then the editors on top of it, then calls `install` or `uninstall`.
2. Any thrown error discards everything and becomes `installer_failed` ("nothing was changed").
3. A dry run shows the diff, with secret values redacted, and discards. `checkIdempotent()` helps tests: a second install must change nothing.

| File | Role |
|---|---|
| `staged-fs.ts` | In-memory changes with diff and commit |
| `transaction.ts` | Commit protocol: stage under `.strutvane/staging/<tx>/` with backups and `journal.json`, rename into place, roll back on failure, recover after a crash |
| `paths.ts` | One gate for paths: project-relative only, no escape, no protected folders |
| `env-editor.ts` | Adds keys to `.env` and `.env.example` in sections; secrets only in `.env` |
| `deps-editor.ts` | Edits `package.json` dependencies, refuses local specs (`local_dependency_spec`) |
| `config-patcher.ts`, `app-patcher.ts` | Register a provider in `strutvane.config.ts` or `bootstrap/providers.ts` and `config/index.ts` using the parsed AST |
| `generator.ts` | `defineGenerator`, `validateInput`, `runGenerator` |
| `merge/merge.ts` | `mergeThreeWay`, `mergeTwoWay`, conflict markers |
| `merge/upgrade.ts` | `planUpgrade` → `renderUpgradePreview` → `applyUpgrade`, `recordEjection` |
| `merge/lock.ts`, `header.ts`, `format.ts` | `.strutvane/lock.json` and base copies; a one-line template header; optional formatter |
| `io.ts`, `text.ts`, `secret-files.ts`, `errors.ts` | Injected file system, line endings and BOM, redaction, `DevkitError` |

### 3.5 `console`: the command line

#### The runner (`console/framework/run.ts` → `runCli`)

| Step | Where | What |
|---|---|---|
| 1 | `globals.ts` → `scanCommandLine` | Find words and global flags before knowing the command |
| 2 | `project/project.ts` → `findProjectRoot`, `boundary.ts` | Find the root; only allowed folders and owners |
| 3 | `router.ts` → `resolveCommand` | Longest match of up to 3 leading words joined by `:`; unique prefixes; destructive and `install:` names need exact input |
| 4 | `plugin-commands.ts` → `loadPluginCommands`, `commands/packages.ts` → `installerCommands`, app commands | Merge; a placeholder built-in may be replaced |
| 5 | `parse.ts` → `parseCommandLine` | `node:util.parseArgs`; unknown flags only if the command allows them |
| 6 | `app-env.ts` → `resolveAppEnv` | `APP_ENV` from process, `.env.<--env>`, `.env` |
| 7 | guard | Destructive commands: need `--force --i-understand` outside safe environments |
| 8 | `command.run(ctx)` | Returns data and an exit code |
| 9 | `output.ts`, `errors.ts` → `toFailure` | Human text, or one JSON envelope (`schemaVersion: 1`, `ok`, `command`, `exitCode`, `data`, `error`, `warnings`) |

Global flags: `--json`, `--dry-run`, `--diff`, `--yes`/`-y`, `--interactive`, `--force`, `--cwd`, `--env`, `--verbose`/`-v`, `--quiet`/`-q`, `--color`, `--help`/`-h`, plus `--version`. A non-interactive run never blocks on a prompt (`prompter.ts`).

```mermaid
classDiagram
  %% The command model: built-ins and contributed commands share it.
  class CommandDefinition {
    +name string
    +description string
    +aliases List~string~
    +args ArgMap
    +flags FlagMap
    +placeholder boolean
    +destructive boolean
    +exactOnly boolean
    +requiresProject boolean
    +run(ctx) CommandOutcome
  }
  class CommandContext {
    +args ArgValues
    +flags FlagValues
    +globals GlobalOptions
    +project Project
    +out Output
    +prompt Prompter
    +services CliServices
    +appEnv string
    +guardDestructive() void
    +packageMigrations() List~PackageMigrationDir~
  }
  CommandDefinition ..> CommandContext : receives
```

1. `defineCommand()` is the only way to declare one. `commandProblems()` validates contributed objects (kebab-case names, `description`, `run`, flag types).

#### All commands

Built-in (from `commands/builtins.ts`, loaded by the CLI itself):

| Command | What it does | Flags and arguments |
|---|---|---|
| `about` | Versions of CLI, Node and Strutvane packages | |
| `doctor` | Check Node, project, env files, app or registry, plugins | `--global` |
| `env:check` | Compare `.env` with `.env.example` | `--strict` |
| `key:generate` | Write `APP_KEY` into `.env` | `--show` |
| `design:use <name>` | Switch the UI design package | |
| `make:model <name> [fields]` | Model with policy, factory, seeder, feature test | `--all --policy --factory --seeder --test --api --ui --tenant --audit --soft-deletes --timestamps --migration --seed` |
| `make:resource <model>` | Resource file (actions and hooks) | `--actions --hooks` |
| `make:policy <model>` | Deny-by-default policy | `--template` |
| `make:migration <name>` | Migration (and the model for `create_*_table`) | `--seeder --factory --global --sql --table` |
| `make:seeder <name>` | Database seeder | `--model --count` |
| `make:factory <model>` | Factory with fake data | |
| `make:test <name>` | Feature, unit or e2e test | `--unit --model` |
| `registry:build` / `registry:watch` | Compile `.strutvane/registry.gen.ts` | `--check` / `--debounce` |
| `routes` | Routes from the registry | `--method --path --model` |
| `models` / `permissions` | Models / permissions in use | `--model` |
| `add [package]` | Install a package and run its installer (no name: list catalogue) | extra flags go to the installer |
| `remove <package>` | Reverse the installer, uninstall | `--keep-data --keep-package` |
| `upgrade` | Bump packages and three-way merge owned files | `--to --channel --typecheck` |

Laravel-style app commands (`commands/app/`, need `bootstrap/app.ts`):

| Command | What it does | Flags and arguments |
|---|---|---|
| `optimize` / `optimize:clear` | Write / remove all bootstrap caches | `--force-debug` |
| `config:cache`, `config:clear`, `route:cache`, `route:clear`, `event:cache`, `event:clear` | One cache at a time (`bootstrap-caches.ts`) | `--force-debug` |
| `event:list` | Events and listeners | `--event` |
| `cache:clear` / `cache:forget <key>` / `cache:table` / `cache:prune-stale` | Application cache | `--store --tenant --tags` |
| `key:rotate` | New `APP_KEY`, old one first in `APP_PREVIOUS_KEYS` | |
| `env:encrypt` / `env:decrypt` | Sealed env file that can be committed | `--key` |
| `down` / `up` | Maintenance mode | `down`: `--secret --with-secret --retry --refresh --redirect --render` |
| `log:tail` / `log:list` / `log:clear` | Log files | `--channel --level --grep --since --lines --follow`; `--days` |
| `queue:table` | Queue tables migration | `--force` |
| `queue:work [connection]` | Process jobs | `--queue --sleep --timeout --memory --max-jobs --max-time --rest --stop-when-empty --once` |
| `queue:restart` / `queue:failed` / `queue:retry <ids>` / `queue:forget <id>` / `queue:flush` / `queue:clear [connection]` | Manage jobs | `flush --hours`, `clear --queue` |
| `mail:test <to>` | Send a test mail | `--mailer` |
| `notifications:table` / `notifications:prune` | Table migration / delete old | `--force`; `--days --read` |
| `session:flush` | Sign everyone out | |
| `security:check` | Deployment checks in one report | `--audit --offline` |
| `route:list` | Every route | `--path --name --method --security` |
| `storage:link` | Link `public/storage` | `--force` |
| `schedule:run` / `schedule:work` / `schedule:list` / `schedule:test` / `schedule:table` / `schedule:clear-locks` | Scheduler | `list --timezone`, `test --name` |
| `make:command` / `make:rule` / `make:observer` / `make:controller` | App code generators | `--command`; `--model`; `--resource --model` |

Contributed by the framework's own `strutvane.commands` (`src/commands.ts`, `runtime/schema-commands.ts`):

| Command | What it does | Flags |
|---|---|---|
| `migrate` | Migrate (runs the migration-first runner when the project has schema migrations or a schema snapshot, or has no `strutvane.config.ts`; else it diffs models) | `--name --allow-destructive --rename --separate`; migration-first: `--pretend --step --seed --force --isolated --database --replay-timeout` |
| `migrate:status` | Applied, pending, drifted | `--database --replay-timeout` |
| `db:seed` | Run seeders | `--class --tenant --force --database` |
| `migrate:rollback` / `reset` / `refresh` / `fresh` | Destructive maintenance | `--step --batch --pretend` (rollback), `--seed` (refresh, fresh) |
| `sync` | Regenerate `.strutvane/` artifacts from migrations | `--replay-timeout` |
| `start` | Serve the API and built UI | `--port --host --force-debug` |
| `dev` | API and Vite on one port, restart on change | same |
| `build` | Check the app boots, build the UI | |

Also: `help`, `list`, and one `install:<name>` per installed package with an installer. Placeholders (`commands/framework.ts`) for `migrate:squash`, `db:pull`, `db:wipe`, `db:shell`, `db:studio`, `db:backup` and `db:restore` report that the framework does not provide them yet.

#### Generators, registry, project facts

- `console/make/`: `generators.ts` (devkit generators), `fields.ts` (the `name:type` mini-language of `make:model`), `migration-first.ts` and `migration-stubs.ts` (`create_posts_table` naming), `templates.ts`, `app-test-stubs.ts`, `app-tenancy.ts` (teams apps get `t.tenant()`), `seeder-registration.ts`, `apply.ts` (shared run, dry run, `--force`).
- `console/registry/`: a compiler for the older conventions table (`app/models/*.model.ts`, `app/resources`, `app/policies`, `app/http/routes`, `app/jobs`, `app/listeners`, `app/commands`, `web/pages`). It parses files with `oxc-parser` and **never executes them**, then writes `.strutvane/registry.gen.ts`, refusing to write through a link ([ADR-0010](../../adr/0010-registry-static-analysis-oxc.md)).
- `console/project/`: `contributions.ts` resolves `strutvane.commands|installer|templates` paths (must be relative, inside the package, `compat` satisfied); `package-migrations.ts` also requires a value import in `strutvane.config.ts`; `semver.ts`, `channel.ts`, `env-check.ts`, `env-file.ts`, `absorbed.ts`.

### 3.6 `runtime`: processes

| File | Key symbols | Role |
|---|---|---|
| `serve.ts` | `serve`, `FetchHandler`, `ServeBindings` | Node `http` to web `Request`/`Response`; streams bodies; `waitUntil` tracks deferred work; fallback to Vite on a marker header; `drain()` on close; `port_in_use` errors |
| `server-limits.ts` | `ServerLimits`, `DEFAULT_SERVER_LIMITS` | headers 15 s, request 130 s, 100 headers, 1,024 connections; 0 turns one off |
| `server.ts` | `startProject`, `startServer`, `startApplication`, `stopOnSignals`, `checkedServerLimits`, `configuredHost` | Start, stop, signals, `APP_HOST` validation |
| `project.ts` | `loadProject` | Project mode: `strutvane.config.ts`, `config/`, models, resources, routes |
| `boot.ts` | `bootProject`, `apiBasePath`, `mergeResources` | Project mode boot with a 30 s deadline, then `createHttpApp` |
| `default-provider.ts`, `database-config.ts`, `storage-config.ts`, `boot-validation.ts`, `app-env.ts` | | Config mapping and validation |
| `dev-ui.ts`, `poll-watch.ts` | | Vite middleware mode; polling restart where `--watch-path` does not work |
| `migrations.ts`, `schema-commands.ts`, `seeders.ts` | `migrateProject`, `migrateV2`, `defineMigration`, `defineSeeder` | Database commands (detail in [LLD-data](LLD-data.md)) |
| `model-generation.ts`, `inverse-relations.ts`, `resource-generation.ts`, `factory-generation.ts`, `tenancy-check.ts` | | What `migrate`/`sync` write for a new table: model fields and relations, the CRUD registration, factory |

### 3.7 `http`: kernel, context, middleware, resources

#### Global stages (`http/app/kernel.ts`)

`runStages(stages, ctx, final)` is a simple chain. The application builds: `trustedHostStage` → public files (if any) → `maintenanceStage` → `corsPreflightStage` → `timeoutStage`. `decorateResponse()` runs on **every** response: hook headers, CORS headers, security headers with the request nonce, `X-Request-Id`, and the `XSRF-TOKEN` cookie. A response a shared cache may keep never gets the XSRF cookie.

#### `HttpContext` (`http/app/context.ts`)

```mermaid
classDiagram
  %% The object a controller, middleware or policy check receives.
  class HttpContext {
    +request Request
    +url URL
    +method string
    +ip string
    +nonce string
    +user AuthUser
    +tenant TenantContext
    +query URLSearchParams
    +param(name) string
    +model(type) object
    +body() Promise~unknown~
    +cookie(name) string
    +sessionId() string
    +requireUser() AuthUser
    +wantsJson() boolean
    +defer(task) void
    +json(data, status, headers) Response
    +html(markup, status, headers) Response
    +noContent() Response
  }
  class RequestState {
    +requestId string
    +ip string
    +secure boolean
    +host string
    +nonce string
    +locale string
    +method string
    +apiPrefix string
    +skipCsrf boolean
  }
  HttpContext *-- RequestState
```

1. A new context is made per request; `forRoute()` returns a copy with the matched route and parameters.
2. `body()` reads JSON with the body limits (size, depth, keys) and refuses prototype keys.
3. `defer()` runs work after the response.

#### Middleware and protections

A middleware is a class with `handle(ctx, next, ...params)` and optional `terminate(ctx, response)`. It is referenced by alias strings such as `throttle:60,1`.

| Alias | Class | Behaviour |
|---|---|---|
| `csrf` | `VerifyCsrfToken` | 419 unless `checkCsrf` passes |
| `auth` | `Authenticate` | 401 unless `ctx.user`; `auth:optional` passes |
| `can:<ability>` | `Authorize` | 403 unless the ability returns `true` |
| `signed` | `ValidateSignature` | Verifies the signature bound to the route name |
| `throttle` | `ThrottleRequests` | `throttle:api` or `throttle:60,1`; `X-RateLimit-*` headers; 429 with `Retry-After`. IPv6 is bucketed by /64 |
| `idempotent` | `EnsureIdempotency` | Replays the first response for the same `Idempotency-Key` |

`defineProtection(alias, class)` gives each one several styles: route `.middleware()`, group, `static readonly middleware` on a controller (with `only`/`except`), handler wrapper (`withAuth`, `withCsrf`, …) and imperative `verify(ctx)`. `resolveRouteMiddleware()` merges all of them and records opt-outs; `securityProfile()` turns that into the `route:list --security` report. `MIDDLEWARE_PRIORITY` = `csrf, signed, auth, can, throttle, idempotent`. An app cannot replace a core alias (`reserved_middleware_alias`). Group `web` gets `csrf`; group `api` gets `csrf` and `throttle:api`. Package routes in no group still get `csrf`.

#### CSRF (`http/csrf.ts`)

`verifyCsrf(request, settings, info)`:

1. Safe methods pass.
2. No session cookie: passes (there is nothing to forge).
3. A path in `except`: passes.
4. An `Origin` that is not the app's own or a configured one, or `Sec-Fetch-Site` `cross-site`/`same-site` without `Origin`: fails.
5. Otherwise the token in `X-XSRF-TOKEN`, `X-CSRF-TOKEN` or the form field `_token` must match an HMAC of the session cookie value for any current or previous key (constant-time).

The token is delivered in the readable `XSRF-TOKEN` cookie. `csrf_field()` and `csrf_meta()` print it in HTML.

#### Controllers and resources (`http/app/`)

```mermaid
classDiagram
  %% The CRUD controller stack in application mode.
  class Controller
  class ResourceController {
    <<abstract>>
    +index(ctx) Promise~Response~
    +show(ctx) Promise~Response~
    +store(ctx) Promise~Response~
    +update(ctx) Promise~Response~
    +destroy(ctx) Promise~Response~
    +restore(ctx) Promise~Response~
    +resourceMetadata() ResourceMetadata
    +resourceModel() ResourceModel
    +fallbackPolicy() Policy
  }
  class ResourceModel {
    <<interface>>
    +metadata() ResourceMetadata
    +paginate(query, constraints, access) ResourcePage
    +createFromValidated(values) Promise~ResourceRecord~
    +resolveRouteBinding(value, field, options) Promise~object~
    +isTaken(column, value, exceptKey) Promise~boolean~
    +transaction(work) Promise~unknown~
  }
  class Policy {
    <<interface>>
    +before(user, ability) boolean
    +viewAny(user) boolean
    +view(user, model) boolean
    +viewScope(user) ViewScope
    +readableFields(user) List~string~
  }
  Controller <|-- ResourceController
  ResourceController --> ResourceModel : serves
  ResourceController --> Policy : authorizes with
```

1. `ResourceModel` is the small contract the ORM implements (`database/orm/resource.ts`). `ResourceController` never touches SQL.
2. `resourceController(Post)` builds (and reuses) a generated controller class; its `fallbackPolicy()` returns `generatedPolicy()`.
3. Hooks for customisation: `indexConstraints()`, `prepareForStore()`, `prepareForUpdate()`, `storeRequest`, `updateRequest`.

Supporting files:

| File | Role |
|---|---|
| `resource-model.ts` | `ResourceMetadata`, `Constraint`, `ResourceReadAccess`, `isInternalResource` |
| `generated-resources.ts` | `GeneratedResourcesAccess`: `admin-only` (default) or `role-map` |
| `role-map-policy.ts` | Turns a `PermissionProvider` answer into a `viewScope`; fails closed when a filter cannot be expressed |
| `served-policies.ts` | The policy a model is served under, for includes, foreign keys and pivot parents; a route gate (`can:…`) means admins only there |
| `actor-owner.ts` | Sets `user_id` / `owner_id` from the signed-in user for tables that require an owner |
| `resource-catalog.ts` | Describes tables (tenant and owner columns) to a provider |
| `manifest.ts`, `manifest-relations.ts`, `manifest-screens.ts` | The application manifest: resources, many-to-many, screens and navigation (RFC-0016, 250 ms budget per screen check) |
| `csp-report.ts` | `POST /_strutvane/csp-report`, sanitised logging of browser violations |
| `memory-cache.ts`, `request-state.ts`, `errors.ts`, `web-ui.ts`, `catalog.ts` | Memory cache store, per-request state, `ResponseError`, UI fall-through, codes `idempotency_key_required`, `invalid_method_override` |

#### The older engine (`http/create-http-app.ts`, project mode)

`createHttpApp(app, options)` returns a Hono app. Middleware order: security headers, trusted hosts, request timeout (per-route overrides), CSRF, request context and `http.onRequest`/`onResponse`, body limit (1 MiB default), idempotency. Then signed files, custom routes, resource routes, `/openapi.json` and `/docs` (public only in `local`, otherwise need an actor), the manifest, `/health`, `/ready` (runs checks with a 5 s timeout), static UI and error handlers.

Resource routes (`http/resource-routes.ts` → `registerResourceRoutes`):

| Method and path | Permission checked | Notes |
|---|---|---|
| `GET /<base>` | list | Cursor or offset paging; `page.total` needs `allowTotal`; offset depth max 10,000 |
| `POST /<base>/query` | list | Same as list with a JSON body |
| `GET /<base>/:id` | show | |
| `POST /<base>` | create | `resource.beforeWrite` hook; policy filter also checks the new row |
| `PATCH /<base>/:id` | update | |
| `DELETE /<base>/:id` | delete | Soft delete when configured |
| `POST /<base>/:id/restore` | restore | |

The PermissionProvider is resolved by `resolvePermissionProvider()`: the bound one, or allow-all **only** in `local` or with `publicApi: true` (with a warning), otherwise boot fails with `MissingPermissionProviderError`. Supporting files: `resource.ts` (`defineResource`), `route.ts` (custom routes), `list-query.ts`, `policy-filter.ts`, `permissions.ts`, `errors.ts` (`normalizeError`), `security.ts`, `proxy.ts`, `trusted-hosts.ts`, `request-timeout.ts`, `idempotency.ts`, `session-cookie.ts`, `static-files.ts`, `ui-paths.ts`, `docs-page.ts`, `router-path.ts`.

### 3.8 `routing`

`Route` (`routing/route.ts`) builds route entries in two styles: a list from `defineRoutes([...])` or a callback `(router) => { … }`.

| Resource action | Methods | Path |
|---|---|---|
| `index` | GET | `/posts` |
| `create` (web) | GET | `/posts/create` |
| `store` | POST | `/posts` |
| `show` | GET | `/posts/{post}` |
| `edit` (web) | GET | `/posts/{post}/edit` |
| `update` | PUT, PATCH | `/posts/{post}` |
| `destroy` | DELETE | `/posts/{post}` |

`apiResource` keeps `index, store, show, update, destroy`. Options: `only`, `except`, `parameter`, `bindBy`, `shallow`, nested `'posts.comments'`. `singleton` has `show, edit, update` (`apiSingleton`: `show, update`).

`routing/router.ts` → `compileRoutes()` flattens groups, joins prefixes and names, applies group middleware, parses `{param}`, `{param:field}`, and rejects duplicate routes, names and more than one `fallback` per file. `matchRoute`, `allowedMethods` and `fallbackFor` drive the kernel. `routing/url.ts` → `UrlGenerator` offers `route()`, `signedRoute()`, `temporarySignedRoute()`. `types.ts` turns path strings into parameter types, so `route('posts.show', …)` is type-checked.

### 3.9 `security`

| File | Key symbols | Role |
|---|---|---|
| `keyring.ts` | `Keyring.from(appKey, previous)`, `derive(purpose)` | Keys at least 32 bytes; HKDF-SHA256, salt `strutvane`, info `strutvane:<purpose>:v1` |
| `aead.ts`, `encrypter.ts` | `seal`, `openSealed`, `Encrypter`, `encrypt()` | AES-256-GCM; decrypt tries current then previous keys |
| `signer.ts` | `UrlSigner`, `UsedSignatureStore` | HMAC links with `signature`, `expires`, `once`; one-time links need a store and an expiry |
| `settings.ts` | `SecuritySettings.resolve` | Collects all settings and reports every problem together; apps can only adjust, not weaken |
| `boot-guards.ts` | `checkBootGuards`, `checkServeGuards` | Debug in production, https `APP_URL` |
| `secure-headers.ts` | `resolveHeaders`, `applySecurityHeaders`, `createCspNonce` | Presets `page` and `api` |
| `cors.ts` | `resolveCors` | Off by default; exact origin allowlist |
| `csrf-config.ts`, `app-url.ts`, `control-characters.ts`, `setting-error.ts`, `catalog.ts` | | CSRF config, https rule, checks, error codes |
| `ip.ts` | `parseIp`, `inCidr` | Special-use ranges |
| `http-client.ts`, `http.ts` | `safeFetch`, `HttpClient`, `Http` facade | Resolve once, check every address, connect to that address, no connection reuse, follow redirects by hand and drop credentials across origins, size cap and deadline; fakes for tests |
| `redirect.ts` | `Redirector`, `safeRedirectTarget` | Open-redirect guard |
| `safe-json.ts` | `parseJsonSafely`, `DEFAULT_BODY_LIMITS` | 1 MiB, depth 32, 1,000 keys; ceilings 100 MiB, 512, 1,000,000 |

### 3.10 `auth`, `validation`, `session`

- `auth/gate.ts`: `allows(policy, ability, user, model)` returns `true` only when `before()` says so, or the method exists and returns exactly `true`. A record ability without a record is denied. `authorize()` throws 403 with a `PolicyDenial` cause (logged, never sent). `listScope()` turns `viewScope` into `all`, `none` or constraints, using a probe record to catch a `view` that reads the row without one. `readableFieldsFor()` applies field read rules.
- `auth/policies.ts`: `PolicyRegistry` finds `app/policies/<kebab-model>.policy.ts` (realpath must stay inside the folder), caches it, and allows explicit `register()`.
- `validation/form-request.ts`: `FormRequest` has `authorize()`, `prepareForValidation()`, `rules()` (any Standard Schema). `validate()` = authorize, read body, prepare, validate → `ValidationError`.
- `validation/from-metadata.ts`: `MetadataRequest` derives rules from column metadata when no request class is given.
- `session/contract.ts`: `SessionStore.flush()` only. `file-store.ts` → `FileSessionStore` in `storage/framework/sessions`. Real sessions belong to `@strutvane/auth`.

### 3.11 `exceptions`

`ExceptionHandler.render(error, info)`:

1. `ResponseError` returns its own response.
2. `report()` (only status 500 and above, not `dontReport` types, not expected states, once per request, throttled with `ExceptionsConfig.throttle`).
3. Custom `render` callbacks in order; the first `Response` wins.
4. Default: `normalizeError` → `toProblemBody` → debug page (local/testing with debug, only for unknown errors), HTML 404 page, or problem JSON.

`error-report.ts` gathers data once and redacts once (max 20 frames, 3 code frames, message 4,000 chars). `debug-page.ts` renders HTML (strict CSP with nonce), a Markdown twin for AI tools, and a `debug` member for JSON. `code-frame.ts` reads source lines; `error-page.ts` is the plain 404. `report.ts` has the `report(error)` helper and `ExceptionHandlerToken`.

### 3.12 `logging`

```mermaid
classDiagram
  %% The log manager, its loggers and their sinks.
  class LogManager {
    <<interface>>
    +channel(name) StrutvaneLogger
    +stack(channels) StrutvaneLogger
    +build(config) StrutvaneLogger
    +withContext(values) LogManager
    +shareContext(values) LogManager
    +deprecation(msg, fields) void
    +report(error, fields) void
  }
  class StrutvaneLogger {
    <<interface>>
    +log(level, msg, fields) void
    +child(bindings) StrutvaneLogger
    +flush(timeoutMs) Promise~void~
    +close(timeoutMs) Promise~FlushResult~
  }
  class Sink {
    +push(line, priority, level, time) void
    +drain(timeoutMs) Promise~FlushResult~
  }
  class BoundedQueue {
    +push(item) PushResult
    +takeBatch(maxBytes) List~QueueItem~
  }
  class Transport {
    <<interface>>
    +write(batch) Promise~void~
    +close() Promise~void~
  }
  StrutvaneLogger <|-- LogManager
  LogManager o-- StrutvaneLogger : channels
  StrutvaneLogger --> Sink : writes to
  Sink *-- BoundedQueue
  Sink --> Transport
```

1. `createAppLogManager` resolves `config/logging.ts` with `.env` and fails boot with a clear error.
2. A record is built (`record.ts`), sanitised (`redact.ts`), serialised to one line (`serialize.ts`, max 32 KiB; `line` or `json` format), then queued per sink.
3. The queue is bounded and drops low-priority lines first. Errors and warnings are kept in preference.
4. Transports: `file.ts` (size cap 100 MiB by default, daily files, retention), `console.ts`, `slack.ts` (rate limited, through `net/webhook.ts`).
5. `context.ts` uses `AsyncLocalStorage`; a request gets `requestId`, `traceId`, then `actorId`, `tenantId`.
6. `levels.ts` has the eight RFC 5424 levels plus aliases `trace`, `warn`, `fatal`. `files.ts` parses and orders file names; `read.ts` reads backwards safely; `commands/` implement `log:tail/list/clear`; `shutdown.ts` flushes without blocking; `noop.ts`, `own.ts`, `token.ts` are small helpers.

Built-in channels: `stack`, `single`, `daily`, `slack`, `stderr`, `stdout`, `null`. Drivers also include `custom`.

### 3.13 `maintenance`

`node strut down` writes `storage/framework/down` atomically (`state.ts`); `up` removes it. `checkMaintenance()` runs on every request: health path passes; a secret URL sets a 12-hour signed bypass cookie (`strutvane_maintenance`); an optional redirect; `Retry-After` and `Refresh`; a pre-rendered HTML page (`page.ts`, from `resources/views`, max 256 KiB) for browsers; otherwise 503 `maintenance_mode`. The secret is stored only as an HMAC.

### 3.14 `facades`

A facade resolves a service from the **current application's** container on every call (`facade.ts` → `resolveFacade`). That keeps two apps in one process apart and lets tests rebind.

| Facade | Token behind it |
|---|---|
| `Cache` | `CacheToken` |
| `Crypt` | `EncrypterToken` |
| `DB` | the app's primary database connection |
| `Event` | `EventBusToken` |
| `Http` | `HttpClientToken` |
| `Log`, `logger()` | `LogManagerToken` |
| `Mail`, `Notification` | `MailManagerToken`, `NotificationManagerToken` |
| `Queue`, `Bus` | `QueueManagerToken` |
| `Route`, `Url` | compiled routes, `UrlGeneratorToken` |
| `Storage` | `StorageManagerToken` |
| `Hash` | placeholder that throws (`coming-soon.ts`) |

### 3.15 `testing`, `openapi`, `entries`, `support`, top level

- `testing/app-client.ts` → `testClient(app)`: `actingAs`, `withoutCsrf`, `fromIp`, `getJson`, `postJson`, … sent straight into `app.handle()`. These switches work only under `APP_ENV=testing` (`testing_only`).
- `testing/test-app.ts` → `createTestApp()`: project-mode app with a real migrated database (SQLite in memory by default, or PGlite), `refreshDatabase()`, `actingAs`, `factory`.
- `testing/define-factory.ts`, `factory.ts`: factories with deterministic values.
- `openapi/document.ts` → `buildOpenApiDocument()` (OpenAPI 3.1 with `x-strutvane-*` extensions); `openapi/manifest.ts` → `buildManifest()` for the older engine, running the `manifest.build` hook.
- `entries/*`: thin re-export files per subpath.
- `support/`: `atomic-write.ts`, `env-file.ts`, `lazy.ts`, `real-path.ts`, `source-text.ts`, `str.ts`.
- `provider.ts` → `frameworkProvider({ database, models, storage? })` binds `ModelRegistryToken`, `DatabaseToken`, `StorageManagerToken` and registers error codes.
- `tokens.ts`: `DatabaseToken`, `ModelRegistryToken`, `StorageManagerToken`, `ProjectModelsToken`, `ProjectSignedFilesToken`.
- `messages.ts`: framework and application error codes and English texts, `registerApplicationErrors`, `applicationMessages`.
- `commands.ts`, `serve-main.ts`: the CLI contribution and the `dev` process entry.

## 4. Flows in detail

### 4.1 Boot (Application mode)

```mermaid
sequenceDiagram
  %% foundation/application.ts: boot, bootKernel, bootChecks.
  autonumber
  participant Cl as Caller
  participant A as Application
  participant Core as core application
  participant K as bootKernel
  participant P as App providers
  participant Ch as bootChecks

  Cl->>A: boot()
  A->>A: loadEnvSource, loadConfigWithCache
  A->>A: checkBootGuards builds the Keyring
  A->>A: bind config, keyring, MiddlewareConfig
  A->>A: run withMiddleware and withExceptions
  A->>A: registerCoreMiddleware
  A->>Core: boot()
  Core->>A: kernel register binds ScreenRegistryToken
  Core->>P: register()
  Core->>K: boot
  K->>K: bindDefaults and bindStorage
  K->>K: schema snapshot, relations, configureTenancy
  K->>K: bindDatabase, bindDatabaseManager
  K->>K: bindQueue, bindMail, bindNotifications
  K->>K: security.resolve and ExceptionHandler
  K->>K: compileRoutes and resolveRouteMiddleware
  K->>K: UrlGenerator, stages, caches, listeners
  Core->>P: boot()
  Core->>Ch: boot
  Ch->>Ch: freeze and check screens
  Ch->>Ch: checkRoutes unless a route cache matches
```

1. `boot()` stores one promise, so parallel callers share it.
2. A valid config cache is used instead of the files when it matches the code and key.
3. A dangerous setting stops here. A `debug` flag outside local or testing only warns.
4. to 6. Core aliases are added after the app's own configuration and cannot be overridden.
7. to 9. The kernel provider registers first, then app providers.
10. to 17. The kernel is built. Warnings collected earlier are logged now, because the logger was not yet fixed.
18. App providers boot with everything available.
19. to 21. A mistake in routes (unknown alias or ability, missing binding, missing policy, internal table) fails at start-up with a hint.

`ProviderError` is unwrapped, so a `BootError` from a provider is shown as itself.

### 4.2 `Application.handle()` step by step

```mermaid
sequenceDiagram
  %% The functions a request passes, with file names in the notes.
  autonumber
  participant N as serve
  participant H as handle
  participant S as runStages
  participant R as route method
  participant D as dispatch
  participant I as invoke
  participant X as ExceptionHandler

  N->>H: handle(request, ip, waitUntil)
  H->>H: boot, requestState, new HttpContext
  H->>H: leaveTenantFreeScope, log and request context, app scope
  H->>S: runStages
  S->>R: final
  R->>R: spoofedMethod, routerPath, matchRoute
  R->>R: checkCsrf when csrf applies
  R->>R: hooks.run http.onRequest
  alt hook returned a response
    R-->>S: hook response
  else no route
    R->>R: 204 OPTIONS, 405, UI or 404
  else route found
    R->>D: dispatch
    D->>D: build middleware, handle, record terminate
    D->>D: bindModels
    D->>I: invoke
    I-->>D: Response
  end
  opt anything threw
    H->>X: render
  end
  H->>H: decorateResponse, strip body for HEAD
  H->>H: hooks.run http.onResponse
  H->>N: Response, then afterResponse via waitUntil
```

1. `serve()` calls `app.handle(request, { ip, waitUntil })`.
2. `boot()` is awaited, then `#requestState` computes client IP, scheme and host through trusted proxies, the nonce, request id and locale. `skipCsrf` is refused unless `APP_ENV=testing`.
3. Console tenant-free scopes are left, so a request never inherits one.
4. and 5. Global stages, then `#route`.
6. Matching uses the same decoded path as Hono's router.
7. CSRF runs before the hooks.
8. and 9. The hook sets `actor`, `tenant`, extra headers or a whole response.
10. A path with other methods answers 405 with `Allow`; `OPTIONS` answers 204; `GET`/`HEAD` with no route may go to the UI.
11. to 15. Each alias builds a fresh middleware from the container. A new controller is created per request, so no state leaks. An action that does not return a `Response` is `not_a_response`.
16. Errors become problem responses.
17. Headers are added even to errors.
18. and 19. Response hook (errors logged only), then terminable middleware and `ctx.defer()` tasks.

### 4.3 `ResourceController.store` and `update`

```mermaid
sequenceDiagram
  %% http/app/resource-controller.ts store().
  autonumber
  participant C as Controller
  participant P as Policy
  participant F as FormRequest
  participant M as Model
  participant DB as Database

  C->>P: authorize create
  C->>F: validate body
  C->>C: massAssignable
  C->>M: assertReferencesVisible
  C->>C: prepareForStore
  C->>M: assertPivotParentsUpdatable and assertLinkIsNew
  C->>M: assertUnique
  M->>DB: transaction begin
  C->>M: createFromValidated
  M->>DB: INSERT
  C->>P: view on the new row
  M->>DB: commit
  C->>C: present and Location header
```

1. Creation is authorized before the body is read.
2. Validation uses `storeRequest` or `MetadataRequest`.
3. A key outside `fillable` is 422 `unknown_field`.
4. Every written foreign key must point to a row the user may `view`.
5. The app may add owner values.
6. A pivot (link) row needs `update` on both parents, and must not exist already.
7. Duplicates are a 422 on the right field. A race is still caught and answered 409.
8. to 12. The row is created in a transaction. If the user could not `view` it, the insert is rolled back.
13. The answer is 201 with `{ data }` and, when named, `Location`.

`update` is the same with `update` authorization on the bound record, both old and new pivot parents, and `view` plus `update` reachability after the write. `show`, `destroy` and `restore` start with `visible()`: a record you may not see answers exactly like a missing one (404). `destroy` turns "still referenced" into 409 `record_in_use`.

### 4.4 `index`, includes and the policy filter

```mermaid
sequenceDiagram
  %% readAccess and scopeConstraints.
  autonumber
  participant C as Controller
  participant Reg as PolicyRegistry
  participant Sv as ServedPolicies
  participant M as Model

  C->>Reg: discover policy of this model
  C->>C: authorize viewAny
  loop each include name
    C->>Sv: policy of the related model
    Sv-->>C: policy or admins only
    C->>C: authorize viewAny, build constraints and fields
  end
  C->>C: listScope and indexConstraints
  C->>M: paginate with constraints and access
  M-->>C: page
  C->>C: view check per row
```

1. Order of policies: the controller's own, discovered, fallback, then deny all.
2. Listing needs `viewAny` first.
3. to 5. For each include, the related model's served policy is resolved the way boot resolved it, so an include can never show more than that model's own API.
6. to 9. SQL does the filtering; `view` confirms each row.

### 4.5 Project mode: permission filter to SQL

```mermaid
sequenceDiagram
  %% http/policy-filter.ts and the v1 engine.
  autonumber
  participant Rt as resource route
  participant PP as PermissionProvider
  participant Hk as resource.beforeQuery
  participant Q as query bind and compile
  participant DB as Database

  Rt->>PP: can actor, permission
  Rt->>PP: filterFor actor, action
  PP-->>Rt: QueryFilter
  Rt->>Hk: run with filter
  Hk-->>Rt: optional narrower filter
  Rt->>Q: bind fields and actor values, AND both
  Q->>DB: parameterised SQL
```

1. and 2. An action may be allowed outright, or only for some rows.
3. to 5. A hook can only narrow: its filter is ANDed.
6. Binding validates fields; an invalid filter is an error, never "all rows".
7. Then SQL, two-valued and NULL-safe. See [LLD-data](LLD-data.md).

### 4.6 CLI run and installer

```mermaid
sequenceDiagram
  %% node strut add package.
  autonumber
  participant U as Developer
  participant C as add command
  participant PM as package manager
  participant L as loadInstaller
  participant R as runInstaller
  participant FS as StagedFs

  U->>C: node strut add auth
  C->>PM: npm add the package on the CLI channel
  C->>L: check compat, resolve strutvane.installer
  L-->>C: installer object
  C->>R: run with answers and dryRun
  R->>FS: env, deps, providers, files staged
  alt installer threw
    R->>FS: discard
    R-->>U: installer_failed, nothing changed
  else
    R->>FS: commit through the transaction
    R-->>U: list of changed files
  end
```

1. Unknown flags become installer answers.
2. The package is installed first (skipped if present). Strutvane packages use the CLI's release channel.
3. and 4. A module path must resolve inside that package's folder.
5. and 6. Edits are staged.
7. to 10. All or nothing. The registry is refreshed after a commit.

`remove` runs `uninstall` (with `--keep-data`) and then removes the dependency.

### 4.7 Upgrade of owned files

```mermaid
flowchart LR
  %% devkit/merge: how node strut upgrade merges template changes into your files.
  lock["lock.json and base copies"]:::app
  plan["planUpgrade"]:::pkg
  merge["three-way merge: base, yours, new template"]:::pkg
  preview["preview and typecheck"]:::pkg
  apply["apply as one transaction"]:::pkg
  conflict["conflict markers for you to fix"]:::app
  lock --> plan --> merge
  merge --> preview --> apply
  merge -- "overlapping edits" --> conflict
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Each ejected file records its template and base.
2. Unchanged lines take the new template; your edits are kept ([ADR-0012](../../adr/0012-normalising-three-way-merge.md)).
3. Conflicts are marked, never silently resolved.

### 4.8 Signed links and maintenance bypass

1. `signedRoute()` or `temporarySignedRoute()` builds the path, adds `expires` and `once` if asked, and signs with the key for purpose "signed URL" bound to the route name.
2. The `signed` middleware verifies the same purpose. One-time links are claimed in the `UsedSignatureStore`.
3. A wrong signature is `invalid_signature` (403), an expired or used one `signature_expired` (403).

## 5. Types and schemas

### 5.1 Framework-owned tables

The queue, cache, notification and schedule tables are in [LLD-background](LLD-background.md); migration history and RLS are in [LLD-data](LLD-data.md). The core part owns no database table.

### 5.2 Files the core part writes

| Path | Writer | Content |
|---|---|---|
| `bootstrap/cache/config.json`, `routes.json`, `events.json` | `writeCache` | Sealed JSON, mode `0600` |
| `storage/framework/down` | `writeMaintenance` | JSON: secret hash, retry, refresh, redirect, html |
| `storage/framework/sessions/` | default session store | Flushed by `session:flush` |
| `storage/logs/` | log transports | `strutvane.log` or `strutvane-YYYY-MM-DD.log` |
| `.strutvane/registry.gen.ts`, `lock.json`, `staging/` | registry, devkit | Generated code, upgrade state, transaction journals |
| `.strutvane/resources.json`, `schema.json`, types, SQL | `sync` / `migrate` | Read by the manifest and ORM |

### 5.3 Bootstrap cache file format

```text
{
  "format": 1,                 # file format version
  "kind": "config",            # config, routes or events
  "framework": "0.5.8",        # must equal the running version
  "keyId": "...",              # which APP_KEY sealed it
  "code": "...",               # fingerprint of the app's code
  "createdAt": "...",          # time written
  "payload": "base64..."       # AES-256-GCM, header is authenticated data
}
```

Any mismatch or tampering makes boot ignore it with a warning.

### 5.4 Important types

| Type | Where | Fields |
|---|---|---|
| `RequestInfo` | `foundation/application.ts` | `ip`, `waitUntil`, `testing` |
| `RoutingOptions` | same | `web`, `api`, `apiPrefix`, `health`, `bindings` |
| `CompiledRoute` | `routing/router.ts` | methods, uri, name, action, parameters, middleware, exclusions, fallback |
| `ResourceMetadata` | `http/app/resource-model.ts` | model, table, primary key, fields, soft deletes |
| `Problem` | `contracts/problem.ts` | `type`, `title`, `status`, `code`, `detail`, `instance`, `traceId`, `issues`, `fieldErrors` |
| `MaintenanceState` | `maintenance/state.ts` | secret hash, retry, refresh, redirect, html |
| `CliFailure`, `JsonEnvelope` | `console/framework` | CLI errors and output |

## 6. State machines

### 6.1 Application

```mermaid
stateDiagram-v2
  %% core/application.ts AppState.
  state "shutting-down" as SD
  [*] --> created
  created --> booting : boot
  booting --> booted : ok
  booting --> failed : provider error
  booted --> SD : shutdown
  failed --> SD : shutdown
  SD --> stopped
  stopped --> [*]
```

1. `boot()` from any state but `created` throws.

### 6.2 Idempotency key

```mermaid
stateDiagram-v2
  %% http/idempotency.ts.
  [*] --> Unknown
  Unknown --> InProgress : first request
  InProgress --> Stored : response saved
  InProgress --> Unknown : error, key released
  Stored --> Stored : same request replays
  Stored --> Unknown : 24 hours pass
  state "In progress" as InProgress
```

1. A second request while the first runs gets 409 `idempotency_in_progress`.
2. The same key with a different method, path, query or body is 422 `idempotency_key_reused`.
3. Responses above 1 MiB are not stored. The key scope is actor, tenant and address. The default store is in memory, 10,000 entries.

### 6.3 Devkit transaction

```mermaid
stateDiagram-v2
  %% devkit/transaction.ts.
  [*] --> Staging
  Staging --> Committing : journal written
  Committing --> Done : all renamed
  Committing --> RolledBack : a rename failed
  Committing --> Interrupted : process died
  Interrupted --> RolledBack : recover on next run
  Done --> [*]
  RolledBack --> [*]
```

1. A new transaction refuses to start while an interrupted one exists (`interrupted_transaction`).

### 6.4 Maintenance

```mermaid
stateDiagram-v2
  %% maintenance/.
  [*] --> Up
  Up --> Down : node strut down
  Down --> Up : node strut up
```

1. While down, requests get 503 except the health route and bypass holders.

## 7. Errors

### 7.1 Client-facing problem codes (HTTP)

| Code | Status | Meaning |
|---|---|---|
| `validation_failed` | 422 | Field issues in `issues` |
| `unauthenticated` | 401 | Sign-in required |
| `forbidden` | 403 | Policy or ability denied |
| `not_found` | 404 | Missing or not visible |
| `conflict`, `stale_record` | 409 | Conflict; changed by someone else |
| `rate_limited` | 429 | Too many requests |
| `payload_too_large` | 413 | Body too large |
| `service_unavailable` | 503 | Temporary, with `Retry-After` |
| `internal_error` | 500 | Unexpected |
| `file_too_large`, `too_many_files` | 413 | Upload limits |
| `file_empty`, `file_type_not_allowed`, `file_corrupt`, `image_dimensions_invalid`, `quota_exceeded`, `file_infected` | 422 | Upload checks |
| `upload_incomplete` | 400 | Truncated upload |
| `storage_unavailable`, `scan_unavailable` | 503 | Storage or scanner down |
| `tenant_required` | 403 | No workspace |
| `record_in_use` | 409 | Still referenced |
| `bad_request`, `invalid_tenant_id`, `malformed_request`, `untrusted_host`, `idempotency_key_invalid`, `invalid_method_override`, `idempotency_key_required` | 400 | Bad input or header |
| `unsupported_media_type` | 415 | Wrong content type |
| `method_not_allowed` | 405 | With `Allow` |
| `csrf_token_mismatch` | 419 | Page expired |
| `idempotency_in_progress` | 409 | Retry shortly |
| `idempotency_key_reused` | 422 | Same key, different request |
| `invalid_signature`, `signature_expired` | 403 | Bad or old link |
| `invalid_json`, `forbidden_json_key` | 400 | Body parse |
| `json_too_deep`, `json_too_many_keys` | 413 | Body limits |
| `maintenance_mode` | 503 | App is down |
| `cache_unavailable` | 503 | Cache store down |
| `mail_invalid_message`, `notification_invalid` | 500 | Server-side message errors |
| `mail_transport_failed`, `notification_delivery_failed` | 503 | Delivery failed |
| `aggregate_too_many_groups` | 422 | Narrow the aggregate |
| `aggregate_out_of_range` | 500 | Result cannot be represented |
| `query_aborted`, `query_timed_out` | 503 | Query cancelled |

Sources: `core/errors/registry.ts`, `messages.ts`, `security/catalog.ts`, `http/app/catalog.ts`, `maintenance/catalog.ts`, and the cache, mail and notification catalogs. Validation issue codes (for example `required`, `unknown_field`, `filter_not_allowed`, `sort_not_allowed`, `include_not_allowed`, `invalid_page_size`, `page_too_deep`) render from `validation.<code>` messages.

`normalizeError()` (`http/errors.ts`) maps ORM and database errors to these: unique violations to a 422 on the field, "in use" to `record_in_use`, unknown column to `unknown_field`, missing tenant to `tenant_required`, transient database errors to 503.

### 7.2 Developer errors (`BootError`)

A `BootError` has a `code`, a message and a hint, and is never shown to clients as such. Groups:

| Area | Codes |
|---|---|
| Boot and config | `not_booted`, `missing_bootstrap`, `invalid_bootstrap`, `invalid_provider`, `async_register`, `unknown_config_key`, `config_not_cacheable`, `config_file_unreadable`, `unsafe_env_key`, `unsafe_env_value`, `secret_in_config`, `force_debug_after_boot`, `debug_in_production`, `insecure_configuration`, `invalid_app_key`, `invalid_app_url`, `invalid_app_host`, `invalid_server_limit` |
| Routes and middleware | `invalid_routes`, `invalid_route_path`, `invalid_route_method`, `invalid_route_parameter`, `invalid_route_action`, `duplicate_route`, `duplicate_route_name`, `duplicate_route_parameter`, `duplicate_fallback`, `routes_after_boot`, `async_routes`, `invalid_resource_name`, `missing_route_parameter`, `unknown_route`, `unknown_route_name`, `unknown_route_parameter`, `unknown_middleware`, `reserved_middleware_alias`, `invalid_middleware_alias`, `middleware_conflict`, `middleware_group_cycle`, `not_middleware`, `invalid_controller_middleware`, `unknown_ability`, `invalid_ability`, `invalid_rate_limiter`, `unknown_rate_limiter`, `invalid_throttle`, `signed_route_without_name` |
| Controllers and policies | `missing_action`, `unknown_controller_action`, `resource_without_policy`, `missing_policy`, `invalid_policy_file`, `view_scope_missing`, `internal_table_exposed`, `missing_binding`, `model_not_bound`, `unresolved_reference`, `not_a_response`, `invalid_generated_resources` |
| Data and drivers | `database_not_configured`, `unknown_connection`, `invalid_connection_name`, `invalid_database_config`, `privileged_database_role`, `test_database_required`, `invalid_schema_snapshot`, `connection_closed`, `invalid_filesystems_config`, `invalid_disk_url`, `public_disk_path_clash` |
| Cache, mail, notifications, queue, schedule | `cache_database_unavailable`, `unknown_cache_store`, `unknown_cache_driver`, `duplicate_cache_driver`, `invalid_cache_config`, `invalid_cache_driver`, `invalid_cache_driver_name`, `cache_driver_after_boot`, `invalid_store_size`, `invalid_mail_config`, `mail_tls_required`, `unknown_mailer`, `unknown_mail_transport`, `duplicate_mail_driver`, `invalid_mail_driver`, `invalid_mail_driver_name`, `mail_driver_after_boot`, `mail_queue_not_configured`, `invalid_notifications_config`, `unknown_notification_channel`, `duplicate_notification_channel`, `duplicate_notification_type`, `invalid_notification_channel`, `invalid_notification_channel_name`, `notification_channel_after_boot`, `notification_queue_not_configured`, `notification_broadcaster_not_configured`, `invalid_schedule` |
| Screens, navigation, UI | `invalid_screen`, `invalid_screen_package`, `duplicate_screen`, `duplicate_screen_path`, `screen_path_conflict`, `screen_prefix_taken`, `screen_id_not_owned`, `screen_without_access_rule`, `screen_registry_frozen`, `screen_registry_rebound`, `unknown_screen_message`, `invalid_navigation_item`, `duplicate_navigation_item`, `navigation_frozen`, `ui_after_boot` |
| Misc | `no_current_application`, `facade_not_bound`, `facade_not_available`, `defer_outside_request`, `invalid_deferred_task`, `testing_only`, `no_session_for_csrf`, `dependency_cycle`, `invalid_inject_list`, `not_injectable`, `already_signed`, `invalid_signing_target`, `invalid_signing_purpose`, `invalid_key_purpose`, `invalid_link_expiry`, `one_time_link_needs_expiry`, `one_time_link_needs_store`, `unsafe_redirect`, `invalid_http_option`, `invalid_http_allow`, `invalid_render`, `invalid_logging_config` |

### 7.3 Other error families

| Class | Where | Codes |
|---|---|---|
| `ContainerError` | `core/container.ts` | `unknown_token`, `circular_dependency`, `scope_required`, `already_resolved`, `disposed` |
| `DevkitError` | `devkit/errors.ts` | `path_outside_project`, `invalid_path`, `file_exists`, `file_not_found`, `invalid_env_key`, `invalid_env_value`, `invalid_package_json`, `local_dependency_spec`, `config_not_found`, `config_shape_unrecognised`, `invalid_installer`, `installer_failed`, `uninstall_not_supported`, `invalid_generator`, `generator_input_invalid`, `transaction_aborted`, `interrupted_transaction` |
| `CliError` | `console/framework/errors.ts`, `messages.ts` | `unknown_command`, `ambiguous_command`, `unknown_flag`, `invalid_argument`, `invalid_choice`, `invalid_flag_value`, `missing_argument`, `too_many_arguments`, `input_required`, `production_guard`, `project_not_found`, `project_invalid`, `framework_required`, `framework_command_missing`, `incompatible_package`, `missing_compat`, `unsafe_contribution`, `invalid_contribution`, `env_invalid`, `env_problems`, `doctor_failed`, `registry_errors`, `registry_stale`, `merge_conflicts`, `typecheck_failed`, `port_in_use`, `database_unreachable`, `database_login_failed`, `boot_failed`, `boot_timeout`, `interrupted`, `internal_error` and more in the message catalog |

### 7.4 CLI exit codes (`console/framework/exit-codes.ts`)

| Code | Name | Meaning |
|---|---|---|
| 0 | OK | Success |
| 1 | FAILURE | General failure, including a failed migration or seeder |
| 2 | USAGE | Wrong arguments |
| 3 | VALIDATION | Invalid input or usage of the ORM |
| 4 | CONFLICT | Something already exists or conflicts |
| 5 | DATABASE | Database refused or not reached |
| 6 | PENDING | Pending work |
| 7 | INCOMPATIBLE | Package version not supported |
| 130 | INTERRUPTED | Ctrl+C |

## 8. Configuration resolution

```mermaid
flowchart TB
  %% How one setting goes from .env to the running app.
  envfile[".env file"]:::app
  proc["process environment (wins)"]:::ext
  over["env option of configure (tests)"]:::app
  src["loadEnvSource"]:::pkg
  files["config/*.ts built with Env"]:::app
  cache["sealed config cache, if valid"]:::pkg
  repo["ConfigRepository"]:::pkg
  checks["boot guards and settings resolvers"]:::pkg
  envfile --> src
  proc --> src
  over --> src
  src --> files --> repo
  cache --> repo
  repo --> checks
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `loadEnvSource` merges `.env` with the process environment (or the `env` option, which replaces the process environment).
2. Each config function reads through `Env`, which records every missing or malformed key and reports them all at once (`ConfigError`).
3. A config cache is used only when it matches version, code and key.
4. Settings are validated by the owner module and stop boot when wrong. `secret` values can stay out of the config tree (`app.env()`).

| Setting | Default | Read by |
|---|---|---|
| `APP_ENV` | `production` | everywhere |
| `APP_DEBUG` | `false`; details only in `local`/`testing` | boot |
| `APP_URL` | `http://localhost` | URLs, cookies, guards |
| `TRUST_PROXY` / `app.trustProxy` | none; a number of proxies (0 to 32) | client address, scheme |
| `app.port` / `--port` | 3000 | server |
| `APP_HOST` / `app.host` | the server default | server |
| `apiPrefix` | `/api` | routing |
| health route | `/up` | routing |
| request timeout | 30,000 ms (`requestTimeout`, 0 off) | timeout stage |
| body limits | 1 MiB, depth 32, 1,000 keys | `withMiddleware(m => m.limits(…))` |
| server limits | see 3.6 | `SERVER_*` or `config/app.ts server` |
| `session.cookie` | `strutvane_session` (`__Host-` prefix on https) | cookie name |
| `session.csrf` | `{ except, origins }` | CSRF |
| `LOG_LEVEL` | `debug` in local, else `info` | logging |
| `LOG_DAILY_DAYS` | 14 | daily retention |
| `auth.generatedResources` | `admin-only` | generated CRUD |

## 9. Extension points

| Point | How | Used by |
|---|---|---|
| Service provider | `ServiceProvider` or `{ name, register, boot }` | every add-on |
| Container tokens | `app.container.value(PermissionProviderToken, …)`, `SessionStoreToken`, `IdempotencyStoreToken`, `RateLimitStoreToken`, `UsedSignatureStoreToken`, `HttpClientToken`, `MaintenanceCheckToken`, `StorageManagerToken` | auth, redis, files |
| Driver registries | `CacheDriverRegistryToken`, `MailDriverRegistryToken`, `NotificationChannelRegistryToken`, `registerQueueDriver` | redis and others |
| Hooks | `http.onRequest`, `http.onResponse` (both modes); `resource.*` and `manifest.build` (project mode) | auth, logs |
| Routes, commands, schedules, messages | `app.addRoutes/addCommand/addSchedule/addMessages` | add-ons |
| Screens and navigation | `ScreenRegistryToken.for('<package>').add(…)`, `app.navigation` | inspector, dashboards |
| Error handling | `withExceptions` | apps |
| Middleware and abilities | `withMiddleware` | apps |
| CLI and installers | `strutvane` field in package.json | add-ons |
| Policies | `app/policies`, `PolicyRegistry.register` | apps |

## 10. Tests

Tests are in `test/`, one folder per source area: `app`, `cache`, `commands`, `console`, `contracts`, `core`, `data`, `database`, `devkit`, `exceptions`, `facades`, `foundation`, `helpers`, `http`, `logging`, `mail`, `migrations`, `model`, `notifications`, `query`, `queue`, `routing`, `runtime`, `schedule`, `schema`, `security`, `soak`, `storage`, `support`, `testing`, plus `readme.test.ts`.

- Runner: Vitest. `npm run ci` runs lint, type check, tests with coverage, build and a smoke test of the built package (`scripts/smoke-dist.mjs`).
- Data logic runs on real engines. A global setup starts database servers when Docker is available (`STRUTVANE_TEST_DOCKER=off` skips them).
- Extra configs: `test:perf`, `test:soak`, `test:tripwire`.
- Type-level tests (`*.test-d.ts`) prove that misuse does not compile.
- `queueDriverContract` is exported so other packages can prove a queue driver behaves like the built-in ones.

## 11. Limits and open items

- `Hash` facade is not built; it throws.
- `db:pull`, `db:wipe`, `db:shell`, `db:studio`, `db:backup`, `db:restore` and `migrate:squash` are placeholders.
- The default idempotency, rate-limit (unless a cache store is shared), used-signature and session stores work for one process. Bind shared stores (for example from [redis](../redis/HLD.md)) when running several servers.
- `resource.*` and `manifest.build` hooks run only in project mode.
- `docs/deferred.md` in the framework lists more deferred items (for example mail API drivers, `connectDatabase` for MySQL in project mode, passwordless cloud database login, which throws `NotImplementedError`).
- Some open hardening items are tracked privately.

**Where code and docs differ:** the integration map and specification `06-package-framework.md` use older names (`sv`, `@strutvane/core`); the framework `CLAUDE.md` status section is older than the code.

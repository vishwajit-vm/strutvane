# Agent tools: Low-Level Design

> **npm:** `@strutvane/agent-tools` · **Version read:** 0.0.0
> **Code read from:** the snapshot of branch `feat/agent-tools-0.1`
> **Laravel equivalent:** Laravel Boost · **Status:** not released
> **Other files:** [HLD](HLD.md) · [architecture index](../README.md)

## 1. Source layout

```text
src/
  index.ts            # public barrel
  commands.ts         # agents:sync and agents:mcp (default export: the commands)
  activation.ts       # where the MCP server may run
  installer.ts        # node strut add agent-tools and uninstall
  install/mcp-json.ts # add or remove the strutvane entry in .mcp.json
  agents-md/
    block.ts          # find, apply, remove the marked block
    generate.ts       # render the block from app facts
    plan.ts           # create, append, replace, keep, broken
  mcp/
    jsonrpc.ts        # line splitter, parser, response lines
    schema.ts         # one spec gives JSON Schema and checking
    server.ts         # McpServer: lifecycle, slots, timeout, cancel
    start.ts          # wire redactor, docs index, tools; serve
    tool.ts           # ToolDefinition, ToolError
  tools/
    index.ts          # createTools
    app.ts            # app_info
    routes.ts         # list_routes
    models.ts         # list_models, describe_model
    migrations.ts     # migration_status
    config.ts         # list_config
    logs.ts           # read_logs
    docs.ts           # search_docs, read_doc
    context.ts        # ToolsContext, strutData
  docs/index-docs.ts  # offline docs index over installed packages
  project/
    facts.ts          # name, packages, scripts, folders, driver
    env.ts            # env parsing, secret values, key facts
    resources.ts      # .strutvane/resources.json reader
    strut.ts          # run node strut in a child process
  paths.ts            # containment rules
  redact.ts           # redactor
  url-credentials.ts  # find passwords inside URLs
```

## 2. Public API

Entry points `.`, `./commands`, `./installer`.

| Group | Exports |
|---|---|
| Commands | `agentCommands`, `parseTimeout`, `decideServerActivation`, `LOCAL_ENVIRONMENTS` |
| AGENTS.md | `findBlock`, `applyBlock`, `removeBlock`, `START_MARKER`, `END_MARKER`, `readAgentsMdInput`, `renderBlock`, `safe`, `planAgentsMd`, `AGENTS_FILE`, `CLAUDE_FILE` |
| MCP | `McpServer`, `startAgentServer`, `parseMessage`, `LineSplitter`, `resultLine`, `errorLine`, `RPC_ERROR`, `checkArgs`, `toJsonSchema`, `ToolError`, `createTools` |
| `.mcp.json` | `addServer`, `removeServer`, `MCP_SERVER_ENTRY` |
| Safety | `createRedactor`, `hideUrlCredentials`, `urlPasswords`, `resolveInside`, `plainRelative`, `isSecretPath`, `knownSecrets`, `parseEnv` |
| Project readers | `readFacts`, `readResources`, `parseResources`, `runStrut`, `readEnvelope`, `buildDocsIndex`, `splitSections` |

**Framework subpaths:** `@strutvane/framework/console`, `/contracts`, `/core`, `/devkit`.

### 2.1 Main signatures

```ts
decideServerActivation(appEnv: string | undefined, allowNonLocal: boolean)
  // { run: true, warn } or { run: false, reason }
planAgentsMd(existing: string | undefined, body: string, mode: 'install' | 'sync')
applyBlock(text: string, body: string)   // appended, replaced, unchanged, or broken
removeBlock(text: string): string
startAgentServer({ root, appEnv, input, write, logger?, timeoutMs?, spawn?, signal? })
runStrut({ root, args, timeoutMs?, signal?, execPath?, env?, spawn?, onStderr?, killTree? })
createRedactor({ secrets?, extraKeys?, maxString?, maxDepth?, maxItems?, maxChars? })
```

`block.ts` keeps the file's line endings (`\r\n` or `\n`). A file with two start markers, or an end before a start, is `broken` and never rewritten.

## 3. Module by module

### 3.1 Server

```mermaid
%% The MCP server and its tools.
classDiagram
  class McpServer {
    +serve(input) Promise~void~
    +handleLine(text) Promise~void~
    +close() Promise~void~
    +inFlight number
  }
  class ToolDefinition {
    <<interface>>
    +name string
    +title string
    +input InputSpec
    +run(args, context) Promise~object~
  }
  class ToolsContext {
    +root string
    +appEnv string
    +strut(args, signal)
    +docs()
    +redactor Redactor
  }
  class Redactor {
    <<interface>>
    +value(data) unknown
    +text(text, max) string
    +sensitive(key) bool
  }
  McpServer o-- ToolDefinition : serves
  McpServer --> Redactor : redacts results
  ToolDefinition --> ToolsContext : reads
```

**`McpServer`**

| Behaviour | Detail |
|---|---|
| Versions | `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05`; `structuredContent` only for the first two |
| Before `initialize` | only `ping` and `initialize` |
| Concurrency | 4 slots; a slot is freed when the work settles, not when answered |
| Timeout | `callTimeoutMs` (60 s default; `start.ts` adds 5 s to the child timeout) |
| Cancel | `notifications/cancelled` aborts and sends no answer |
| Line limit | 1 MiB; an oversize line gets a parse error and is skipped |

### 3.2 Tools

| Tool | Input | Source |
|---|---|---|
| `app_info` | none | `package.json`, folders, config and route files |
| `list_routes` | `path`, `name`, `method` | `node strut route:list --json`, redacted then filtered, at most 500 |
| `list_models` | none | `resources.json`, at most 500 |
| `describe_model` | `model` (name or table) | `resources.json` plus model and policy file paths |
| `migration_status` | none | `node strut migrate:status --json` |
| `list_config` | `prefix` | `config/*.ts` names and env key names, at most 500 |
| `read_logs` | `file`, `lines` (1 to 200), `contains` | `storage/logs/*.log`, tail up to 1 MiB, redacted before filtering |
| `search_docs` | query | docs of installed `@strutvane/*` packages |
| `read_doc` | `id`, `page` | 12,000 characters per page |

### 3.3 Docs index

`buildDocsIndex(root, redact)` reads `README.md`, `docs/**/*.md` and `ai/**/*.md` of each `node_modules/@strutvane/*`, splits at headings `#` to `####`, redacts before indexing, and scores by term frequency, title hits and phrase. Limits: 2,000 files, 512 KiB each, 32 MiB total, depth 6.

### 3.4 Redactor

Order: known secrets (exact values, overlaps merged), then PEM keys, JWTs, prefixed token formats, `Bearer`/`Basic`/`Token` values, URL passwords, then `key=value` pairs with sensitive keys. `envFingerprint` notices env file changes, so `start.ts` rebuilds the redactor and drops the docs index.

## 4. Flows in detail

### 4.1 `agents:sync`

1. `realpath` of the project root.
2. `readOwned`: `lstat`; refuse links, hard links and non-files.
3. `planAgentsMd(existing, renderBlock(input), 'sync')`.
4. `broken` raises `agents_md_markers_broken`.
5. `--check` returns exit code 1 when a change is needed; `--dry-run` writes nothing.
6. New file uses exclusive create; an existing file is opened without following links.

### 4.2 `agents:mcp`

```mermaid
%% commands.ts to start.ts.
sequenceDiagram
  autonumber
  participant C as agents_mcp
  participant A as activation
  participant S as startAgentServer
  participant V as McpServer
  C->>A: decideServerActivation
  alt not allowed
    C-->>C: agents_mcp_not_local
  else
    C->>S: root, stdin, write, logger
    S->>S: knownSecrets and redactor
    S->>V: serve(input)
  end
```

1. `--json` is refused because standard output carries the protocol.
2. and 3. The environment comes from the CLI's `appEnv`.
4. to 6. Ctrl+C aborts the signal, which closes the server and ends child process trees.

### 4.3 `runStrut`

1. `strut.js` must exist.
2. Spawn `process.execPath` with `[strut.js, ...args, --json, --no-interactive]`, no shell, own process group on POSIX.
3. Cap stdout at 4 MiB, count stderr bytes only.
4. On timeout or cancel, `killTree` (`taskkill /T /F` on Windows, process group signal elsewhere) with a grace period.
5. `readEnvelope` takes the last JSON object starting with `schemaVersion`.

### 4.4 Installer

1. `renderBlock` then `planAgentsMd(..., 'install')` (an existing good block is kept).
2. Write `CLAUDE.md` containing `@AGENTS.md` when missing.
3. `addServer` to `.mcp.json`; unreadable files are left alone with instructions.

### 4.5 A tool call inside the server

```mermaid
%% mcp/server.ts call()
sequenceDiagram
  autonumber
  participant V as McpServer
  participant K as checkArgs
  participant B as beforeCall
  participant T as Tool
  participant R as Redactor
  V->>V: known tool and unused id and free slot
  V->>K: check arguments
  V->>B: refresh secrets if env files changed
  V->>T: run(args, signal)
  V->>V: race the work against abort
  V->>R: value(output)
  V-->>V: write one JSON line
```

1. Unknown tool or duplicate id is a JSON-RPC error. No free slot is `-32000`.
2. Bad arguments give a normal result with `isError: true`, so the assistant can correct itself.
3. A failure here fails only this call.
4. and 5. A tool that ignores its signal still gets an answer when the timer fires.
6. Redaction happens after the tool, on the whole object.
7. Line separator characters are escaped so one message is always one line.

### 4.6 read_logs

```mermaid
%% tools/logs.ts
sequenceDiagram
  autonumber
  participant T as read_logs
  participant F as FileSystem
  participant R as Redactor
  T->>F: list .log files in storage/logs
  T->>T: pick the named or newest file
  T->>F: check it is a plain file inside the app
  T->>F: tail up to 1 MiB
  T->>R: redact each line
  T->>T: filter by contains then cut
```

1. and 2. A name that is not in the list is `log_not_found`.
3. The folder and the file are resolved to real paths; hard links and links out are `path_refused`.
4. The file opened must be the one checked (same device and inode). The first partial line is dropped.
5. JSON lines are redacted as objects, so sensitive keys are caught by name.
6. Filtering runs on redacted text, so a filter cannot test guesses against hidden values.

### 4.7 search_docs and read_doc

1. The index is built on first use and cached until env files change.
2. `terms()` keeps words of two or more characters, drops common words, and takes at most 16.
3. Score: term frequency (capped at 10) times rarity, plus 2 for a title hit, scaled by the share of terms matched, times 1.5 when the whole phrase appears.
4. `read_doc` returns one section, 12,000 characters per page.

```mermaid
%% Types behind the docs tools and the project readers.
classDiagram
  class DocsIndex {
    <<interface>>
    +packages List~object~
    +sections List~DocSection~
    +skipped number
    +search(query, limit) List~DocHit~
    +get(id) DocSection
  }
  class DocSection {
    +id string
    +package string
    +version string
    +file string
    +title string
    +text string
  }
  class ProjectFacts {
    +name string
    +packages List~PackageFact~
    +folders List~string~
    +migrationCount number
    +database string
    +hasStrut bool
    +isApplication bool
  }
  DocsIndex o-- DocSection
```

1. A section id is `<package folder>/<file>#<slug>`, unique within a file by a numeric suffix.
2. `ProjectFacts` holds structure only, never data.

### 4.8 Reading limits

| Reader | Limit |
|---|---|
| env files | 256 KiB each, 20 files |
| `package.json` | 1 MiB |
| `resources.json` | 8 MiB |
| child stdout | 4 MiB |
| folder listings | 200 entries |
| log tail | 1 MiB, 200 lines, 2,000 characters per line |
| redactor output | strings 16,000, items 1,000, depth 12, total 600,000 characters (as configured in `start.ts`) |

### 4.9 `.mcp.json` decisions

| Existing file | `addServer` | `removeServer` |
|---|---|---|
| none | `create` | `absent` |
| valid, no `strutvane` | `added` | `absent` |
| our exact entry | `present`, ours | `removed`, or `delete-file` when nothing else remains |
| a changed or other entry | `present`, not ours | `changed`, kept |
| not a JSON object | `unreadable` | `unreadable` |

An entry counts as ours only when it has exactly `command` and `args` with the expected values, and no `env` or other keys.

## 5. Types and schemas

`ResourcesResult` is `ok` (models, internal), `missing` or `invalid` with a reason. `ModelInfo` has `name`, `table`, `route`, `primaryKey`, `softDeletes`, `timestamps`, `tenant`, `fields`, `relations`. `StrutResult` is `ok` with data and exit code, or a failure code. `ProjectFacts` holds name, packages, scripts, folders, config, policy and route files, migration count and database driver. No tables.

## 6. State machines

```mermaid
%% One tool call.
stateDiagram-v2
  [*] --> Checked : arguments valid
  Checked --> Running : slot taken
  Running --> Answered : result
  Running --> TimedOut : timer
  Running --> Cancelled : client cancels
  TimedOut --> Freed : work settles
  Cancelled --> Freed : work settles
  Answered --> Freed
  Freed --> [*]
```

1. A timed-out call answers at once, but keeps its slot until the work really ends.

## 7. Errors

Command errors (CLI codes): `agents_md_markers_broken`, `agents_md_not_plain`, `agents_mcp_json`, `agents_mcp_not_local`, `agents_mcp_timeout`.

Tool errors (`isError: true`): `resources_missing`, `resources_invalid`, `model_not_found`, `doc_not_found`, `page_out_of_range`, `unexpected_output`, `log_not_found`, `path_refused`, and from the runner `strut_missing`, `spawn_failed`, `timeout`, `cancelled`, `output_too_large`, `no_envelope`, `command_failed`.

JSON-RPC codes: `-32700` parse, `-32600` invalid request, `-32601` unknown method, `-32602` bad params, `-32603` internal, `-32000` busy, `-32002` not initialized.

## 8. Configuration resolution

1. `--timeout` must be 1 to 600 seconds, else a usage error.
2. `APP_ENV` unset counts as production.
3. Secrets come from every `.env*` value file except `.env.example`, both parsed by this package and by Node, plus the process environment.

## 9. Extension points

| Point | How |
|---|---|
| Text around the block | edit `AGENTS.md` outside the markers |
| Docs shown to agents | a package ships `README.md`, `docs/`, `ai/` |
| Another tool | implement `ToolDefinition` and pass it to `McpServer` |

Connections used: installer and package.json `strutvane.commands` contributions; no runtime tokens, hooks or events.

## 10. Tests

| File | Covers |
|---|---|
| `test/server.test.ts`, `jsonrpc.test.ts` | protocol and lifecycle |
| `test/tools.test.ts`, `strut.test.ts`, `docs.test.ts` | tools, child processes, docs |
| `test/redact.test.ts`, `paths.test.ts`, `hardening.test.ts` | secrets and containment |
| `test/agents-md.test.ts`, `commands.test.ts`, `installer.test.ts`, `project.test.ts`, `types.test-d.ts` | block, commands, install, facts, types |

## 11. Limits and open items

- Docker mode over stdio is not verified.
- Route list and migration status go through the CLI because the framework does not export them.
- `install:agent-tools` is not a command in framework 0.4.2; use `node strut add agent-tools`.
- Symlink file-link tests are skipped on Windows without developer mode.
- Open: newer MCP revision, read-only database tool, package skills, `.mcp.json` commit policy, hub RFC port, tooling target, release gates.

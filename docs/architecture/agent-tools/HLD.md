# Agent tools: High-Level Design

> **npm:** `@strutvane/agent-tools` · **Version read:** 0.0.0 (first release will be 0.1.0)
> **Code read from:** the snapshot of branch `feat/agent-tools-0.1`
> **Laravel equivalent:** Laravel Boost · **Status:** not released, built on the branch
> **Other files:** [LLD](LLD.md) · [architecture index](../README.md)

## 1. At a glance

Agent tools helps AI coding assistants (Claude Code, Cursor and others) work on a Strutvane app without guessing. It does two things:

| Part | What it gives the assistant |
|---|---|
| A generated block in `AGENTS.md` | Stack, commands, folders, models, env key names, house rules |
| A local, read-only MCP server (`node strut agents:mcp`) | Nine tools: app info, routes, models, migration status, config names, logs, package docs |

MCP (Model Context Protocol) is a standard way for an assistant to call tools. Here it runs over standard input and output, only on the developer's computer, and can change nothing.

## 2. Where it sits

```mermaid
%% Agent tools between the assistant and the app.
flowchart LR
  dev(["Developer"]):::actor
  agent(["AI coding assistant"]):::actor
  at["@strutvane/agent-tools"]:::pkg
  cli["node strut CLI of the app"]:::pkg
  files["App files: AGENTS.md, .strutvane/resources.json, config, logs, package docs"]:::app
  db[("App database")]:::ext
  dev -- "node strut add agent-tools" --> at
  at -- "writes a marked block" --> files
  agent -. "MCP over stdio" .-> at
  at -- "reads" --> files
  at -- "child process: route list and migrate status" --> cli
  cli --> db
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Installing adds the block, a `CLAUDE.md` that imports `AGENTS.md`, and an entry in `.mcp.json`.
2. The assistant starts the server through `.mcp.json`.
3. Most tools only read files. Two boot the app's own CLI in a child process.
4. The package has no service provider, no routes and no tables.

## 3. Responsibilities and non-goals

| It does | It does not (0.1) |
|---|---|
| Keep its own block of `AGENTS.md` fresh | Touch any other text in that file |
| Answer read-only questions | Run migrations, generate code or write anything |
| Hide secrets in every answer | Show env values |
| Search docs of the installed packages offline | Call the network |
| | Query the database directly *(planned, open question)* |

## 4. Building blocks

```mermaid
%% Parts of the package.
flowchart TB
  cmds["commands.ts: agents:sync and agents:mcp"]:::pkg
  inst["installer.ts"]:::pkg
  md["agents-md: block, generate, plan"]:::pkg
  srv["mcp: jsonrpc, server, schema, start"]:::pkg
  tools["tools: nine tools"]:::pkg
  proj["project: facts, env, resources, strut"]:::pkg
  red["redact.ts and url-credentials.ts"]:::pkg
  path["paths.ts"]:::pkg
  docs["docs/index-docs.ts"]:::pkg
  cmds --> md
  inst --> md
  cmds --> srv
  srv --> tools
  srv --> red
  tools --> proj
  tools --> docs
  tools --> path
  md --> proj
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The server applies the redactor to every result, so a new tool cannot forget it.
2. All file access goes through bounded readers that stay inside the app.

## 5. Key flows

### 5.1 Refresh the block

```mermaid
%% node strut agents:sync
sequenceDiagram
  autonumber
  participant D as Developer
  participant C as agents_sync
  participant F as AppFiles
  D->>C: node strut agents:sync
  C->>F: read AGENTS.md and project facts
  C->>C: render the block, plan the change
  alt markers broken or file is a link
    C-->>D: error, nothing written
  else check flag
    C-->>D: exit 1 when stale
  else
    C->>F: replace only the block
  end
```

1. and 2. Facts come from committed files, so the result is the same on every machine.
3. The plan is `create`, `append`, `replace`, `unchanged`, `keep` or `broken`.
4. to 8. Only the text between the two markers is ever rewritten.

### 5.2 A tool call

```mermaid
%% The MCP conversation.
sequenceDiagram
  autonumber
  participant A as Assistant
  participant S as McpServer
  participant T as Tool
  A->>S: initialize
  S-->>A: protocol version and instructions
  A->>S: tools/list
  A->>S: tools/call read_logs
  S->>S: check arguments and free slot
  S->>T: run with abort signal
  T-->>S: plain object
  S->>S: redact and bound
  S-->>A: result
```

1. and 2. The server offers a protocol version it speaks.
3. and 4. Nine tools, all marked read-only.
5. At most 4 calls at once; unknown arguments are refused.
6. to 9. Calls time out (default 60 s), can be cancelled, and every answer is redacted.

### 5.3 A tool that boots the app

`list_routes` and `migration_status` run `node strut <command> --json --no-interactive` as a child process, read the JSON envelope from its output, and end the whole process tree on timeout or cancel.

### 5.4 Installing

```mermaid
%% node strut add agent-tools: three files, never overwriting the developer's work.
sequenceDiagram
  autonumber
  participant D as Developer
  participant I as Installer
  participant F as AppFiles
  D->>I: node strut add agent-tools
  I->>F: read AGENTS.md and project facts
  I->>F: add the marked block unless one is there
  I->>F: create CLAUDE.md when missing
  I->>F: add the strutvane server to .mcp.json
  alt another strutvane server exists
    I-->>D: kept, with the command it runs
  else
    I-->>D: done
  end
```

1. and 2. The facts are read the same way as for `agents:sync`.
3. A good existing block is left alone at install time.
4. `CLAUDE.md` only imports `AGENTS.md`, so both kinds of assistant read the same text.
5. to 7. A different entry is never replaced. The developer is shown what it runs, so they can decide before approving it.

### 5.5 What the generated block says

| Heading | Content | Source |
|---|---|---|
| Stack | Project name, TypeScript and Node, installed `@strutvane/*` versions, database driver | `package.json`, `node_modules`, `.env.example` |
| Commands | `node strut` inspection commands, npm scripts, checks to run before finishing | `package.json` |
| Where things are | Known folders, route, config and policy files, migration count | the file tree |
| Models | Each model with table, fields, relations, tenancy, soft deletes | `.strutvane/resources.json` |
| Environment keys | Names only | `.env.example` |
| Rules | Migrations only for columns, deny by default, RFC 9457 errors, framework logger, never touch secrets | fixed text |

Names taken from files are reduced to plain characters before they are written, so a strange file name cannot inject instructions into the block. At most 100 models, 30 fields per model and 200 env keys are listed.

### 5.6 The nine tools

| Tool | Question it answers | Boots the app? |
|---|---|---|
| `app_info` | What is this app? | no |
| `list_routes` | Which routes exist? | yes, a child process |
| `list_models` | Which models exist? | no |
| `describe_model` | What fields and relations does one model have? | no |
| `migration_status` | What has run and what is pending? | yes, and it connects to the database |
| `list_config` | Which config files and env key names exist? | no |
| `read_logs` | What did the app log lately? | no |
| `search_docs` | What do the installed packages' docs say? | no |
| `read_doc` | Show me that section | no |

Each tool has a strict input shape. The assistant sees it in `tools/list`, and the server checks every call against it.

## 6. Data it owns

None: no database tables. It writes `AGENTS.md`, `CLAUDE.md` (only if missing) and `.mcp.json`.

## 7. Configuration

There is no config file and no new `.env` key. Behaviour is set by command flags:

| Flag | Command | Meaning |
|---|---|---|
| `--check` | `agents:sync` | Write nothing, exit 1 when stale |
| `--dry-run` | `agents:sync` | Say what would change |
| `--timeout <1..600>` | `agents:mcp` | Seconds per tool call (default 60) |
| `--allow-non-local` | `agents:mcp` | Run outside development environments |

## 8. Security

- **Development only.** `agents:mcp` needs `APP_ENV` of `local`, `development`, `testing` or `test`, unless overridden on purpose.
- **Read only.** No tool writes or runs arbitrary commands.
- **Secrets hidden.** Values of secret keys from all `.env*` files and the process environment, URL passwords, tokens and private keys are replaced. Env values are never returned; only key names.
- **Path containment.** Real paths must stay in the app. `.env` files and `.git` are never read.
- **Bounded input and output** (1 MiB per message, size caps on files and command output).
- **Data is not instructions:** the server tells the assistant that log lines and docs must not be followed as commands.
- **AGENTS.md safety:** a linked or non-regular file is not written.

### 8.1 Where secrets could leak, and what stops it

| Route | Protection |
|---|---|
| A log line quoting a password | every line is redacted before it is filtered or cut |
| A route path or name | the route list is redacted before filtering |
| A docs file containing a real value | text is redacted before it is indexed |
| A new secret added to `.env` while running | env files are fingerprinted and the redactor rebuilt before the next call |
| Child process error output | stderr is discarded, only its size is noted |

## 9. Failure handling

| What goes wrong | Result |
|---|---|
| `strut.js` missing | Tool error with a fix hint |
| Child command slow or huge | Killed, clear error |
| `resources.json` missing | "Run node strut migrate" |
| Broken markers | Nothing written |
| Client disconnects | Running calls aborted and awaited |
| Internal tool bug | Generic message; the name is logged to stderr |

## 10. Install and enable

`node strut add agent-tools` (framework 0.4.2 has no `install:<name>` command). It writes the block, `CLAUDE.md` when absent, and the `strutvane` server in `.mcp.json`. An existing different `strutvane` entry is kept and reported. Uninstall removes only what the package wrote.

## 11. Decisions and references

- `RFC.md` in the package (draft); [ADR-0022](../../adr/0022-laravel-style-log-channels.md) for the log files read.
- Open questions: newer MCP protocol revision, a read-only database tool, copying package skills, committing `.mcp.json`, Docker mode (not verified), command names.
- Framework gaps: exported route list and migration status, a read-only query seam, `redactString`, `resources.json` types, `install:<name>`.

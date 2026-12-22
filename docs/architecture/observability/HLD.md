# Observability: High-Level Design

> **npm:** `@strutvane/observability` · **Version read:** 0.1.2 · **Code read from:** repo `strutvane-observability`, `main` snapshot · **Laravel equivalent:** community OpenTelemetry and Prometheus packages (Laravel has no first-party one) · **Status:** released on npm (per its README) · **See also:** [LLD](LLD.md), [ecosystem overview](../README.md)

## 1. At a glance

This package sends **production telemetry** from a Strutvane app, in the open OpenTelemetry format.

| Signal | What you get |
|---|---|
| **Traces** | one server span per HTTP request, a child span per SQL statement, a consumer span per processed queue job |
| **Metrics** | request, query and job duration histograms, a job event counter, and a counter of dropped telemetry |
| **Export** | OTLP/HTTP with JSON bodies to any OpenTelemetry collector (its own small exporter, no OpenTelemetry SDK) |
| **Prometheus endpoint** | `GET /_strutvane/metrics`, **closed by default** |

Two ideas shape everything:

1. **Off until configured.** With no collector URL, no token and no gate, the package registers nothing and never even imports its runtime.
2. **Never slow or break the app.** Spans go into a bounded queue that drops instead of blocking. A dead collector costs one warning per minute.

How it differs from the [inspector](../inspector/HLD.md): the inspector stores detail in your own database for development. Observability streams aggregated signals to your own backend for production. They share no code, because add-ons never import each other.

## 2. Where it sits

```mermaid
flowchart LR
  %% Observability among its neighbours. Edges name the mechanism used.
  op(["Operator"]):::actor
  app["Developer's app<br/>config/observability.ts, .env"]:::app
  fw["@strutvane/framework<br/>hooks, DB, queue, container"]:::pkg
  obs["@strutvane/observability"]:::pkg
  col[("OpenTelemetry collector")]:::ext
  prom[("Prometheus")]:::ext
  app -- "installer contribution (package.json strutvane)" --> obs
  obs -- "container tokens, hooks, contracts" --> fw
  obs -. "OTLP over HTTP (operator configured)" .-> col
  prom -. "HTTP + manifest: GET metrics" .-> obs
  op --> col
  op --> prom
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The installer adds the provider, a config file and three empty env keys.
2. The package listens to the framework; it never patches it.
3. It pushes data out to a collector you choose.
4. Prometheus may scrape the endpoint with a bearer token.

### Framework subpaths it imports

| Subpath | What is imported |
|---|---|
| `@strutvane/framework` | `Application`, `ServiceProvider`, `DatabaseConnectionToken` (`defineConfig` in the generated config) |
| `@strutvane/framework/contracts` | `HTTP_HOOKS`, hook payloads, `Actor`, `PermissionProvider`, `Logger` |
| `@strutvane/framework/core` | `HooksToken`, `LoggerToken`, `PermissionProviderToken`, `token`, `currentContext`, `HookRegistry`, redaction helpers |
| `@strutvane/framework/database` | types `Connection`, `QueryEvent` |
| `@strutvane/framework/queue` | `QueueManagerToken`, types `QueueManager`, `QueueEvent` |
| `@strutvane/framework/devkit` | installer types |

### Which of the six mechanisms it uses

| Mechanism ([integration map](../../17-integration-map.md)) | Used? | How |
|---|---|---|
| Contracts (types) | yes | hook payloads, `Actor`, `PermissionProvider`, `Logger` |
| Container tokens | yes | consumes framework tokens; provides `TelemetryToken`, reads `ObservabilityMetricsGateToken` |
| Hooks | yes | `http.onRequest` (two handlers), `http.onResponse` |
| Domain events | no | none in 0.1 |
| Installer / package.json `strutvane` | yes | `strutvane.installer`, `strutvane.installs` |
| HTTP + manifest | yes | the metrics endpoint; OTLP/HTTP outbound |

## 3. Responsibilities and non-goals

**It does:** time requests, queries and jobs; build spans and metrics; export them; serve the Prometheus text; redact everything that leaves the process.

**It does not (0.1):**

| Not done | Why |
|---|---|
| Export logs | the framework has no log-record listener |
| Trace outgoing HTTP calls | no framework HTTP client seam |
| Trace cache or mail | no events |
| Link a job's span to the request that queued it | no envelope metadata seam |
| Speak protobuf or gRPC | only `http/json` |
| Show a dashboard page | your backend does that *(planned as open question)* |
| Join manual `@opentelemetry/api` spans | *(planned, 0.2 question)* |

## 4. Building blocks

```mermaid
flowchart TB
  %% Inside the package. The runtime is loaded only when something is configured.
  prov["ObservabilityServiceProvider"]:::pkg
  set["Settings<br/>settings.ts"]:::pkg
  rt["Runtime<br/>runtime.ts (lazy import)"]:::pkg
  trc["Tracer + Sampler<br/>tracer.ts, sampler.ts, traceparent.ts"]:::pkg
  attr["Span and label builders<br/>spans.ts, redact.ts"]:::pkg
  met["MetricRegistry<br/>metrics.ts"]:::pkg
  bat["SpanBatcher and MetricPusher<br/>exporter.ts"]:::pkg
  enc["OTLP encoder<br/>otlp.ts"]:::pkg
  ep["Metrics endpoint<br/>endpoint.ts, access.ts, prometheus.ts"]:::pkg
  col[("Collector")]:::ext
  prov --> set
  prov --> rt
  rt --> trc
  rt --> attr
  rt --> met
  rt --> bat
  rt --> ep
  trc --> bat
  bat --> enc
  enc --> col
  ep --> met
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The provider reads settings and decides whether to start.
2. The runtime wires framework signals to the tracer and the metrics.
3. Finished spans go to the batcher; metrics are pushed on a timer.
4. The endpoint renders the same metrics as Prometheus text.

## 5. Key flows

### 5.1 Boot and lazy start

```mermaid
flowchart TD
  %% provider.ts decides how much to start.
  a["register(): validate config/observability.ts"]:::pkg
  b["boot(): resolve env and config, log warnings"]:::pkg
  c{"disabled?"}:::pkg
  d{"traces, metrics or endpoint configured?"}:::pkg
  none["register nothing, import nothing"]:::pkg
  e["import runtime.ts and start telemetry"]:::pkg
  a --> b
  b --> c
  c -- "yes" --> none
  c -- "no" --> d
  d -- "no" --> none
  d -- "yes" --> e
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. A broken config file fails the boot early and names the setting.
2. A bad environment value never fails the boot; that part stays off with one warning.
3. `OTEL_SDK_DISABLED=true` or `enabled: false` switches all off.
4. The endpoint counts as configured when a token is set or a gate is bound.

### 5.2 A traced request

```mermaid
sequenceDiagram
  %% Timing starts before authentication, so requests auth answers are still measured.
  autonumber
  participant C as Client
  participant K as Framework
  participant R as Runtime
  participant T as Tracer
  participant Q as SpanQueue
  participant Col as Collector
  C->>K: HTTP request
  K->>R: http.onRequest (timing, before auth.identity)
  R->>T: startRequest(request, requestId)
  K->>R: database onQuery
  R->>T: child(requestId, query span)
  T->>Q: add span at once
  K->>R: http.onResponse (status, route)
  R->>R: record request duration histogram
  R->>T: endRequest with server span
  T->>Q: add server span
  Q-->>Col: POST /v1/traces (batch or timer)
```

1. A request arrives.
2. The timing handler runs before authentication.
3. The tracer decides the trace id (continuing an accepted `traceparent`) and whether to sample.
4. Each query is reported by the database.
5. A query span is attached to the running request by its request id.
6. Spans go straight to the bounded queue. Nothing is held in memory per request.
7. The response hook fires.
8. Duration is always measured, even when the trace is not sampled.
9. The server span is named by method and route template.
10. It joins the queue.
11. A full batch or the timer sends it.

### 5.3 A queue job

```mermaid
sequenceDiagram
  %% Jobs come from the queue manager's events.
  autonumber
  participant Q as QueueManager
  participant R as Runtime
  participant M as Metrics
  participant T as Tracer
  Q->>R: job event
  R->>M: count strutvane.queue.jobs
  alt processed, failed or released
    R->>M: record messaging.process.duration
    R->>T: child span, or new trace outside a request
  end
```

1. The queue manager emits events (never job data).
2. Every job event increments the counter.
3. Only finishing events have a duration.
4. Inside a request (the sync driver) the job joins the request's trace; otherwise it starts its own.

### 5.4 Scraping metrics

```mermaid
sequenceDiagram
  %% The endpoint is hidden unless the caller is admitted.
  autonumber
  participant P as Prometheus
  participant R as Runtime
  participant E as Endpoint
  participant M as Registry
  P->>R: GET /_strutvane/metrics
  R->>E: serve(request, caller)
  E->>E: bearer token or gate
  alt not admitted
    E-->>R: undefined
    R-->>P: the app's normal 404
  else admitted
    E->>M: collect()
    E-->>P: Prometheus text, no-store
  end
```

1. Prometheus scrapes.
2. The hook `observability.metrics` runs after authentication.
3. A matching bearer token or a gate that returns `true` admits.
4. Otherwise the handler stays silent.
5. So a closed endpoint looks exactly like a missing path.
6. Admitted: the current totals are collected.
7. The answer is plain Prometheus text.

## 6. Data it owns

None: no tables. Everything is in memory.

```mermaid
stateDiagram-v2
  %% The life of a span.
  [*] --> Tracked : request started and sampled
  Tracked --> Queued : span finished
  Queued --> Sent : export succeeded
  Queued --> Dropped : queue full or export failed
  Tracked --> Discarded : ignored or unsampled request
  Sent --> [*]
  Dropped --> [*]
  Discarded --> [*]
```

1. Dropped spans are counted in `strutvane.observability.dropped`.
2. Metrics are cumulative, so a failed push loses nothing: the next push carries the totals.

## 7. Configuration

| Env key | Default | Effect |
|---|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | unset (no export) | base URL; `/v1/traces` and `/v1/metrics` are added |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, `..._METRICS_ENDPOINT` | unset | per signal, used as is |
| `OTEL_EXPORTER_OTLP_HEADERS` (and `_TRACES_`, `_METRICS_`) | none | extra request headers, never logged |
| `OTEL_EXPORTER_OTLP_TIMEOUT` (and per signal) | 10000 ms | export timeout |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/json` | anything else keeps export off |
| `OTEL_TRACES_EXPORTER`, `OTEL_METRICS_EXPORTER` | `otlp` | `none` switches a signal off |
| `OTEL_SERVICE_NAME` | `app.name` | `service.name` |
| `OTEL_RESOURCE_ATTRIBUTES` | none | up to 32 `k=v` pairs, redacted |
| `OTEL_TRACES_SAMPLER`, `_ARG` | `parentbased_always_on`, 1 | sampling |
| `OTEL_BSP_MAX_QUEUE_SIZE` / `_MAX_EXPORT_BATCH_SIZE` / `_SCHEDULE_DELAY` | 2048 / 512 / 5000 ms | span queue |
| `OTEL_BSP_EXPORT_TIMEOUT`, `OTEL_METRIC_EXPORT_TIMEOUT` | 10000 ms | fallback timeouts |
| `OTEL_METRIC_EXPORT_INTERVAL` | 60000 ms | metric push interval |
| `OTEL_SDK_DISABLED` | false | everything off |
| `OBSERVABILITY_METRICS_TOKEN` | unset (closed) | bearer token, at least 32 characters |

`config/observability.ts` keys: `enabled`, `serviceName`, `endpoint`, `traces`, `metrics`, `record.{requests,queries,jobs}`, `headers`, `redact`, `ignorePaths`, `acceptTraceparent`, `traceQueriesOutsideRequests` (false), `maxSeries` (1000), `metricsPath` (`/_strutvane/metrics`).

## 8. Security

| Threat | Protection |
|---|---|
| Secrets leaving the process | every string redacted; SQL without bindings and with literals replaced by `?`; route templates, not paths |
| Personal data | no bodies, IPs, actor ids or tenant ids; client-address headers refused |
| Credential headers | refused even if listed |
| Collector credentials | sent only over `https` or to this machine; never logged; `redirect: 'error'` |
| Open metrics endpoint | closed by default; constant-time token check; weak tokens refused; denied = app's 404 |
| Debug access by role | `permissionGate()` requires a platform actor with the exact `observability.view` grant |
| Forged trace context | `traceparent` accepted only behind trusted proxies or by explicit config; local ratio is a ceiling |
| Memory growth | bounded queue, bounded table of running requests, `maxSeries` overflow series |

## 9. Failure handling

| Failure | Result |
|---|---|
| Collector down or slow | batch dropped and counted, one warning per minute, no retries |
| Queue full | new span dropped and counted |
| Listener throws | swallowed, warned rate-limited |
| Metrics gate throws | denied, warned |
| Bad env value | that part off, warning names the variable only |
| Bad config file | boot fails, names the setting |
| Shutdown | timers stop, one last flush under a deadline of at most 5 s, the rest dropped and counted |

## 10. Install and enable

```bash
node strut add observability
```

The installer writes `config/observability.ts` (never overwriting), adds three **empty** env keys (`OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_SERVICE_NAME`, `OBSERVABILITY_METRICS_TOKEN`) to `.env` and `.env.example`, lists the provider and config. Installing never exports and never opens the endpoint. Uninstall keeps the config file.

To open the endpoint to signed-in operators, bind the gate in a provider's `register()` (the provider looks at boot whether one exists):

```ts
app.container.value(ObservabilityMetricsGateToken, permissionGate())
```

## 11. Decisions and references

| Reference | Subject |
|---|---|
| The repo's `RFC.md` | design and threat model (a draft; no hub RFC number yet) |
| [ADR-0022](../../adr/0022-laravel-style-log-channels.md) | logging and redaction |
| [RFC-0003](../../rfcs/0003-errors-and-messages.md) | problem codes |
| [Integration map](../../17-integration-map.md) | allowed connections |

**Where code and docs differ:**

- `src/settings.ts` has `PACKAGE_VERSION = '0.1.0'`, so `telemetry.sdk.version` reports 0.1.0 while the package is 0.1.2.
- `RFC.md` says a config value wins over the environment. That holds for `endpoint` against the general variable, but a per-signal endpoint variable wins over the config `endpoint`.
- The hub has no RFC for this package.

# Observability: Low-Level Design

> **npm:** `@strutvane/observability` · **Version read:** 0.1.2 · **Code read from:** repo `strutvane-observability`, `main` snapshot · **Laravel equivalent:** community OpenTelemetry and Prometheus packages · **Status:** released on npm (per its README) · **See also:** [HLD](HLD.md), [ecosystem overview](../README.md)

## 1. Source layout

```text
src/
  index.ts          # public building blocks (entry ".")
  provider.ts       # ObservabilityServiceProvider, tokens, lazy start (entry "./provider")
  installer.ts      # devkit installer (entry "./installer")
  settings.ts       # config file plus OTEL_* env: validation, warnings, ResolvedSettings
  runtime.ts        # wires tracer, metrics, exporters, endpoint to framework seams (lazy)
  tracer.ts         # running requests, child spans, sampling decision
  sampler.ts        # OTEL_TRACES_SAMPLER logic
  traceparent.ts    # W3C header parsing and id generation
  spans.ts          # attribute builders, SQL literal stripping, header rules
  metrics.ts        # Counter, Histogram, MetricRegistry, cardinality cap
  exporter.ts       # postJson, SpanBatcher, MetricPusher
  otlp.ts           # OTLP JSON encoding
  prometheus.ts     # Prometheus text format
  endpoint.ts       # GET metrics with access check
  access.ts         # bearer token and permissionGate
  redact.ts         # redactor (copy of the shared patterns)
  errors.ts         # ObservabilityError, problem responses
  warn.ts           # rate-limited warnings
  install/
    patch.ts        # edits providers.ts and config/index.ts
    stubs.ts        # generated config/observability.ts
test/
  access, exporter, hardening, installer, metrics, provider, runtime,
  settings, spans, traceparent, tracer (.test.ts), types.test-d.ts
  helpers/          # test app and a local collector stub
```

## 2. Public API

### 2.1 `@strutvane/observability`

| Group | Exports |
|---|---|
| settings | `CONFIG_KEY`, `resolveSettings(raw, env, appName)`, `parseKeyValueList`, types `ObservabilitySettings`, `ResolvedSettings`, `SettingsWarning`, `EnvLookup` |
| tracing | `parseTraceparent`, `newTraceId`, `newSpanId`, `shouldSample`, types `ParentContext`, `SamplerKind`, `SamplerSettings` |
| metrics | `Counter`, `Histogram`, `MetricRegistry`, `DURATION_BUCKETS`, `OVERFLOW_ATTRIBUTES`, related types |
| export | `postJson`, `SpanBatcher`, `MetricPusher`, `encodeSpans`, `encodeMetrics`, `toUnixNano`, `SPAN_KIND`, `STATUS_CODE`, types `ExportTarget`, `ExportResult`, `FetchLike`, `FinishedSpan`, `Scope` |
| Prometheus | `toPrometheus`, `prometheusName`, `PROMETHEUS_CONTENT_TYPE` |
| endpoint and access | `createMetricsEndpoint`, `bearerMatches`, `permissionGate`, `METRICS_VIEW_PERMISSION` (`observability.view`), `MIN_TOKEN_LENGTH` (32), types |
| helpers | `headerAllowList`, `normaliseMethod`, `REFUSED_HEADERS`, `sqlOperation`, `stripLiterals` |
| errors | `ObservabilityError`, `isObservabilityError`, `PROBLEMS` |

### 2.2 `/provider`

| Export | Meaning |
|---|---|
| `ObservabilityServiceProvider` (also default) | the provider |
| `TelemetryToken` | `token('strutvane.observability.telemetry')` |
| `ObservabilityMetricsGateToken` | `token('strutvane.observability.metrics-gate')` |
| `permissionGate`, `METRICS_VIEW_PERMISSION`, types `MetricsGate`, `MetricsAccessContext`, `Telemetry` | re-exports |

### 2.3 `/installer`

Default and named `installer` (`install`, `uninstall`), and `ENV_KEYS`.

`Telemetry` (the running object): `registry`, `tracer`, `endpoint`, `queuedSpans`, `flush()`, `shutdown()`.

## 3. Module by module

### 3.1 Settings

`resolveSettings(raw, env, appName)`:

1. `parseConfig` checks the config object strictly (unknown keys, `record` booleans, `maxSeries` 1 to 100000, `metricsPath` pattern, `endpoint` must be an http(s) URL without credentials). Errors are `observability_invalid_config`.
2. Environment values are trimmed; empty means unset. Bad values produce a `SettingsWarning { variable, problem }`; they never throw.
3. `target(signal)` yields `ExportTarget { url, headers, timeoutMs }` or nothing: exporter `none` or unsupported, config `traces/metrics: false`, wrong protocol, bad URL, or no URL.
4. Headers to a non-loopback plain `http` collector are dropped (`safeForHeaders`).
5. `parseKeyValueList` accepts at most 8192 characters and 64 entries, percent-decoded, no CR, LF or NUL.
6. `strongToken` requires at least 32 characters, no whitespace and at least 10 distinct characters.
7. Resource attributes are redacted, then `service.name`, `telemetry.sdk.name`, `.language`, `.version` are set.

### 3.2 Runtime wiring

```mermaid
classDiagram
  %% The pieces the runtime creates.
  class Telemetry {
    <<interface>>
    +queuedSpans int
    +flush() Promise~void~
    +shutdown() Promise~void~
  }
  class Tracer {
    +startRequest(request, requestId)
    +startedAt(request) number
    +endRequest(request, span)
    +forget(request)
    +child(requestId, span, orRoot)
    +root(span)
  }
  class SpanBatcher {
    +add(span)
    +flush() Promise~void~
    +stop() Promise~void~
    +abandon()
  }
  class MetricPusher {
    +push() Promise~void~
    +stop() Promise~void~
  }
  class MetricRegistry {
    +counter(info) Counter
    +histogram(info) Histogram
    +collect() List~MetricData~
  }
  Telemetry --> Tracer
  Telemetry --> MetricRegistry
  Tracer ..> SpanBatcher : emit
  MetricPusher ..> MetricRegistry : collect
```

1. The tracer only knows an `emit` function, so it does not depend on the exporter.
2. No batcher exists without a trace target; `tracing` is false and spans are not built.

Hook names: `observability.timing` (before `auth.identity`, only when `record.requests`), `observability.metrics` (after `auth.identity`, only when the endpoint is served), `observability.requests` (`http.onResponse`). All `failSoft`. Every listener runs inside `guarded` (counts `dropped{reason="listener_error"}`).

Instruments:

| Name | Type | Unit | Labels |
|---|---|---|---|
| `strutvane.observability.dropped` | counter | `{item}` | `signal`, `reason` |
| `http.server.request.duration` | histogram | s | method, route, status |
| `db.client.operation.duration` | histogram | s | `db.system.name`, `db.operation.name` |
| `messaging.process.duration` | histogram | s | system, queue, job, event |
| `strutvane.queue.jobs` | counter | `{event}` | same as above |

### 3.3 Tracer and sampling

- `startRequest` does nothing if already started; parses `traceparent` only when accepted; stores a `Root` in a `WeakMap` keyed by `Request`, and by request id in a map bounded to `maxActiveRequests` (10000).
- Two running requests with the same id make it ambiguous: children are dropped and counted.
- `child(requestId, span, orRoot)`: unknown id means discard; no id means `root(span)` only when `orRoot` (jobs, or queries when `traceQueriesOutsideRequests`).
- `endRequest` emits the server span if sampled; `forget` releases without emitting (metrics only).

`shouldSample`: parent-based kinds follow the parent's flag, but `parentbased_traceidratio` also applies the local ratio; ratio on an upstream id uses a per-process HMAC so the sender cannot choose the result; own ids use their low 56 bits.

`parseTraceparent`: at most 512 characters, lowercase hex, version `ff` invalid, version `00` exactly four fields, all-zero ids invalid.

### 3.4 Spans and redaction

| Function | Result |
|---|---|
| `httpSpanName(method, route)` | `METHOD route` or method |
| `httpSpanAttributes` | method, route, status, `url.scheme`, `strutvane.request_id`, `error.type` for 5xx, allow-listed `http.request.header.*` |
| `stripLiterals(sql, dialect)` | dollar quotes, strings (backslash rules for MySQL and MariaDB), numbers become `?` |
| `sqlOperation` | first keyword from an allow-list, else `OTHER` |
| `dbSpanAttributes` | `db.system.name`, `db.operation.name`, `db.query.text` (max 2000), `strutvane.db.bindings` count |
| `jobMetricAttributes` / `jobSpanAttributes` | queue and job (cut 128), event, connection, message id, attempt, `error.type` |

`headerAllowList` lowercases, removes `REFUSED_HEADERS` and anything the sensitive-key matcher flags.

### 3.5 Metrics

`series(map, attributes, limit)` keys by sorted attributes; past `limit` everything folds into `{"otel.metric.overflow": true}`. `Histogram` buckets use `value <= bound`; boundaries are 0.005 to 10 seconds. Negative or non-finite values are ignored.

### 3.6 Export

`postJson`: `POST`, `content-type: application/json`, `redirect: 'error'`, `AbortSignal.timeout`, body cancelled unread; returns `{ ok }` or `{ ok:false, reason }` (`http_<status>` or error name). `SpanBatcher`: queue bounded; `flush` shares one in-flight promise; `#drain` sends `maxBatchSize` slices and stops at the first failure; timer is `unref()`ed. `MetricPusher`: same idea with the whole registry. `encodeSpans` / `encodeMetrics` produce `resourceSpans` / `resourceMetrics` with cumulative temporality and nanosecond strings.

### 3.7 Endpoint and access

`createMetricsEndpoint(...)`: `matches` is an exact path compare. `serve`: admitted if `bearerMatches` (SHA-256 both sides, `timingSafeEqual`; header at most 1024 chars) or the gate returns `true`; else `undefined`. Then `GET`/`HEAD` only; `HEAD` has no body.

`permissionGate` is the same exact-grant check as the inspector's: platform actor, grant allowed, two random probes not allowed.

`BASE_HEADERS`: `nosniff`, `referrer-policy`, `no-store`, `noindex`, `content-security-policy`.

## 4. Flows in detail

### 4.1 Boot

```mermaid
sequenceDiagram
  %% provider.ts.
  autonumber
  participant App as Application
  participant P as provider.ts
  participant S as settings.ts
  participant R as runtime.ts
  App->>P: register(app)
  P->>S: resolveSettings(raw, no env)
  App->>P: boot(app)
  P->>S: resolveSettings(raw, app.env, app.name)
  S-->>P: settings and warnings
  P->>P: log each warning
  P->>R: dynamic import then startTelemetry(deps)
  R-->>P: Telemetry
  P->>App: value(TelemetryToken, telemetry)
```

1. `register` runs.
2. It only validates the config file, so a typo fails early.
3. `boot` runs.
4. The environment is read now.
5. The settings come back with warnings.
6. Each warning is logged with its variable name.
7. `runtime.ts` is imported only here.
8. It receives hooks, connection, queue, gate and permission lookups, and the trusted-proxy flag.
9. The handle is bound.

`trustsProxies` is true for a positive integer in `app.trustProxy`, or in `TRUST_PROXY` when the config value is unset.

### 4.2 Request and query spans

```mermaid
sequenceDiagram
  %% runtime.ts handlers with function names.
  autonumber
  participant K as HooksRegistry
  participant T as Tracer
  participant Q as onQuery listener
  participant B as SpanBatcher
  K->>T: observability.timing calls startRequest
  Q->>Q: record db.client.operation.duration
  Q->>T: child(requestId, query span)
  T->>B: add(span) if sampled
  K->>K: observability.requests reads startedAt
  K->>K: record http.server.request.duration
  K->>T: endRequest(server span)
  T->>B: add(server span)
  B->>B: flush when batch is full
```

1. Ignored paths (and the metrics path) are never started.
2. Query duration is recorded even when tracing is off.
3. The span start is computed as now minus `durationMs`.
4. Unsampled requests emit nothing.
5. A request never seen by the timing hook is skipped.
6. Histogram value is in seconds.
7. Status 500 or higher marks the span as error.
8. The batcher takes it.
9. A full batch flushes at once.

### 4.3 Export and failure

```mermaid
flowchart TD
  %% exporter.ts SpanBatcher.
  a["add(span)"]:::pkg
  f{"stopped or queue full?"}:::pkg
  d["count dropped queue_full"]:::pkg
  q["push to queue"]:::pkg
  t["timer or full batch: flush()"]:::pkg
  s["postJson to /v1/traces"]:::pkg
  o{"ok?"}:::pkg
  x["count export_failed, warn once a minute, stop this round"]:::pkg
  n["next slice"]:::pkg
  a --> f
  f -- "yes" --> d
  f -- "no" --> q
  q --> t
  t --> s
  s --> o
  o -- "no" --> x
  o -- "yes" --> n
  n --> s
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. One export runs at a time.
2. A failed batch is dropped, not retried.
3. The loop ends when the queue is empty.

### 4.4 Shutdown

```mermaid
sequenceDiagram
  %% runtime.ts shutdown.
  autonumber
  participant P as Provider
  participant T as Telemetry
  participant B as SpanBatcher
  participant M as MetricPusher
  P->>T: shutdown()
  T->>T: unsubscribe all hooks and listeners
  par
    T->>B: stop()
  and
    T->>M: stop()
  end
  T->>T: wait at most the deadline
  T->>B: abandon()
```

1. The framework calls shutdown.
2. All hooks and listeners are removed, so no more data is collected.
3. The batcher makes a last flush.
4. At the same time the pusher makes a last push.
5. The wait is capped by the export timeout and by 5 s (`SHUTDOWN_DEADLINE_MS`).
6. Spans still queued are counted as dropped.

## 5. Types and schemas

No database. Key types:

```ts
interface FinishedSpan { traceId, spanId, parentSpanId?, name, kind, startMs, endMs, attributes, status }
interface ExportTarget { url, headers, timeoutMs }
type MetricData = counter { points[] } | histogram { boundaries, points[] }
```

Span kinds: internal 1, server 2, client 3, producer 4, consumer 5. Status: unset 0, ok 1, error 2.

## 6. State machines

```mermaid
stateDiagram-v2
  %% SpanBatcher.
  [*] --> Idle : created
  Idle --> Ticking : start()
  Ticking --> Sending : batch full or timer
  Sending --> Ticking : queue drained or export failed
  Ticking --> Stopped : stop()
  Stopped --> [*]
```

1. In `Stopped`, `add` drops and counts.

```mermaid
stateDiagram-v2
  %% A request id in the tracer's table.
  [*] --> Owned : first request starts
  Owned --> Ambiguous : second request shares the id
  Owned --> Gone : request ends
  Ambiguous --> Gone : all holders end
  Gone --> [*]
```

1. Children of an ambiguous id are dropped and counted.

## 7. Errors

| Code | HTTP | When |
|---|---|---|
| `observability_invalid_config` | 500 (boot) | unknown or wrong config setting |
| `observability_method_not_allowed` | 405 | admitted caller with a method other than GET or HEAD |

Problem body: `{ type: 'about:blank', title, status, code, hint }`. A refused caller gets the app's 404. Export failures are not errors, only warnings: `observability: export failed` with `signal`, `collector` (origin only), `reason`, `hint`.

## 8. Configuration resolution

1. The config file wins over the general environment variables for `serviceName` and `endpoint`.
2. A per-signal endpoint variable wins over `endpoint`.
3. Timeout: per-signal OTLP, then general OTLP, then the `OTEL_BSP_*` / `OTEL_METRIC_*` fallback, then 10000.
4. `OTEL_BSP_MAX_EXPORT_BATCH_SIZE` above the queue size is lowered to it.
5. `acceptTraceparent` unset follows the trusted-proxy setting.
6. `OTEL_TRACES_SAMPLER_ARG` is read only for `*traceidratio` kinds.

## 9. Extension points

| Point | Use |
|---|---|
| `ObservabilityMetricsGateToken` | grant endpoint access to signed-in operators |
| `permissionGate({ permission })` | require another permission |
| `TelemetryToken` | `flush()` in scripts or tests, read `registry` to add instruments |
| `config.headers`, `redact`, `ignorePaths`, `record` | tune what is collected |

## 10. Tests

| Area | File |
|---|---|
| access and token | `access.test.ts` |
| env and config | `settings.test.ts` (with `fast-check`) |
| exporter, batcher, pusher | `exporter.test.ts` with a local collector stub |
| metrics, cardinality | `metrics.test.ts` |
| tracer, traceparent | `tracer.test.ts`, `traceparent.test.ts` (fuzzed) |
| span attributes | `spans.test.ts` |
| runtime, provider, attack cases | `runtime.test.ts`, `provider.test.ts`, `hardening.test.ts` |
| installer, types | `installer.test.ts`, `types.test-d.ts` |

## 11. Limits and open items

- No OTLP logs, outgoing spans, cache or mail spans, job-to-request links, protobuf or gRPC.
- Requests answered before the `http.onRequest` hooks run have no span.
- The W3C trace id here differs from the framework's `RequestContext.traceId`, which is the request id.
- `QueryEvent` has no start time or connection name.
- The redaction patterns are a copy (not exported by the framework).
- `PACKAGE_VERSION` in `settings.ts` lags the released version.
- Telemetry is lossy by design: it drops instead of blocking.

# Logging

[Install the CLI](/docs/cli) and start examples with `gbl run`. Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

Framework events and business calls to `gbl.Info` / `gbl.Warn` / `gbl.Error` / `gbl.Print` share one Logger. The default is a development-oriented stderr console sink. Production formats, files, rotation, and alerting belong to your adapter. Emergency diagnostics for a custom Logger panic bypass that sink.

For structured logs, access records, redaction and rotating files, see [Zap and Lumberjack](/docs/zap). That guide covers early events and the startup banner when Nacos supplies the configuration.

To keep `gbl.Info` calls while adding Zap and file rotation, follow [Zap setup](/docs/zap) for `github.com/gblgo/contrib/logging/zap`. The built-in console and custom Logger below need only the core.

## The actual Logger interface

Interface declaration, an API fragment:

```go
type Logger interface {
    Info(msg string, keysAndValues ...any)
    Warn(msg string, keysAndValues ...any)
    Error(msg string, keysAndValues ...any)
    Print(msg string, keysAndValues ...any)
}
```

Implement all four methods. Arguments after `msg` are alternating key/value pairs. `Print` emits preformatted text without a timestamp or level. The startup banner uses `Print`; there is no separate `BannerLogger` interface. `INFO`, `WARN`, and `ERROR` are default output labels, not level arguments passed to `Print`.

| Package function | Purpose |
|---|---|
| `gbl.Info` | Routine events |
| `gbl.Warn` | Recoverable conditions requiring attention |
| `gbl.Error` | Error events; calling it does not itself exit the process |
| `gbl.Print` | Preformatted text, including multiline output, without a default timestamp or level |

## SetLogger is single-use

API signature: `func SetLogger(l Logger)`.

- Install once during serial initialization, before concurrent logging begins and before `Run`.
- Both `nil` and typed-nil pointers held in an interface are rejected, not ignored.
- The slot is claimed before validation; an invalid first call prevents replacement.
- Repeated calls and calls after `Run` claims the engine log an error and panic.
- Requests, SSE heartbeats/callbacks, and application goroutines may call methods concurrently. **GBL does not serialize your custom implementation.**
- Methods must return promptly and must not call back into `gbl.Info` / `Warn` / `Error` / `Print`, which would recurse.

## Default console behavior

```text
2026/12/01 10:00:00 INFO user loaded id=42
2026/12/01 10:00:01 WARN retry attempt=2
```

- A private `log.Logger` writes to **stderr**, using standard date/time followed by `LEVEL msg key=value`.
- Level records escape newlines, carriage returns, tabs, backslashes, and control bytes. String fields that could forge additional fields are quoted. A dangling final argument is retained.
- `Print` does not prefix or apply that single-line escaping to `msg`: it emits preformatted text. Do not treat untrusted terminal text as safe.
- Level coloring is available on real terminals, but disabled for non-terminals, `TERM=dumb`, nonempty `NO_COLOR`, or failed Windows VT setup.
- Color environment variables are read when the default Logger is created at package initialization. Setting `NO_COLOR` / `TERM` from `main` is too late to change it.
- Application `log.SetOutput` / `log.SetFlags` cannot alter the framework's private logger. GBL does not capture your `log.Println` output.

## Complete example: slog events and a raw banner

This standard-library adapter is runnable. Both `log.Logger` and `slog.Logger` support concurrent use.

```go
package main

import (
    "log"
    "log/slog"
    "os"

    "github.com/gblgo/gbl"
)

type appLogger struct {
    events *slog.Logger
    raw    *log.Logger
}

func (l appLogger) Info(msg string, kv ...any)  { l.events.Info(msg, kv...) }
func (l appLogger) Warn(msg string, kv ...any)  { l.events.Warn(msg, kv...) }
func (l appLogger) Error(msg string, kv ...any) { l.events.Error(msg, kv...) }
func (l appLogger) Print(msg string, kv ...any) {
    l.raw.Print(append([]any{msg}, kv...)...)
}

func main() {
    gbl.SetLogger(appLogger{
        events: slog.New(slog.NewJSONHandler(os.Stderr, nil)),
        raw:    log.New(os.Stderr, "", 0),
    })
    gbl.Run()
}

// @Get("/health")
func health() string {
    gbl.Info("health checked", "component", "api")
    return "ok"
}
```

This intentionally mixes JSON events and raw banner text on stderr. If your collector requires every line to be JSON, encode the entire banner as an event in your adapter's `Print`. That is an application formatting choice, not a GBL requirement.

### File output: replace the initialization fragment in main

This replacement initialization fragment belongs inside main. Reuse the imports, `appLogger` and package-level route function above, then still call `Run`:

```go
f, err := os.OpenFile("app.log", os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o640)
if err != nil {
    log.Fatal(err)
}
defer f.Close()
gbl.SetLogger(appLogger{
    events: slog.New(slog.NewJSONHandler(f, nil)),
    raw:    log.New(f, "", 0),
})
```

This is not kernel file logging. Paths are working-directory-relative; permissions, closing, rotation, disk failures, and retention are yours. Do not execute both `SetLogger` examples together.

## Startup banner and self-tests

Normal startup order: publish listener/server → `Print` banner → custom Logger probes → readiness `Info` → `Serve`.

| Output | Meaning |
|---|---|
| Banner `version` | GBL version from embedded build info; a versioned replacement supplies its version, an unversioned local replacement yields `(devel)` |
| Banner `listening` | Actual bound port; wildcard addresses display as localhost, which does not mean loopback-only binding |
| Banner `tls` / `routes` | TLS state and reachable method/path registration count |
| Probe WARN / ERROR | Only for a Logger installed with `SetLogger`; each message explicitly states it is a test, not a real warning or failure |
| Readiness Info | `started successfully, ready to accept requests`, emitted before entering Serve |

A custom Logger normally receives one WARN and one ERROR self-test per startup. Alerting should recognize these explicit test messages. The default Logger is not probed. If shutdown has started, subsequent startup output is skipped.

## Custom Logger panic: fatal diagnostics

A panic in any custom method is not an ordinary business error:

1. GBL bypasses the broken Logger and attempts a diagnostic containing UTC time, stage (`info` / `warn` / `error` / `print`), safe panic type/scalar value, and stack.
2. It creates a fresh exclusive `gbl-logger-errors.log.*` file beside the executable; on failure it tries the system temporary directory and reports the location on stderr.
3. If both file locations fail, it attempts stderr output. Concurrent failures wait for the first diagnostic attempt.
4. The process exits with status **1**, **without running pending defers**.

Thus “default business logs go to the console” does not mean “the kernel never writes a file.” Read-only images should allow a temporary directory or collect stderr; successful emergency file creation is not guaranteed.

## Requests, SSE, and access logs

Recovered ordinary request panics, binding/validation errors, and SSE startup, write, Flush, and callback failures use the same Logger. Exact `http.ErrAbortHandler` re-panics to net/http to abort, bypassing framework logging and PanicProcessor. Wrapped or same-text errors are not that sentinel. After response commitment, failures generally can only be logged, not rewritten. See [Errors](/docs/errors) and [SSE](/docs/sse).

Core applications can register their own access middleware. Skip this fragment if `gbl.logging.access-log.enabled` is already on to avoid duplicate records. Place it inside `main` and import `time`.

```go
gbl.Use(func(c *gbl.Context) {
    start := time.Now()
    defer func() {
        gbl.Info("access", "path", c.Path(), "status", c.StatusCode(),
            "size", c.Size(), "cost", time.Since(start))
    }()
    c.Next()
})
```

A defer covers chain unwinding, but can run before outer panic rendering, so it does not guarantee observing the final 500. `Size` is the logical response size: staged body length or bytes already written. HEAD can report a logical size without sending a body. It is not a network-byte meter. Register this middleware before `SetCompress` to observe the post-compression staged size. Requests that bypass the route chain, such as CORS preflights and some routing failures, are not logged by it; use a proxy or another external layer for complete traffic observation.

Related: [Lifecycle](/docs/lifecycle), [Compression](/docs/compression), and [Deployment](/docs/deployment).

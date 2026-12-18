# Lifecycle

Start examples with `go run github.com/gblgo/gbl/cmd/gbl run` (`gbl run` after init). Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

GBL exposes one package-level engine. Annotations on ordinary package functions declare routes; the CLI generates their table and parameter names at build time. In main, assemble configuration, global middleware and the panic processor serially, then call `gbl.Run()`, which blocks until the server stops. An engine serves only once: it cannot restart after shutdown, and there is no public `New` / `Reset` multi-instance API.

## The single-use Run sequence

Run atomically claims its slot before doing startup work. Concurrent or subsequent calls log an error and panic, even if the first startup failed.

| Order | Work |
|---|---|
| 1 | Claim Run; all assembly APIs become frozen |
| 2 | Require the CLI-generated route table; read defaults or the complete SetConfig snapshot and load TLS certificate/key if enabled |
| 3 | Validate the CLI-generated table and parameter names, build binding plans/routing trees, fix global middleware chains |
| 4 | Listen on `":" + Port`; construct http.Server with configured timeouts and the outer CORS wrapper if enabled |
| 5 | Install signal handling; publish server/listener and release Shutdown calls waiting during startup |
| 6 | Logger.Print banner, custom Logger Warn/Error probes, then readiness Info |
| 7 | Block in Serve / ServeTLS; expected ErrServerClosed from Shutdown is not a crash |

Step 6 checks shutdown state between Logger calls. An early shutdown can skip subsequent readiness output and Serve. Publication precedes application logging: even if a custom Logger blocks, Shutdown can close a bound listener that has not entered Serve.

## Freezing begins when Run is called

It does not wait for Serve to begin or Run to return.

| Assembly input | Rule |
|---|---|
| Annotated routes and package `@Group` prefixes | The CLI generates the route table at build time; Run requires it even when empty |
| `Use` | Append global route middleware in main before Run; it does not parse annotations |
| `SetConfig` / `SetLogger` / `SetCorsConfig` / `SetCompress` | Each at most once, before Run |
| Three size setters, `RegisterPanicProcessor` | Before Run; each size setter at most once |

`Use` accepts global middleware injected through ordinary code, not annotations. Inject the panic processor with `RegisterPanicProcessor` in main too. There is no group middleware or `@GroupUse`. Put a package prefix before the package declaration in one active non-test file; it does not inherit into subpackages:

```go
// @Group("/v1")
package main
```

For example, `@Get("/health")` then serves `/v1/health`. Place annotations directly above ordinary, non-generic package functions, not methods, main or init, and not inside functions or on initialization declarations. Paths and prefixes need a nonempty segment; `/` alone is unsupported.

The CLI compiles routes and parameter names into the generated table, without runtime source fallback or parameter-name recovery. Production builds support `-trimpath` and `-ldflags="-s -w"`; the binary needs no source, CLI or DWARF at runtime.

Assembly-order violations log `assembly rejected` and panic. Startup/configuration/registration failures normally log `startup aborted` and panic. A custom Logger panic instead attempts independent diagnostics and exits; recover and pending defers cannot be relied on. See [Logging](/docs/logging).

## The banner is not a health check

The banner contains `version`, `listening`, `tls`, and `routes`, delivered as a block to `Logger.Print`. The following readiness message is `started successfully, ready to accept requests`.

- Version comes from embedded build information. Unversioned local replacements usually yield `(devel)`; versioned replacements use their version.
- Wildcard listener addresses display as localhost, not a loopback-only binding. `Port="0"` displays the allocated port.
- Route counts include reachable static-map and dynamic-tree method/path pairs; one function on multiple methods counts separately.
- Custom Logger WARN / ERROR self-tests are not business failures and should not trigger false alerts.
- Readiness Info is emitted before Serve. Use an actual HTTP health check instead of relying solely on logs.

## Shutdown(ctx)

API signature:

```go
func Shutdown(ctx context.Context) error
```

Shutdown sequence: **mark shutdown → cancel SSE streams → close listener → drain in-flight HTTP requests → close tracked Hijack connections after success**.

| Situation | Result |
|---|---|
| Before Run is called | Returns `http.ErrServerClosed`; does not consume or block a later Run |
| During route generation/listening | Waits for publication or startup failure, bounded by ctx |
| Listener bound, before Serve | Closes the startup listener and prevents later serving |
| Serving | Closes listener and waits for active requests until ctx expires |
| Attempt times out / is canceled | Returns an error without force-closing remaining active connections; Shutdown can be retried |
| Shutdown already succeeded | Later calls return nil |
| Concurrent callers | Drain attempts are serialized; waiting for ownership is also context-bounded |

SSE cancellation occurs when draining actually begins, not immediately upon every call entering Shutdown. SSE handlers should observe `Done()` and return. Tracked Hijack connections close after successful shutdown; application-closed connections leave tracking.

Run waits for an in-progress shutdown attempt before returning. If an explicit attempt times out, Run can also return, without continuing to manage unfinished connections. Your application owns retry/forced-exit policy and must keep the main goroutine alive for it.

Do not synchronously call Shutdown inside an active handler that shutdown must wait for. Trigger it from another goroutine or a process-control hook.

### Complete example: explicit shutdown after 30 seconds

This is a finite demonstration. Replace the timer with a service-control event in production.

```go
package main

import (
    "context"
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    defer scheduleShutdown(30 * time.Second)()
    gbl.Run()
}

func scheduleShutdown(after time.Duration) func() {
    finished := make(chan struct{})
    timer := time.NewTimer(after)
    go func() {
        select {
        case <-finished:
            return
        case <-timer.C:
        }
        ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
        defer cancel()
        if err := gbl.Shutdown(ctx); err != nil {
            gbl.Warn("shutdown did not finish", "error", err)
        }
    }()
    return func() {
        timer.Stop()
        close(finished)
    }
}

// @Get("/health")
func health() string { return "ok" }
```

Start with `go run github.com/gblgo/gbl/cmd/gbl run` and verify from another terminal with `curl http://localhost:9801/health`, or `curl.exe` in Windows PowerShell. Applications that retry after timeout need additional main-goroutine coordination; this demonstration does not guarantee all requests finish.

## Signals and Windows

Run watches `SIGINT` / `SIGTERM` with a fixed **5-second** graceful window. On failure it logs WARN, calls `http.Server.Close`, and closes tracked Hijack connections.

| Path | After timeout |
|---|---|
| Explicit `Shutdown(ctx)` | Return an error and preserve unfinished connections for retry |
| Run signal path | Log and force-close remaining connections |

Windows typically delivers SIGINT from Ctrl+C, not equivalent SIGTERM delivery. Windows services should invoke Shutdown from their service-control handler rather than assuming Unix signal behavior.

In containers, run the **built application binary** as the directly signal-controlled main process, using exec-form startup. Give the orchestrator more than five seconds plus application cleanup margin. Do not treat development GBL CLI wrappers as a production signal-forwarding guarantee.

## Startup failures and testing boundaries

Busy ports, invalid TLS material, duplicate routes, invalid CORS/compression policies, and missing or invalid generated route/parameter metadata abort startup. Failure also releases Shutdown calls waiting for publication. Without a published server to drain, Shutdown returns `http.ErrServerClosed`.

There is no exported engine object to pass directly to `httptest.NewServer`. Unit-test ordinary business functions in isolation; run application-level HTTP tests against a separate server process. Use the [CLI](/docs/cli) for tests and builds to regenerate the annotated route table; plain Go commands do not scan annotations:

```sh
go run github.com/gblgo/gbl/cmd/gbl test ./...
go run github.com/gblgo/gbl/cmd/gbl build -trimpath -ldflags="-s -w" -o app .
```

After init, the shortcuts are `gbl test ./...` and `gbl build -trimpath -ldflags="-s -w" -o app .`. Build/test package targets such as `.` or `./...`, not file targets such as `main.go`. Deploy the generated binary, using `-o app.exe` on Windows.

Related: [Configuration](/docs/configuration), [Logging](/docs/logging), [SSE](/docs/sse), [ResponseWriter](/docs/response-writer), and [Deployment](/docs/deployment).

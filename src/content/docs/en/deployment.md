# Deployment & Builds

All application routes are registered at build time through annotations and the GBL CLI. Deploy the standalone binary directly. It needs no application source, GBL CLI, or DWARF; `-trimpath` and symbol/debug stripping are supported.

## Build through the CLI

[Install the standalone CLI](/docs/cli) in the build environment. Use Go **1.27+**, an existing `go.mod`, a buildable main package, and a dependency on `github.com/gblgo/gbl`. Run from the application's main package directory with package target `.`:

```bash
gbl build -trimpath -ldflags="-s -w" -o app .
```

Run `./app` on Unix. On Windows, build with `-o app.exe` and use `./app.exe` or PowerShell's `.\app.exe`.

Do not use named-file targets such as `main.go`; the diagnostic is:

```text
named Go file "main.go" would omit generated routes; use a package target such as . or ./...
```

The CLI generates `RegisterRoutes([]Route{...})` with method, path, handler, and parameter names through an overlay. Source stays outside the checkout without application Go-file edits. `RegisterRoutes` / `Route` are a generated protocol, not a manual workflow. `Run()` requires the table even without routes. Plain `go run .` lacks it and fails at startup; plain `go build` / `go test` do not scan annotations.

| Build setting | Current behavior |
|---|---|
| `-trimpath` | Supported; names come from the compiled table |
| `-ldflags="-s -w"` | Supported; binding needs neither symbol tables nor DWARF |
| GBL CLI overlay | Build input only; the artifact needs no overlay or generated source |
| Custom `-overlay` / `-C` | Rejected by CLI; run from main's directory without conflicting inputs |

There is no runtime source scanning, source fallback, or PC validation. Development and production use the same annotation-generation workflow. Still verify **the final artifact's** startup, routes, and shutdown before deployment.

## Parameter names and request structs

Scalar business arguments, multiple JSON business arguments, and file arguments need usable names supplied by the CLI from ordinary declarations. A lone self-describing struct uses field binding names. This is not a workaround for stripping and does not relax signature rules.

```go
package main

import (
    "fmt"

    "github.com/gblgo/gbl"
)

type SearchQuery struct {
    Keyword string
    Limit   int
}

func main() {
    gbl.Run()
}

// @Get("/search")
func search(q SearchQuery) string {
    return fmt.Sprintf("keyword=%s limit=%d", q.Keyword, q.Limit)
}
```

Build with the CLI command above, then request `/search?keyword=gbl&limit=5`. Only ordinary package functions may be route handlers; export handlers outside main. Main/init/methods/generics cannot carry route annotations. See [Handlers](/docs/handlers).

## Test and binary coverage

```bash
gbl test -coverprofile=coverage.out ./...
go tool cover -func=coverage.out
```

Test registration is injected through `_test.go`, outside production profiles. Instrumented build/run uses covertool to exclude generated registration while retaining the original `-toolexec` and application instrumentation.

Binary coverage workflow in Bash; the coverage directory must exist:

```bash
gbl build -cover -o app .
mkdir -p coverage-data
GOCOVERDIR="$PWD/coverage-data" ./app
```

Exercise endpoints from another terminal, then **stop gracefully** with Ctrl+C or `Shutdown`, not a forced kill. After the process exits:

```bash
go tool covdata textfmt -i=coverage-data -o=coverage.out
go tool cover -func=coverage.out
```

On Windows, use `app.exe` and set `GOCOVERDIR` with your shell's syntax. Generated registration is not production coverage. See [CLI](/docs/cli) for more test/run details.

## TLS and runtime configuration

Configuration fragment inside main, requiring `time`; do not execute it alongside another SetConfig call:

```go
gbl.SetConfig(&gbl.Config{
    Port:              "8443",
    CertFile:          "/etc/tls/server.crt",
    KeyFile:           "/etc/tls/server.key",
    ReadTimeout:       10 * time.Second,
    ReadHeaderTimeout: 5 * time.Second,
    WriteTimeout:      10 * time.Second,
    IdleTimeout:       time.Minute,
})
```

Certificate/key paths must both be present or absent; supplying only one is invalid. Relative paths use the working directory. Materials load at startup without automatic reload. Plan permissions, working directory, and restart policy for mounted certificates.

`SetConfig` replaces everything: supplying only `Port` zeros all timeouts rather than retaining defaults. The application parses environment variables, ConfigMaps, or files, validates them, and calls once; no automatic port-environment reading occurs. `gbl.Use` and `RegisterPanicProcessor` also remain code-injected in main. See [Configuration](/docs/configuration).

## Multi-stage container example

Pin CLI `v0.2.1` in the build stage for reproducible builds with [Contrib RocketMQ](/docs/rocketmq) consumers. Run `go mod tidy` and `go mod verify` in the application module. Review and commit `go.mod` and `go.sum`. Remove local replacements that point outside the image.

For an application with main at the module root that can disable cgo, first declare a real health endpoint with `@Get("/health")`:

```dockerfile
FROM golang:1.27 AS build
WORKDIR /src
COPY . .
RUN go install github.com/gblgo/cli/cmd/gbl@v0.2.1
RUN CGO_ENABLED=0 /go/bin/gbl build -trimpath -ldflags="-s -w" -o /out/app .

FROM scratch
COPY --from=build /out/app /app
EXPOSE 9801
ENTRYPOINT ["/app"]
```

The runtime image only needs the final binary, not source, CLI, overlay, or DWARF. `scratch` is not universal: HTTPS clients, time zones, cgo libraries, file logging, and temporary files need appropriate CA/data/libraries/writable mounts or a suitable minimal image. This bare image also cannot guarantee writable emergency Logger diagnostics.

## Production checklist

| Concern | Verify |
|---|---|
| Port | Default 9801 or SetConfig.Port matches container, Service, and proxy; default wildcard binding is unchanged by the banner's localhost display |
| Health | Use an actual declared HTTP endpoint, not only startup logs |
| Signals | Run the binary in exec form; Unix SIGINT / SIGTERM use five seconds, so orchestration needs more plus cleanup margin |
| Windows services | Invoke Shutdown from service-control hooks, not SIGTERM |
| Long connections | SSE cancels when draining starts; Hijack closes after successful shutdown; explicit timeouts require application retry/forced-exit policy |
| Logs | Collect stderr; recognize custom Logger startup WARN / ERROR probes as tests |
| Emergency diagnostics | Custom Logger panic attempts executable-directory or system-temp files, then stderr, and exits with status 1 |
| Sizes and proxy | Align total-body/per-file caps, proxy caps, and upload-memory thresholds |
| CORS / gzip | CORS is not authorization; compression only transforms eligible staged responses, not SSE |
| Artifact validation | Verify final-binary startup, routes, TLS, binding, and shutdown; CLI registration generation is build-time only |

Related: [Lifecycle](/docs/lifecycle), [Logging](/docs/logging), [CORS](/docs/cors), [Compression](/docs/compression), and [CLI](/docs/cli).

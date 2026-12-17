# Deployment & Builds

Keep DWARF in production builds and run the resulting standalone binary. Manual and annotated routes use different build entry points, but neither needs the CLI, generator, or source at runtime.

## Choose the correct build entry point

Use Go **1.27 or later** and a suitable `github.com/gblgo/gbl` module dependency.

| Registration style | Build with | Why |
|---|---|---|
| Only manual `gbl.Get` / `Post` / group calls | Ordinary `go build` | No annotation discovery needed |
| Includes `@Get` and other annotations | GBL CLI `build` | Plain go build does not turn comments into registrations |
| Both styles | GBL CLI `build` | Manual calls still work; CLI adds annotated registrations |

These are **independent alternatives**, run from the application's main package directory using package target `.`, not individual `main.go` files:

```bash
# Manual routes only
go build -trimpath -ldflags="-s=false -w=false" -o app .

# Annotated routes, without installing a shortcut
go run github.com/gblgo/gbl/cmd/gbl build -trimpath -ldflags="-s=false -w=false" -o app .
```

`-s=false -w=false` explicitly retains symbols and DWARF. Also inspect CI `GOFLAGS` for additional debug-stripping settings. On Windows, use output name `app.exe` and start it with `./app.exe` or PowerShell's `.\app.exe`; on Unix use `./app`.

The CLI generates temporary Go source and an overlay outside your project. They participate in the build without editing application `.go` files. The binary already contains route registrations and does not scan annotations again at runtime. See [CLI](/docs/cli) and [Annotations](/docs/annotations).

## Parameter-name recovery: DWARF first

Go reflection preserves parameter types, not parameter names. GBL checks each handler's executable metadata at startup, **preferring usable DWARF**, then considering restricted local-source fallback if names are missing.

| Source | Rules |
|---|---|
| Executable DWARF | Preferred; conflicting entries or input-count mismatches are not overwritten by source guesses |
| Local source | Only go test and recognized go run executable layouts; requires the handler's absolute `.go` path and a uniquely matching signature |
| Ordinary deployed go build binary | Having source nearby does not enable fallback; retain DWARF |

Fallback also rejects overly recent files, files changed during parsing, ambiguous source positions, and mismatched signatures. Do not edit handler source between compilation and startup. This is not “AST first, DWARF second,” nor a universal source scanner for arbitrary build tools.

### trimpath, stripping, and overlays

| Build setting | Effect |
|---|---|
| `-trimpath` | Does not itself strip DWARF; DWARF remains usable, but absolute-source-path fallback is unavailable |
| `-ldflags=-w` | Disables DWARF |
| `-ldflags=-s` | Omits symbol/debug information, normally also removing DWARF |
| Active `-overlay` in `GOFLAGS` | Disk files may differ from compiler inputs; local fallback rejects this while DWARF still takes precedence |
| Command-line overlay | Runtime cannot reliably verify disk source matches the build overlay; retain DWARF |
| GBL CLI overlay | Also retain DWARF, especially with trimpath or debugger workflows |

A successful local go run does not prove a sourceless deployment will work. Start and inspect **the final artifact** in an isolated deployment environment. Do not blindly copy `-s -w` size-reduction templates.

## Which bindings require names?

| Handler inputs | Name dependency |
|---|---|
| Ordinary business parameters such as `func(id string)` | Name-based path / query binding requires parameter names |
| Multiple JSON business parameters | Top-level members are split by parameter name |
| One `struct` / `*struct` business parameter | Field names come from reflection; whole-body JSON normally does not require the variable name |
| Only Context / ResponseWriter / SSEWriter collaborators | Injection does not use business names; raw `*http.Request` is unsupported |

A single struct reduces **binding-name** dependency, not all constraints on stripped builds or handler forms. Handler identity is still validated. Runtime-name collisions with method-expression identities may require DWARF's first-input type identity to distinguish them.

### Complete self-describing request example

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

func search(q SearchQuery) string {
    return fmt.Sprintf("keyword=%s limit=%d", q.Keyword, q.Limit)
}

func main() {
    gbl.Get("/search", search)
    gbl.Run()
}
```

This program can use ordinary go build; retaining DWARF is still recommended. If stripping is mandatory, validate all actual handler identities and binding paths at startup instead of assuming conversion to structs completes the migration. See [Handlers](/docs/handlers).

## TLS and runtime configuration

Configuration fragment inside `main`, requiring a `time` import. Do not execute it alongside another SetConfig call:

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

Certificate/key paths must both be nonempty or both empty. Supplying only one is invalid. Relative paths use the working directory. Materials are loaded at startup, without automatic reload. Plan permissions, working directory, and restart policy for mounted certificates.

SetConfig replaces everything: supplying only Port zeros all timeouts rather than retaining defaults. Your application resolves environment variables, ConfigMaps, or files, validates them, and calls SetConfig once. The kernel does not automatically read a port environment variable. See [Configuration](/docs/configuration).

## Multi-stage container example

This Dockerfile assumes an **annotated application whose main package is the module root and which can disable cgo**. Register `/health` manually or with an annotation in the application first.

```dockerfile
FROM golang:1.27 AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go run github.com/gblgo/gbl/cmd/gbl build -trimpath -ldflags="-s=false -w=false" -o /out/app .

FROM scratch
COPY --from=build /out/app /app
EXPOSE 9801
ENTRYPOINT ["/app"]
```

For manual-only routes, replace RUN with `CGO_ENABLED=0 go build -trimpath -ldflags="-s=false -w=false" -o /out/app .`. Both run the final binary directly; source and overlay need not enter the runtime image.

`scratch` is not universal: HTTPS clients, time zones, cgo libraries, file logging, or temporary files require appropriate CA/data/libraries/writable mounts, or a suitable minimal runtime image. This bare image also cannot guarantee writable emergency Logger diagnostic files.

## Production checklist

| Concern | Verify |
|---|---|
| Port | Default 9801 or SetConfig.Port matches container, Service, and proxy; default wildcard binding is not changed by the banner displaying localhost |
| Health | Use an actual registered HTTP endpoint, not only startup logs |
| Signals | Run the binary directly in exec form; Unix SIGINT / SIGTERM use five seconds, so the orchestrator must allow more plus cleanup margin |
| Windows services | Invoke Shutdown from service-control hooks rather than relying on SIGTERM |
| Long connections | SSE is canceled when draining begins; Hijack closes after successful shutdown; explicit timeouts require application retry/forced-exit policy |
| Logs | Collect default **stderr**; recognize custom Logger startup WARN / ERROR probes as tests |
| Emergency diagnostics | A custom Logger panic attempts executable-directory or system-temp files, then stderr, and exits with status 1 |
| Sizes and proxy | Align total-body/per-file caps, proxy limits, and multipart memory thresholds |
| CORS / gzip | CORS is not authorization; compression only transforms eligible staged responses, not SSE streams |
| Artifact validation | Test final-binary startup, routes, TLS, binding, and shutdown; CLI annotation registration happens at build time only |

Related: [Lifecycle](/docs/lifecycle), [Logging](/docs/logging), [CORS](/docs/cors), [Compression](/docs/compression), and [CLI](/docs/cli).

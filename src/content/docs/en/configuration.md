# Configuration

[Install the CLI](/docs/cli) and start examples with `gbl run`. Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

With GBL core alone, the server uses its defaults or the complete configuration passed to `gbl.SetConfig` before startup. Use Boot for YAML, environment variables or remote configuration.

## Add to your project

Use Go 1.27+ and [GBL CLI v0.2.1](/docs/cli). Run these commands beside your application’s `go.mod`. For a new project, [initialize the module](/docs/dependencies) first.

For YAML add `_ "github.com/gblgo/gbl/boot"` to the entry point. An adapter importing Boot already handles this. For `gbl.SetConfig` alone, use only the first command.

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/gbl/boot@v0.2.0
```

Save the imports and configuration, run `go mod tidy` and `go mod verify`, then use `gbl run .` from the entry directory.

## Using application.yaml

Add a blank import of `github.com/gblgo/gbl/boot` and keep `func main() { gbl.Run() }`. Adapters that use Boot typically import it transitively. Adding YAML alone cannot register Go components.

Create `application.yaml` in the process working directory. The following configuration selects a development profile.

```yaml
gbl:
  profiles:
    active: dev
  server:
    port: 9821
    read-timeout: 5s
```

Boot applies the base file, `application-dev.yaml`, optional [remote configuration](/docs/nacos), environment variables and finally `--gbl.path=value` arguments in increasing priority. Mappings merge recursively. Lists and scalars replace previous values. Set `GBL_SERVER_PORT=9822` to override the file's port.

Select the profile with `gbl.profiles.active`, `GBL_PROFILES_ACTIVE` or `--gbl.profiles.active=dev` in increasing priority. Profile files cannot select another profile. An explicit `gbl.SetConfig` takes precedence for the entire server configuration. See [IDE completion](/docs/ide) and [switching storage providers](/docs/storage).

## SetConfig: replacement, not merging

API signature:

```go
func SetConfig(cfg *Config)
```

- Call it only once, before the first `Run` call claims the engine.
- **The first call claims its slot before validation.** An invalid call consumes the slot even if you recover the panic; a second call cannot repair it.
- `nil` is an error, not a no-op. Invalid configuration, repeated calls, and calls after freezing log an error and panic; a panic inside a custom Logger has a separate fatal path.
- The engine owns a private struct copy. Later changes to your object do not change the server.
- The entire snapshot is replaced. Omitted timeout fields do not inherit GBL's defaults.

Independent configuration fragment, inside `main`:

```go
gbl.SetConfig(&gbl.Config{Port: "8080"})
```

This does not merely change the default port: all four timeout fields are zero, with the semantics below.

## Fields, defaults, and zero values

“Framework default” means you never call `SetConfig`.

| Field | Framework default | Zero value / constraint in a replacement |
|---|---|---|
| `Port` | `"9801"` | Required; 1–5 ASCII digits representing 0–65535, without a colon; `"0"` asks the OS for a free port |
| `CertFile` | Empty | Both certificate and key empty means HTTP; both nonempty means TLS |
| `KeyFile` | Empty | Supplying only the certificate or only the key is an error |
| `ReadTimeout` | `10s` | Zero disables the entire-request read timeout, including the body |
| `ReadHeaderTimeout` | `5s` | Zero inherits `ReadTimeout`, not GBL's 5-second default |
| `WriteTimeout` | `10s` | Zero disables ordinary HTTP server write timeouts; SSE has its own per-frame fallback |
| `IdleTimeout` | `60s` | Zero inherits `ReadTimeout`, not GBL's 60-second default |

Timeouts are `time.Duration` values; negative values are invalid. `":8080"`, `"http"`, `" 8080"`, `"65536"`, `"123456"`, and non-ASCII digits are invalid ports.

### SSE write deadlines

SSE does not treat `WriteTimeout` as the total stream lifetime: it renews the deadline before each frame. With a zero setting, each frame uses a dedicated **30-second** default, rather than an unlimited write. See [Server-Sent Events](/docs/sse).

## Complete example: change the port, explicitly retain default timeouts

Save as `main.go` in a Go module depending on `github.com/gblgo/gbl`, then start with `gbl run`.

```go
package main

import (
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.SetConfig(&gbl.Config{
        Port:              "8080",
        ReadTimeout:       10 * time.Second,
        ReadHeaderTimeout: 5 * time.Second,
        WriteTimeout:      10 * time.Second,
        IdleTimeout:       time.Minute,
    })
    gbl.Run()
}

// @Get("/health")
func health() string { return "ok" }
```

Verify:

```bash
curl -i http://localhost:8080/health
```

On Windows PowerShell, use `curl.exe` to avoid the legacy `curl` alias changing argument behavior.

## TLS and file paths

This is a separate complete example. Provide a valid certificate and its matching private key before running it.

```go
package main

import (
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.SetConfig(&gbl.Config{
        Port:              "8443",
        CertFile:          "server.crt",
        KeyFile:           "server.key",
        ReadTimeout:       10 * time.Second,
        ReadHeaderTimeout: 5 * time.Second,
        WriteTimeout:      10 * time.Second,
        IdleTimeout:       time.Minute,
    })
    gbl.Run()
}

// @Get("/health")
func health() string { return "ok" }
```

TLS is derived from the two paths; there is no public `useTLS` switch. `SetConfig` validates the pair; `Run` loads the certificate. Missing files, invalid formats, and mismatched keys abort startup.

Relative paths resolve against the **process working directory**, not the executable directory. Use absolute paths in deployment, or resolve them from an explicit application configuration directory. Certificates are loaded at startup, not automatically hot-reloaded.

## Request and upload size policies

These are not `Config` fields. Call each setter once before `Run`. The unit is bytes; the argument type is `gbl.ByteSize`.

| API | Default | Actual meaning |
|---|---|---|
| `SetMaxBodySize` | 5 MiB | Total body hard cap for POST / PUT / PATCH, including multipart; known oversized bodies return 413 before the handler; unknown lengths are bounded during reads, and raw-reading handlers handle `http.MaxBytesError` themselves |
| `SetMaxFileSize` | 2 MiB | Aggregate multipart file-content memory threshold; excess can spill to temporary files; the effective threshold is also capped by the per-file limit; not a total-upload hard cap |
| `SetMaxUploadFileSize` | 1 MiB | Hard cap per filename-bearing part in framework-parsed multipart; oversized files return 413; not a raw-stream upload limit or a separate non-file-field limit |

Configuration fragment inside `main`, one call per setter:

```go
gbl.SetMaxBodySize(20 << 20)
gbl.SetMaxFileSize(4 << 20)
gbl.SetMaxUploadFileSize(8 << 20)
```

All three reject zero and negative sizes. An invalid first call consumes its own slot. The effective `SetMaxFileSize` file-content budget is `min(configured budget, per-file cap)`, not total request or process memory. Only known bodies of at least 64 KiB whose total cap fits both the per-file cap and effective budget stream through ReadForm and drain the tail. Others stay buffered and may scan file sizes before allowing spill. Body buffers and non-file fields consume additional memory. See [File Uploads](/docs/uploads).

## Assembly-time policy checklist

| Setting | If not installed | First nil / invalid value |
|---|---|---|
| `SetConfig` | Framework server defaults | Nil or invalid fields panic |
| `SetLogger` | Private stderr console Logger | Nil / typed-nil pointers panic |
| `SetCorsConfig` | CORS disabled | Nil is valid and keeps it disabled, but consumes the slot; invalid policies panic |
| `SetCompress` | No automatic gzip | Level must be -2 through 9; invalid levels panic |
| Three size setters | Defaults above | Must be positive, otherwise panic |

These are not dynamic runtime switches. Resolve and validate application configuration first, then assemble once, serially. Related: [Logging](/docs/logging), [CORS](/docs/cors), [Compression](/docs/compression), [Lifecycle](/docs/lifecycle), and [Deployment](/docs/deployment).

# Getting Started

Start with a runnable annotated-route application, then add query, path, JSON, and middleware handling. Every complete program uses current APIs and requires Go 1.27+.

## 1. Create an application module

In a new application directory, run:

```bash
go mod init example.com/hello
go get github.com/gblgo/gbl
```

Skip the first command if you already have `go.mod`. GBL introduces no third-party Go dependencies; your application manages its own dependencies.

## 2. Write your first service

Create `main.go`:

```go
package main

import "github.com/gblgo/gbl"

func main() {
    gbl.Run()
}

// @Get("/hello")
func hello(name string) string {
    return "Hello, " + name + "!"
}
```

Run it, then verify in another terminal:

```bash
go run github.com/gblgo/gbl/cmd/gbl run
```

```bash
curl "http://localhost:9801/hello?name=Ada"
```

The response is `Hello, Ada!`, status 200, with `text/plain; charset=utf-8`. Omitting `name` binds the string zero value and returns `Hello, !`; missing data is not automatically a required-field error.

Use `curl.exe` on Windows shells where `curl` is a PowerShell alias. Multiline commands in these docs use Bash continuation; other shells can use a single line.

The default listener is `:9801`, not a loopback-only address. Restrict access through the operating system or a reverse proxy when a service should only be locally or privately accessible.

## 3. Path, query, and JSON

Replace the first example with this complete program:

```go
package main

import (
    "fmt"
    "strings"

    "github.com/gblgo/gbl"
)

type User struct {
    Id   int
    Name string
}

func main() {
    gbl.Run()
}

// @Get("/users/:id")
func user(id int) string {
    return fmt.Sprintf("user %d", id)
}

// @Get("/search")
func search(keyword string, limit int) string {
    return fmt.Sprintf("%s (limit=%d)", keyword, limit)
}

// @Post("/users")
func createUser(u User) User {
    u.Name = strings.ToUpper(u.Name)
    return u
}
```

Stop the old process, restart with `go run github.com/gblgo/gbl/cmd/gbl run`, and verify:

```bash
curl "http://localhost:9801/users/42"
# user 42

curl "http://localhost:9801/search?keyword=gbl&limit=5"
# gbl (limit=5)

curl -X POST "http://localhost:9801/users" \
  -H "Content-Type: application/json" \
  -d '{"id":1,"name":"ada"}'
# {"Id":1,"Name":"ADA"}
```

### Four rules to remember

1. A matching path parameter takes priority over query, form, and JSON data.
2. **Automatic binding** for GET, HEAD, DELETE, and OPTIONS uses only path and query values. Only POST, PUT, and PATCH interpret a body according to Content-Type.
3. One business argument receives the whole JSON body. Multiple business arguments require a top-level object split by argument name. Injected Context, writer, and other collaborators do not count as business arguments.
4. Struct fields must be exported. Ordinary exported fields bind by default without `json` tags: only the first character of the field name is lowercased (`Name` → `name`, `Id` → `id`). Automatic GBL JSON binding matches binding names exactly; `json` tags optionally customize those names.

A request to `/users/abc` fails integer conversion with generic `400 Bad Request`; details go to the server log. `/search?limit=abc` behaves similarly. Missing JSON fields generally keep zero values. Implement [Validation](/docs/validation) for required fields and business rules.

## 4. Middleware and rejection

Replace the example with this complete program. Global middleware is still injected through code in `main()`:

```go
package main

import (
    "net/http"
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Use(func(c *gbl.Context) {
        start := time.Now()
        defer func() {
            gbl.Info("access", "method", c.Method(), "path", c.Path(),
                "status", c.StatusCode(), "elapsed", time.Since(start))
        }()
        c.Next()
    })
    gbl.Use(func(c *gbl.Context) {
        if c.Header("Authorization") == "" {
            c.AbortWithStatusString(http.StatusUnauthorized, "authorization required")
        }
        c.Next()
    })
    gbl.Run()
}

// @Get("/api/ping")
func ping() string { return "pong" }
```

This demonstrates checking that a header exists, not a complete token authenticator. Real applications must validate credentials.

`AbortWithStatusString` and `AbortWithStatusJSON` unwind the current chain through panic, skipping ordinary upstream code after `Next()`. Use `defer` for cleanup that must also run on failures. Returning or omitting `Next()` does not replace a rejection method. There is no current `c.Abort()` or `c.Aborted()` API.

Start through CLI `run`; `/api/ping` requires a nonempty Authorization header. Global middleware freezes at `Run()` and applies to all matched routes. `@Group` is only a package path prefix, with no group middleware or `@GroupUse`. See [Middleware](/docs/middleware) and [Route Groups](/docs/groups).

## 5. Optional server configuration

Without a setter, GBL uses framework defaults. To change the port, supply a full configuration snapshot and import `time`:

```go
gbl.SetConfig(&gbl.Config{
    Port:              "8080",
    ReadTimeout:       10 * time.Second,
    ReadHeaderTimeout: 5 * time.Second,
    WriteTimeout:      10 * time.Second,
    IdleTimeout:       time.Minute,
})
```

`SetConfig` **replaces** the full default configuration; it does not overlay nonzero fields. Specifying only `Port` leaves other fields zero, with standard-library zero-value/inheritance semantics. It does not retain the four framework timeout defaults. Configuration is single-use; nil, invalid ports, negative timeouts, and a lone TLS file fail.

Optional global gzip policy:

```go
gbl.SetCompress(gbl.DefaultCompression)
```

Do not use the old `Use(Compress(...))` pattern. CORS, logging, size limits, and other settings also belong before `Run()`; several setters are single-use. See [Configuration](/docs/configuration), [Compression](/docs/compression), and [API Reference](/docs/api-reference).

## 6. Tests, builds, and optional IDE integration

The CLI generates `RegisterRoutes([]Route{...})` including parameter names and injects it through a build overlay; generated source stays outside the checkout. This is a generated protocol, not a recommended handwritten API. `Run()` needs the table even without routes. Plain `go run .` lacks it and fails at startup; plain `go build` / `go test` do not scan annotations either.

```bash
go run github.com/gblgo/gbl/cmd/gbl test ./...
go run github.com/gblgo/gbl/cmd/gbl build -trimpath -ldflags="-s -w" -o app .
```

These are independent operations. Run `./app` after building; Windows uses `-o app.exe` and `./app.exe`. The binary needs no source, CLI, or DWARF. See [Annotated Routes & Scanning](/docs/annotations) and [CLI & IDE Integration](/docs/cli) for coverage, subpackage discovery, and `@Scan`.

### Optional launcher and editor setup

Create `go.mod`, save a buildable `main` package with `func main()`, and enter that package directory.

```bash
# Install or update only the per-user launcher
go run github.com/gblgo/gbl/cmd/gbl init

# Generate only the GoLand project configurations
go run github.com/gblgo/gbl/cmd/gbl init --goland

# Set up VS Code with the launcher and debug/test adapters
go run github.com/gblgo/gbl/cmd/gbl init --vscode
```

Choose the setup you need. Only `init` and `init --vscode` may update the user PATH. `init --goland` writes only to `.run/`. GoLand calls the project CLI through `go run`, so the global launcher is optional. The GBL VS Code extension manages the launcher on demand and needs no `init --vscode` step.

Once the launcher is installed, use `gbl run`, `gbl test` and `gbl build`. Rerun the application after route changes.

## Startup, shutdown, and builds

- `Run()` blocks and can claim the engine only once. A failed startup does not allow a second attempt.
- Ctrl+C initiates signal shutdown with a five-second drain window. A Windows service should call `Shutdown(ctx)` from its control handler rather than rely on SIGTERM.
- The generated table contains parameter names; `-trimpath -ldflags="-s -w"` works without runtime source fallback or PC checks.
- Conflicting paths, unnamed business arguments, unsupported handler identities, and invalid settings fail startup rather than being silently skipped.

## Common first-run failures

| Symptom | What to check |
| --- | --- |
| `go.mod file not found` | Run `go mod init` in the application directory |
| Port already in use | Stop your old process or set another port once |
| Missing generated table or unselected route | Use GBL CLI; check the main package directory, `@Scan`, and build tags |
| JSON fields stay zero | Export fields; request keys must exactly match default field binding names or names specified by optional `json` tags |
| Startup reports missing argument names | Name required business/file arguments instead of `_`, then rerun the CLI |
| Named Go file diagnostic | Use a package target such as `.` or `./...`, not `main.go` |
| Changing settings while running fails | Move assembly before `Run()`; centralize single-use setters |

## Next steps

- [Handlers & Binding](/docs/handlers): signatures, input sources, and supported results.
- [JSON Binding](/docs/json-binding): objects, arrays, null, duplicate keys, and path overrides.
- [Query & Form Binding](/docs/form-binding): field names, repeated values, and conversions.
- [Deployment & Builds](/docs/deployment): standalone binaries, containers, and build commands.

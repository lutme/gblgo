# Route Groups

`@Group` is a **package path prefix above the package declaration**, not a registration handle or nested router. Routes still use annotations such as `@Get` on ordinary functions. There is no group middleware or `@GroupUse`; inject global middleware in main through `gbl.Use`.

## One package, one prefix declaration

Place this above the package declaration in one active non-test file:

```go
// @Group("/v1")
package controller
```

Every selected route in the package shares `/v1`, including routes in other files. **Only one active non-test file per package may declare `@Group`**. Duplicates fail even with equal prefixes; do not repeat it in every file.

| Prefix | Route annotation | Final path |
| --- | --- | --- |
| `/v1` | `@Get("/users")` | `/v1/users` |
| `/v1/` | `@Post("/users/")` | `/v1/users` |
| No declaration | `@Get("/users")` | `/users` |
| `/teams/:teamID` | `@Get("/users/:id")` | `/teams/:teamID/users/:id` |

Both prefix and route need a leading `/` and at least one nonempty segment. Empty values, `/`, and slash-only paths are invalid. **Even with a prefix, `@Get("/")` cannot select the prefix itself**. Excess slashes collapse under the shared grammar. Dynamic prefix values bind by handler parameter or field name; the combined path cannot repeat names or bypass global conflicts. See [Routing](/docs/routing).

## Scanning and metadata

- Without `@Scan`, the CLI scans the entire active main package and eligible same-module non-main descendants below the application directory.
- With `@Scan`, all main files still scan; other packages contribute routes only from matching files.
- For packages contributing routes, the CLI reads `@Group` from **all active non-test files**, even when `@Scan` does not select the prefix file.
- Files excluded by build tags / GOOS / GOARCH contribute neither routes nor Group metadata; neither do `_test.go` files.
- Dependencies, nested modules, other main packages, and directories omitted by Go package selection are excluded. Directory and filename rules are strictly case-sensitive; `api/` has no special status.

For example, `controller/prefix.go` declares `@Group("/v1")` while `@Scan("*Handler.go")` selects only `controller/UserHandler.go`: its routes still use `/v1`. Scan cannot hide a second active prefix declaration to evade duplicate errors. See [Annotations & Scanning](/docs/annotations).

## No subpackage inheritance

A `/v1` prefix in `controller` does not affect `controller/admin`. The subpackage declares its own complete prefix, such as `/v1/admin`; otherwise its annotation paths remain unchanged.

Organize versions as separate Go packages: `v1` and `v2` declare `/api/v1` and `/api/v2` respectively, rather than creating two group-object chains.

## Complete example: two versions and global policies

Use a Go 1.27+ module depending on GBL, with main at the module root:

```text
main.go
v1/ping.go
v2/ping.go
```

`v1/ping.go`:

```go
// @Group("/api/v1")
package v1

// @Get("/ping")
func Ping() string { return "v1" }
```

`v2/ping.go`:

```go
// @Group("/api/v2")
package v2

// @Get("/ping")
func Ping() string { return "v2" }
```

Handlers outside main must be exported. `main.go`:

```go
package main

import (
    "net/http"
    "strings"
    "time"

    "github.com/gblgo/gbl"
)

func requireToken(c *gbl.Context) {
    if strings.HasPrefix(c.Path(), "/api/v1/") || strings.HasPrefix(c.Path(), "/api/v2/") {
        if c.Header("Authorization") != "Bearer demo-token" {
            c.AbortWithStatusString(http.StatusUnauthorized, "unauthorized")
        }
    }
    c.Next()
}

func main() {
    gbl.Use(func(c *gbl.Context) {
        start := time.Now()
        defer func() {
            gbl.Info("access", "method", c.Method(), "path", c.Path(),
                "status", c.StatusCode(), "elapsed", time.Since(start))
        }()
        c.Next()
    })
    gbl.Use(requireToken)
    gbl.Run()
}

// @Get("/health")
func health() string { return "ok" }
```

Authentication here is an **explicit application policy inside global middleware**, not group middleware. Its path check keeps `/health` public. The demo token and path checks are not a complete production authentication scheme.

```bash
go run github.com/gblgo/gbl/cmd/gbl run
```

Verify in another terminal:

```bash
curl -i "http://localhost:9801/api/v2/ping"
# 401, unauthorized

curl -H "Authorization: Bearer demo-token" "http://localhost:9801/api/v1/ping"
# v1

curl "http://localhost:9801/health"
# ok
```

Global `Use` freezes during `Run()` assembly and runs in append order. A nil-containing batch fails entirely. `RegisterPanicProcessor` also remains code-injected in main. See [Middleware](/docs/middleware) for `c.Next()`, explicit rejection, and defer semantics. Direct 404/405, automatic OPTIONS, and CORS preflight responses do not execute route middleware.

## Next

- [Middleware](/docs/middleware): global chains, Next, and rejection.
- [Routing](/docs/routing): path syntax and conflicts.
- [Server Lifecycle](/docs/lifecycle): assembly and single-use startup.

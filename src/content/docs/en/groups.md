# Route Groups

`gbl.Group(prefix)` returns a `RouteGroup` registration handle. It prefixes paths and isolates middleware by **group object**. It is neither an independent engine nor a nested router.

## Prefixes and fluent registration

```go
api := gbl.Group("/api")
api.
    Get("/ping", func() string { return "pong" }).
    Post("/ping", func() string { return "posted" }).
    Get("version", func() string { return "v1" })
```

This fragment runs before `Run()`. The paths are `/api/ping`, `/api/ping`, and `/api/version`. Each method returns the same group handle.

GBL inserts one separator between prefix and path, then applies the shared route grammar:

| Prefix | Route path | Final path |
| --- | --- | --- |
| `/api` | `/users` | `/api/users` |
| `/api/` | `users` | `/api/users` |
| `/api` | Empty string or `/` | `/api` |
| Empty string | `/users` | `/users` |
| Empty string | `/` | Startup failure: root paths cannot be registered |

Prefixes may contain dynamic segments, such as `Group("/teams/:teamID")`. A handler can bind `teamID`; names cannot repeat within the resulting combined path.

## RouteGroup interface

```go
type RouteGroup interface {
    GroupUse(...HandlerFunc) RouteGroup
    Get(string, any) RouteGroup
    Head(string, any) RouteGroup
    Post(string, any) RouteGroup
    Put(string, any) RouteGroup
    Patch(string, any) RouteGroup
    Delete(string, any) RouteGroup
    Options(string, any) RouteGroup
}
```

There is no group `Use` or `Group` method. Register middleware with `GroupUse`. Create explicit `Group("/api/v1")` and `Group("/api/v2")` handles for versioned paths. Register shared middleware functions separately with each group that needs them.

## Scope follows objects, not path strings

```go
admin := gbl.Group("/admin")
admin.GroupUse(requireUser)
admin.Get("/stats", stats)

gbl.Get("/admin/public", public)
other := gbl.Group("/admin")
other.Get("/help", help)
```

This illustrative fragment needs application-defined `requireUser`, `stats`, `public`, and `help`. Middleware on `admin` affects only `/admin/stats`:

- It does not automatically affect package-level `/admin/public`.
- It does not affect the separate group `other`, even with the same prefix.
- Global `gbl.Use` applies to all successfully matched routes.
- Direct unmatched responses, automatic OPTIONS, and CORS preflights do not execute route middleware.

Two groups still conflict if they register the same verb and structurally identical path. Different objects do not permit duplicate routes.

## Registration order: frozen together at Run

**Current `GroupUse` applies to every route in that group, including previously registered routes.** Global `Use` and group `GroupUse` both read the final middleware lists during `Run()` assembly.

```go
api := gbl.Group("/api")
api.Get("/first", func() string { return "first" })

api.GroupUse(func(c *gbl.Context) {
    gbl.Info("group request", "path", c.Path())
    c.Next()
})

api.Get("/second", func() string { return "second" })
// Both /api/first and /api/second execute the group middleware.
```

Older documentation describing registration-time snapshots or middleware affecting only later routes is no longer correct.

Middleware within a list still executes in append order. `GroupUse(a, b)` followed by `GroupUse(c)` produces `a → b → c`. A batch containing nil is rejected in full rather than partially appended.

Once `Run()` claims the engine, `Group`, `GroupUse`, and all verb registrations are forbidden, including while startup is still in progress.

## Chain order

```text
Inbound:  global middleware → group middleware → business handler
Normal return: group middleware ← global middleware
```

`c.Next()` runs the remaining chain before returning to the current middleware. `AbortWithStatusString` and `AbortWithStatusJSON` unwind through panic, skipping ordinary return-phase code while running deferred functions.

Compression is installed in the engine chain by `SetCompress`, not by `GroupUse(Compress(...))`. CORS wraps the entire engine. See [Middleware](/docs/middleware), [CORS](/docs/cors), and [Compression](/docs/compression) for ordering.

## Complete example: two versions, shared authentication

The token below is for local demonstration only. Replace it with secure credential validation in a real application:

```go
package main

import (
    "net/http"
    "time"

    "github.com/gblgo/gbl"
)

func requireToken(c *gbl.Context) {
    if c.Header("Authorization") != "Bearer demo-token" {
        c.AbortWithStatusString(http.StatusUnauthorized, "unauthorized")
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

    v1 := gbl.Group("/api/v1")
    v1.GroupUse(requireToken)
    v1.Get("/ping", func() string { return "v1" })

    v2 := gbl.Group("/api/v2")
    v2.Get("/ping", func() string { return "v2" })
    v2.GroupUse(requireToken)

    gbl.Get("/health", func() string { return "ok" })
    gbl.Run()
}
```

```bash
curl -i "http://localhost:9801/api/v2/ping"
# 401, unauthorized

curl -H "Authorization: Bearer demo-token" "http://localhost:9801/api/v1/ping"
# v1

curl "http://localhost:9801/health"
# ok
```

The later `v2` middleware still applies. `/health` receives only the global access log, not either group's authentication.

## Next

- [Middleware](/docs/middleware): exact Next, rejection, and defer semantics.
- [Routing](/docs/routing): path grammar and conflicts.
- [Server Lifecycle](/docs/lifecycle): assembly and single-use startup.

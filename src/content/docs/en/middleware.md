# Middleware

Middleware is a `gbl.HandlerFunc` with the fixed signature `func(c *gbl.Context)`. A matched route runs **global `Use` → that group's `GroupUse` → terminal handler**, preserving registration order within each list. GBL does not require `Next` to continue, but you need it to arrange a response phase around downstream execution.

## Next and onion ordering

`c.Next()` synchronously executes the remaining chain and returns. Nested calls share a cursor; normal use does not execute the handler twice.

```text
A before
  B before
    handler: execute and stage the return value
  B after
A after
framework writes the staged result
```

```go
gbl.Use(func(c *gbl.Context) {
    gbl.Info("engine before")
    c.Next()
    gbl.Info("engine after")
})

api := gbl.Group("/api")
api.GroupUse(func(c *gbl.Context) {
    gbl.Info("group before")
    c.Next()
    gbl.Info("group after")
})
api.Get("/ping", func() string {
    gbl.Info("handler")
    return "pong"
})
```

A normal GET `/api/ping` logs engine before, group before, handler, group after, engine after. Normal return values are committed after full chain unwinding. Direct Write, Flush, Hijack and [SSE](/docs/sse) have different commit timing.

### Omitting Next does not stop downstream

```go
gbl.Use(func(c *gbl.Context) {
    c.Set("app.locale", c.Header("Accept-Language"))
    // No Next: the outer driver still advances after this function returns.
})
```

This works for request-only preparation, but its defers execute before downstream starts. Call `c.Next()` explicitly when measuring or cleaning up downstream work. A bare `return` is not an authentication rejection.

## Aborting unwinds the entire chain

The only public abort APIs are:

```go
c.AbortWithStatusString(http.StatusForbidden, "forbidden")
c.AbortWithStatusJSON(http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
```

There is no `c.Abort()` or `c.Aborted()`. These methods move the cursor and unwind the stack through an internal panic:

1. Downstream middleware and handlers that have not started do not run.
2. Ordinary code after the abort call does not run.
3. Ordinary post-Next code in upstream middleware that already called `Next` also does not run.
4. Registered defers execute according to Go rules until a recovery boundary.

```go
gbl.Use(func(c *gbl.Context) {
    defer gbl.Info("outer defer")
    c.Next()
    gbl.Info("outer after") // Not executed for /deny.
})

gbl.Get("/deny", func(c *gbl.Context) {
    c.AbortWithStatusString(http.StatusForbidden, "forbidden")
    gbl.Info("unreachable") // Not executed.
})
```

### Abort responses do not unconditionally replace existing responses

A new abort response accepts only final statuses **200–999**, not 1xx/101. Before any status is recorded, it writes the supplied safe text or JSON and terminates. Body-forbidden statuses such as 204, 205 and 304 commit headers only. JSON encoding errors are logged and travel through the error boundary as a fixed 500, without exposing encoding details.

After a final status is recorded, or after Write, Flush or Hijack, an abort preserves the existing response, ignores the new status/body and only stops the chain. Even a staged `WriteHeader(202)` is not replaced by `AbortWithStatusString(403, ...)`. Do not treat aborts as an API for replacing responses at every stage.

### Application recovery changes abort behavior

The framework has an outer request panic boundary. An application defer/recover can intercept a panic earlier, including a framework abort. The application then owns logging, cleanup and response handling; it cannot expect that panic to reach the outer `PanicProcessor`. Avoid recovery middleware that swallows every panic without completing a response. Recovery on one goroutine also does not protect another; background work needs its own recovery and lifetime strategy. See [Errors & Panics](/docs/errors).

## Use defer to observe failure paths

Logging only after `c.Next()` misses explicit aborts, binding failures, validation failures and handler panics. This complete program covers those unwind paths:

```go
package main

import (
    "net/http"
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Use(func(c *gbl.Context) {
        started := time.Now()
        c.Set("app.request_id", c.Header("X-Request-ID"))
        defer func() {
            gbl.Info("access",
                "method", c.Method(),
                "path", c.Path(),
                "status", c.StatusCode(),
                "size", c.Size(),
                "duration", time.Since(started))
        }()
        c.Next()
    })

    gbl.Get("/ping", func() string { return "pong" })
    gbl.Get("/deny", func(c *gbl.Context) {
        c.AbortWithStatusString(http.StatusForbidden, "forbidden")
    })
    gbl.Run()
}
```

**Executing a defer does not mean outer recovery has already rendered the response.** An uncommitted panic may still show the default 200 in middleware defers before the outer boundary writes 500; binding failures have the same timing issue. `StatusCode` and `Size` describe current effective state, not guaranteed final wire audit data. For final panic metrics, record the actual output status in your own `PanicProcessor`; transport write failures are logged separately. For SSE, this duration covers the entire stream, not first-frame latency.

## Passing request data through the chain

Middleware has no automatic business parameter binding. Read inputs through Context accessors and pass computed values through the bag:

```go
gbl.Use(func(c *gbl.Context) {
    if id := c.PathParam("id"); id != "" {
        c.Set("app.resource_id", id)
    }
    c.Next()
})

gbl.Get("/resources/:id", func(c *gbl.Context) string {
    return c.Value[string]("app.resource_id")
})
```

Read headers with `c.Header(...)`, not `c.Request`. Token validation and resource authorization belong to the application. A query value, cookie presence or client-provided ID alone is not a trusted identity. See [Request-scoped Values](/docs/values) for exact type and nil rules.

## What response-phase middleware can do

After a normal `Next` return, observe `Result()`, `StatusCode()`, `Size()` and `IsWritten()`. `Result()` is the original value, not JSON bytes, and compression does not change it; boxing happens on first access. Middleware has no public API for setting the staged return value or obtaining the response writer directly.

- For full response control, declare `http.ResponseWriter` on the handler; see [ResponseWriter Control](/docs/response-writer).
- WriteHeader or Flush alone does not mean a body write occurred; `IsWritten()` can remain false.
- Manual Write, including an empty write, and successful Hijack prevent automatic return-value writeback.
- Writing through an abort skips remaining ordinary unwind code; it is not a generic middleware mechanism for rewriting every successful result.

## Registration and built-in policies

Both `Use` and `GroupUse` are **frozen when Run assembles routes**. Group middleware also applies to previously registered routes in that group; it is not a per-registration snapshot. Finish both before Run is claimed; later mutations fail. Both accept multiple middleware functions, and a batch containing nil is rejected entirely without partial append.

```go
api := gbl.Group("/api")
api.Get("/ping", func() string { return "pong" })
api.GroupUse(func(c *gbl.Context) {
    c.Set("app.scope", "api")
    c.Next()
}) // Also applies to /api/ping above.

gbl.SetCompress(gbl.DefaultCompression)
```

Install gzip as a single global policy through `SetCompress`. There is no public `gbl.Compress` middleware to pass to Use/GroupUse. It processes only uncommitted staged responses; see [Compression](/docs/compression). Configured [CORS](/docs/cors) wraps the engine externally, and preflight requests may finish before the route chain.

## Request lifecycle and coverage

1. Optional outer CORS policy handles origins and preflights.
2. The engine checks the method, query parameter count and path, then matches a route. Unmatched exits such as 404/405 and automatic OPTIONS do not execute route middleware.
3. A match prepares the body boundary, creates pooled Context and sets a provisional Content-Type when it can be inferred.
4. The frozen chain runs; the endpoint parses, binds and validates before invoking the handler. SSE starts after validation.
5. After normal unwinding, the framework writes the staged result or preserves the application's written/hijacked response.
6. Multipart files and pooled objects are cleaned up; request-goroutine panics not intercepted by application code reach outer recovery.

Consequently, `gbl.Use` is not an outer access-log wrapper covering every HTTP exit. Never retain pooled Context, body or writer, or start middleware goroutines that access them beyond the request.

Continue with [Context](/docs/context), [Errors & Panics](/docs/errors) and [Route Groups](/docs/groups).

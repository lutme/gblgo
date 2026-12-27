# Context

[Install the CLI](/docs/cli) and start examples with `gbl run`. Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

`*gbl.Context` is the request-scoped handle created after a route matches. It flows through [middleware](/docs/middleware) and can be declared as an injected handler parameter. Read request metadata through accessors, prefer [automatic binding](/docs/handlers) for business inputs, and normally let the framework write the handler's return value.

## Request and response access boundaries

Context has **no exported `Request` or response writer field**. Do not use nonexistent APIs such as `c.Request`, `c.Writer` or `c.JSON`. The raw `*http.Request` is not injectable either: declaring it directly as a handler parameter is rejected at startup.

```go
// @Get("/inspect")
func inspect(c *gbl.Context) map[string]string {
    return map[string]string{
        "method": c.Method(),
        "path":   c.Path(),
        "host":   c.Host(),
        "trace":  c.Header("X-Request-ID"),
    }
}
```

To control response headers, status or body, declare `http.ResponseWriter` on the **handler**; see [ResponseWriter Control](/docs/response-writer). Middleware has the fixed signature `func(*gbl.Context)` and cannot declare additional injected parameters.

## Request accessors

### Method, addresses and headers

| Method | Return value and meaning |
|---|---|
| `Method() string` | Method used for routing; HTTP methods are case-sensitive, and HEAD using GET fallback still returns `HEAD` |
| `Path() string` | Normalized request path, without the query |
| `RoutePattern() string` | Matched registration template, e.g. `/users/{id}` |
| `RequestURI() string` | Original request target, preserving the original path shape and query; not the same as `Path()` |
| `Host() string` | Request Host value, not a Host lookup in the ordinary header map |
| `RemoteAddr() string` | Client network address, usually including a port; not a proxy-validated real client IP |
| `Header(name) string` | First value of a request header |
| `HeaderValues(name) []string` | Copy of all values; mutating the returned slice does not mutate request headers |
| `Cookie(name) (string, bool)` | Cookie value; missing or unreadable cookies return `"", false` |
| `ContentType() string` | Raw `Content-Type` header, possibly including parameters |
| `ContentLength() int64` | Request body length, or `-1` when unknown; not a reliable bound on actual bytes read |
| `Context() context.Context` | Incoming request's cancellation and deadline context |
| `WithContext(ctx context.Context)` | Set a context derived from `c.Context()` for downstream middleware and handlers |

Neither `RemoteAddr()` nor `Header("X-Forwarded-For")` establishes proxy trust. The application decides which proxies to trust and how to derive a client address; see [Deployment](/docs/deployment).

### Path and query

| Method | Meaning |
|---|---|
| `PathParam(name) string` | Read a matched dynamic segment; missing names return an empty string |
| `Query(name) string` | First URL query value for that name |
| `QueryValues(name) []string` | Copy of all values for that name, preserving order |

`PathParam` is useful in middleware, which has no automatic binding. Business handlers can declare parameters such as `id int` and let the framework convert them. `PathParam` itself does not validate numbers or resource permissions.

**Tolerant query access and strict automatic binding are separate paths:**

- accessors parse and cache the full query on first use; without an error return, they skip pairs containing semicolons or invalid percent escapes and retain valid pairs; `+` decodes to a space, and access itself does not return 400 for those malformed pairs;
- on routes that need query parsing, automatic binding rejects semicolons and invalid percent escapes, including malformed fields that are not selected for binding;
- every request also has a 10,000 URL query parameter limit; exceeding it fails before the route chain starts. Tolerant access does not bypass this limit.

```go
// @Get("/search")
func search(c *gbl.Context) []string {
    return c.QueryValues("q")
}

// @Get("/strict-search")
func strictSearch(q string) string {
    return q
}
```

`/search?q=go&q=web&bad=%zz` retains valid values `go` and `web`; the same query on `/strict-search` returns 400 through strict binding parsing. JSON binding does not parse an unused malformed query, while the global parameter-count limit still applies.

### FormValue and PostFormValue

`FormValue(name)` and `PostFormValue(name)` **do not initiate body parsing**. They do not have the parse-triggering behavior of `http.Request.FormValue`:

- before terminal binding, middleware normally sees only query values through `FormValue`, while `PostFormValue` is empty;
- after the framework parses a URL-encoded or multipart form, `FormValue` prefers the body over the query; an empty body value still takes precedence;
- `PostFormValue` reads only parsed body form values, without query fallback;
- JSON does not become a form map, and declaring Context alone does not request automatic form parsing.

```go
type FormInput struct {
    Name string
}

// @Post("/form")
func form(c *gbl.Context, input FormInput) map[string]string {
    // Binding has finished; URL-encoded/multipart body fields are now available.
    return map[string]string{
        "bound": input.Name,
        "form":  c.FormValue("name"),
        "post":  c.PostFormValue("name"),
        "query": c.Query("name"),
    }
}
```

### Body: bounded streaming and binding replay

`Body() io.ReadCloser` returns the current bounded request stream. The default total body limit is 5 MiB; configure it before startup with `SetMaxBodySize`, as described in [Configuration](/docs/configuration).

- On POST/PUT/PATCH routes needing terminal parameter parsing, middleware reads through `Body()` before parsing are recorded within the limit. Terminal parsing replays the consumed prefix before reading the remaining stream. Partial or complete prefix consumption therefore does not by itself break later binding.
- Raw routes without automatic parameter parsing retain bounded streaming and do not record a prefix for future binding. Bytes consumed by middleware are not automatically replayed for a raw handler.
- Automatic parsing may already have consumed the body to EOF. `Body()` is not an API for repeatedly rereading the complete body. Do not close it early or read it concurrently from multiple goroutines.
- Known oversized POST/PUT/PATCH bodies fail before the chain; unknown lengths are limited during reads. Automatic parsing maps overflow to 413. Raw readers must inspect `*http.MaxBytesError` and choose their own response.
- Automatic binding does not read bodies on other methods, but explicitly calling `Body()` still installs a read limit.

Logging sensitive bodies can expose credentials and adds recording/buffering costs. Request metadata is normally sufficient.

## Response and chain observations

| Method | Meaning |
|---|---|
| `Next()` | Synchronously execute the remaining chain; omitting it does not abort |
| `Set` / `Get[T]` / `Value[T]` | Request-scoped values; see [Request-scoped Values](/docs/values) |
| `Result() any` | Original handler return value; read after downstream finishes normally; boxed and cached on first access |
| `StatusCode() int` | Currently recorded or committed status, defaulting to 200 |
| `IsWritten() bool` | Whether a pre-Hijack `Write`/`WriteString` attempt occurred, including empty or body-policy-rejected writes; `WriteHeader`/`Flush` alone do not count |
| `Size() int` | Bytes already written, or staged length while a normal result awaits writeback |

`Size()` is a **logical response size**, not network traffic. HEAD may report a nonzero size without a body on the wire. Body-forbidden statuses (1xx, 204, 205, 304) normally report zero; empty writes and Hijack without prior bytes do not report the staged result. `Size` and `IsWritten` synchronize with SSE writes, but that does not make the remaining Context methods safe for concurrent use.

Normal return values are committed after the entire chain unwinds. At `Next()` return, `IsWritten()` may therefore still be false while `Size()` is nonzero. Outer middleware, such as compression, can still change the staged representation. Observations reflect **the effective state at that moment**, not necessarily later transport failures or the outer panic renderer's final response.

## Explicit termination

Context exposes only these two abort methods; there is no `Abort()` or `Aborted()`:

```go
c.AbortWithStatusString(http.StatusUnauthorized, "unauthorized")
c.AbortWithStatusJSON(http.StatusForbidden, map[string]string{"error": "forbidden"})
```

They unwind the chain through an internal panic: ordinary upstream post-Next code is skipped, while defers execute. A new abort response accepts only final statuses 200–999. After a status has been recorded, or after Write, Flush or Hijack, the existing response is preserved rather than guaranteed to be replaced. See [Middleware](/docs/middleware) and [Errors & Panics](/docs/errors).

## Pooling and asynchronous work

Context and injected writers are reset and returned to pools; **use them only during their request**. Context belongs to the request goroutine. Do not store it globally, cache it, or capture it in background tasks or SSE terminal callbacks.

```go
// @Get("/audit")
func audit(c *gbl.Context) string {
    path := c.Path()
    requestId := c.Header("X-Request-ID")
    // Pass application-owned values, not c, into the goroutine.
    go func(path, requestId string) {
        gbl.Info("audit", "path", path, "request_id", requestId)
    }(path, requestId)
    return "accepted"
}
```

Retrieving a pointer, map, slice or struct is not a deep copy. Copy or synchronize mutable data shared with asynchronous work. For reliable delivery and shutdown coordination, use an application-managed task queue instead of spawning unbounded goroutines.

Continue with [Request-scoped Values](/docs/values), [ResponseWriter Control](/docs/response-writer) and [Server-Sent Events](/docs/sse).

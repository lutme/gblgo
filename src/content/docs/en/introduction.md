# Introduction

**GBL** (Grand Blue Lore) is a Web framework built entirely on the Go standard library. Applications register routes through package-level functions; GBL binds request inputs from handler signatures and writes results as text or JSON.

These docs describe the current framework source and require **Go 1.27 or later**. Do not copy older examples using `Configure`, `Compress`, `Context.Request`, `Abort()`, or `Aborted()` into a current application. See [API Reference](/docs/api-reference) for current entry points and migration differences.

## Your first service

```go
package main

import "github.com/gblgo/gbl"

func hello(name string) string {
    return "Hello, " + name + "!"
}

func main() {
    gbl.Get("/hello", hello)
    gbl.Run()
}
```

Request `http://localhost:9801/hello?name=Ada` to receive `Hello, Ada!`. The `name` argument comes from the query parameter with that exact name, and a `string` result uses `text/plain; charset=utf-8`. See [Getting Started](/docs/getting-started) for installation.

Registration queues routes. Path, signature, and conflict checks run when `Run()` assembles them; calling `Get` does not start listening.

## How a signature becomes an API

GBL separates framework collaborators from business arguments:

| Argument | Source |
| --- | --- |
| `*gbl.Context` | Request accessors, middleware data, and response observations |
| `http.ResponseWriter` or a compatible interface | Framework-managed response writer |
| `gbl.SSEWriter` | Event stream on a GET route |
| Four `multipart.FileHeader` shapes | Multipart file field with the same name |
| Business arguments | Path, query, form, or JSON, according to method, type, and name |

`*http.Request` **cannot be injected**. Use Context accessors for request headers, the body, cancellation, and other request data. A handler is not an arbitrary signature: it must be an identifiable declared function or a literal defined in the active registration call chain, have at most one result, and be non-variadic. Method values, method expressions, and generic instantiations are unsupported.

```go
// GET /users/42?verbose=true
// id comes from the path; verbose comes from the query.
gbl.Get("/users/:id", func(id int, verbose bool) string {
    return fmt.Sprintf("id=%d verbose=%v", id, verbose)
})
```

This registration fragment requires `fmt` in your application imports. See [Handlers & Binding](/docs/handlers) for supported types and identity rules.

### Two registration workflows

- **Manual registration**: call `gbl.Get` and the other verbs from `main()`, `init()`, or initialization functions, then use ordinary Go commands.
- **Annotated registration**: place `// @Get("/hello")` above an ordinary function. The GBL CLI scans it and registers it using a temporary build overlay. Ordinary `go run`, `go build`, and `go test` do not recognize these annotations.

You may mix both workflows, but cannot register structurally equivalent paths for the same verb. Annotations do not require runtime source scanning: the built binary can be deployed on its own. See [Annotated Routes & Scanning](/docs/annotations) and [CLI & IDE Integration](/docs/cli).

## Feature map

| Topic | Current capabilities | Guide |
| --- | --- | --- |
| Routing | GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS; single-segment parameters; static-first matching; HEAD and OPTIONS fallback | [Routing](/docs/routing) |
| Groups | Prefixes, middleware isolated by group object, fluent registration | [Route Groups](/docs/groups) |
| JSON | One business argument receives the whole body; multiple arguments select top-level members; exact field matching; path overrides | [JSON Binding](/docs/json-binding) |
| Forms | Query, URL-encoded and multipart data; scalars, repeated values, struct fields | [Query & Form Binding](/docs/form-binding) |
| Middleware | Request/response phases through `Next()`; explicit rejection unwinds the call chain | [Middleware](/docs/middleware) |
| Context | Request accessors, `Get[T]` / `Value[T]`, result and size observations | [Context Reference](/docs/context) |
| Responses | Automatic text/JSON; explicit status; Flush, Hijack, and Push reflect actual underlying capabilities | [ResponseWriter Control](/docs/response-writer) |
| Validation and errors | `Validatable`, client-safe failures, custom panic rendering | [Validation](/docs/validation), [Errors & Panics](/docs/errors) |
| SSE | Headers, Flush, heartbeat, per-frame deadlines, cancellation, callbacks | [Server-Sent Events](/docs/sse) |
| Uploads | Body limit, file memory threshold, per-file limit; temporary-file cleanup | [File Uploads](/docs/uploads) |
| Logging | `Logger`, `Print`, `Info` / `Warn` / `Error`, custom sinks | [Logging](/docs/logging) |
| Configuration | Full `SetConfig` snapshot, TLS, server timeouts | [Configuration](/docs/configuration) |
| CORS and compression | Outer `SetCorsConfig` policy and global `SetCompress` gzip policy | [CORS](/docs/cors), [Compression](/docs/compression) |
| Lifecycle | Single-use `Run()`, signals, `Shutdown(ctx)`, SSE cancellation, hijacked-connection cleanup | [Server Lifecycle](/docs/lifecycle) |

## Boundaries to understand first

1. **One public engine.** All package APIs act on the same instance. There is no public `New`, reset, or multi-engine constructor. Groups are not new engines.
2. **Assemble before startup.** Routes, middleware, and settings must be registered before the first `Run()` claim. Runtime changes are not supported.
3. **Several setters are single-use.** `SetConfig`, `SetLogger`, `SetCorsConfig`, `SetCompress`, and the three size setters cannot repeatedly replace a policy. Centralize your configuration.
4. **Names are exact contracts.** Path, query, form, and automatic JSON struct binding do not provide case-insensitive matching. Explicit `json` tags make field names clear.
5. **Name binding requires metadata.** Executable DWARF takes priority; restricted local `go run` / `go test` paths may fall back to source. Keep DWARF in production when binding by argument name. `-trimpath` itself does not strip it. See [Deployment & Builds](/docs/deployment).
6. **Request objects have a lifetime.** Context, response writers, and upload resources must not be used after the request ends. Do not retain Context in asynchronous work.
7. **This is not a complete application platform.** There is no built-in ORM, session store, template system, Swagger generator, directory static-hosting registration API, or hot-reload command. Applications or other tools provide these.

## Where to go next

- Build a runnable application: [Getting Started](/docs/getting-started).
- Avoid registering every route manually: [Annotated Routes & Scanning](/docs/annotations).
- Understand request sources precisely: [Handlers & Binding](/docs/handlers).
- Find signatures, defaults, and old API replacements: [API Reference](/docs/api-reference).

## License

GBL uses the MIT license, copyright lutme. Source repository: [github.com/gblgo/gbl](https://github.com/gblgo/gbl).

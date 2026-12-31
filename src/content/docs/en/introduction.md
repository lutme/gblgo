# Introduction

**GBL is an annotation-driven and function-oriented HTTP framework for Go.** Its core uses only the Go standard library.

Place `@Get("/hello")` above a regular package-level Go function to declare the HTTP method and path. The GBL CLI scans these annotations at build time and generates the route table.

Write your business logic in the function body. GBL binds request data to the function parameters and uses the return type to write the response as text or JSON.

These docs describe the current framework source and require **Go 1.27 or later**. Do not copy older examples using `Configure`, `Compress`, `Context.Request`, `Abort()`, or `Aborted()` into a current application. See [API Reference](/docs/api-reference) for current entry points and migration differences.

Adding an integration to an existing service? See [Add dependencies to a project](/docs/dependencies) for install commands, Go imports and YAML switches.

## Your first service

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

Request `http://localhost:9801/hello?name=Ada` to receive `Hello, Ada!`. The `name` argument comes from the query parameter with that exact name, and a `string` result uses `text/plain; charset=utf-8`. See [Getting Started](/docs/getting-started) for installation.

Save the program as `main.go`, then run from the main package directory:

```bash
gbl run
```

The CLI generates `RegisterRoutes([]Route{...})` with method, path, handler, and parameter names through a build overlay; generated source stays outside the checkout. This is a generated protocol, not a manual registration API. `Run()` requires the table even without routes. Plain `go run .` lacks it and fails at startup; plain `go build` / `go test` do not discover annotations either.

## How a signature becomes an API

GBL separates framework collaborators from business arguments:

| Argument | Source |
| --- | --- |
| `*gbl.Context` | Request accessors, middleware data, and response observations |
| `http.ResponseWriter` or a compatible interface | Framework-managed response writer |
| `gbl.SSEWriter` | Event stream on a GET route |
| Four `multipart.FileHeader` shapes | Multipart file field with the same name |
| Business arguments | Path, query, form, or JSON, according to method, type, and name |

`*http.Request` **cannot be injected**. Use Context accessors for headers, the body, and cancellation. Route annotations belong only to ordinary non-generic package functions, not `main`, `init`, methods, or anonymous functions. Handlers outside main must be exported. Signatures have at most one result and cannot be variadic.

```go
// @Get("/users/:id")
func user(id int, verbose bool) string {
    return fmt.Sprintf("id=%d verbose=%v", id, verbose)
}
```

This function fragment requires `fmt`. For `/users/42?verbose=true`, `id` comes from the path and `verbose` from query. See [Handlers & Binding](/docs/handlers) for supported types.

### One registration workflow: annotations and CLI

Declare routes with `@Get`, `@Post`, `@Put`, `@Patch`, `@Delete`, `@Head`, and `@Options`; there is no manual verb-registration workflow. Keep `gbl.Run()` and ordinary configuration in `main()`. Global middleware and panic processing still use code injection through `gbl.Use` / `gbl.RegisterPanicProcessor`.

The CLI discovers annotations at build time. The final binary needs no source, CLI, or DWARF. See [Annotated Routes & Scanning](/docs/annotations) and [CLI & IDE Integration](/docs/cli).

## Feature map

| Topic | Current capabilities | Guide |
| --- | --- | --- |
| Routing | GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS; single-segment parameters; static-first matching; HEAD and OPTIONS fallback | [Routing](/docs/routing) |
| Groups | `@Group` package path prefixes, no subpackage inheritance or group middleware | [Route Groups](/docs/groups) |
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
5. **Name binding uses the generated table.** The CLI compiles parameter names into the binary, with no runtime source or DWARF reads. `-trimpath -ldflags="-s -w"` is supported. See [Deployment & Builds](/docs/deployment).
6. **Request objects have a lifetime.** Context, response writers, and upload resources must not be used after the request ends. Do not retain Context in asynchronous work.
7. **Choose components as needed.** [GORM](/docs/database), [Swagger UI](/docs/swagger), [JWT and Casbin](/docs/security), [object storage](/docs/storage) and [Zap logging](/docs/zap) are separate modules. Core excludes session storage, templates, directory static-hosting registration and hot reload.

## Where to go next

Start with [GBL Boot](/docs/boot) to configure an application or write a component. See [Microservices](/docs/services) for service discovery and traffic control, or [Plugins](/docs/plugins) for databases and developer tools.

Choose a project from the [official examples](/docs/examples) or debug two services in [GoLand and VS Code](/docs/ide).

- Build a runnable application: [Getting Started](/docs/getting-started).
- Understand the only route declaration workflow: [Annotated Routes & Scanning](/docs/annotations).
- Understand request sources precisely: [Handlers & Binding](/docs/handlers).
- Find signatures, defaults, and old API replacements: [API Reference](/docs/api-reference).

## License

GBL uses the MIT license, copyright lutme. Source repository: [github.com/gblgo/gbl](https://github.com/gblgo/gbl).

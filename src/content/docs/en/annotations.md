# Route Annotations

Route annotations are the **only user-facing route registration interface**, placed in ordinary Go package-function documentation comments. At build time, the GBL CLI generates `RegisterRoutes([]Route{...})` containing method, path, handler, and parameter names, then injects it through a Go build overlay. `RegisterRoutes` / `Route` are a generated protocol, not a manual registration workflow; generated source stays outside the checkout. Business functions follow [Handlers & Binding](/docs/handlers).

Route handlers support `@Operation`, `@Description`, `@Tag`, `@Param`, `@Response` and `@Hidden`. Struct fields accept `doc` and `example` tags directly. See [Swagger UI and OpenAPI](/docs/swagger).

## Complete example: main and a controller package

The basic examples use the published `v0.2.0` modules. For [Contrib RocketMQ](/docs/rocketmq), follow the [examples guide](/docs/examples) to select the matching CLI.

Use Go **1.27+**. The GBL plugins for GoLand and VS Code can install the CLI and set up your user PATH. For manual installation, run the following commands.

```bash
go install github.com/gblgo/cli/cmd/gbl@latest
gbl help
```

If your terminal cannot find `gbl`, see [CLI & IDE](/docs/cli) for PATH setup. Only the framework belongs in the application module.

Run these commands in the application directory. Skip `go mod init` for an existing module.

```bash
go mod init example.com/hello
go get github.com/gblgo/gbl
```

`main.go`:

```go
package main

import "github.com/gblgo/gbl"

func main() {
    gbl.Run()
}

// @Get("/health")
func health() string { return "ok" }
```

Create `controller/hello.go` yourself:

```go
package controller

import "fmt"

// @Get("/hello")
func Hello(name string) string {
    return fmt.Sprintf("Hello, %s!", name)
}
```

Start the application from the **main package directory**.

```bash
gbl run
```

Verify in another terminal, using `curl.exe` in Windows PowerShell:

```bash
curl "http://localhost:9801/hello?name=Ada"
curl http://localhost:9801/health
```

The CLI generates the import of `controller`; main need not import it manually. Annotations do not call `Run()` for you. `Run()` requires a generated table even without routes. **Plain `go run .` lacks the table and fails at startup**; plain `go build` / `go test` do not discover annotations either. Use CLI run / test / build without retaining debug information for framework binding. Names are compiled into the table; the final binary needs no source, CLI, or DWARF.

## Supported route annotations

Place each in the function's own `//` documentation comment with one double-quoted absolute path argument.

| Annotation | HTTP method | Purpose |
|---|---|---|
| `@Get("/items")` | GET | Query |
| `@Post("/items")` | POST | Submission |
| `@Put("/items/{id}")` | PUT | Update |
| `@Patch("/items/{id}")` | PATCH | Update |
| `@Delete("/items/{id}")` | DELETE | Removal |
| `@Head("/items")` | HEAD | Explicit HEAD route |
| `@Options("/items")` | OPTIONS | Ordinary OPTIONS route, not an override of outer CORS preflight handling |

A function can declare multiple distinct method/path pairs. Main-package function fragment:

```go
// @Get("/ping")
// @Head("/ping")
func ping() string { return "pong" }
```

Annotations add no separate input-model system. `{id}` and `:id` share dynamic-segment semantics. See [Routing](/docs/routing) for explicit HEAD and GET fallback rules.

### Comments and case sensitivity

- Use `// @Get(...)` line comments attached to the function's own doc comment. A separating blank line can detach them and prevent discovery.
- Names are strictly case-sensitive. Wrong-case known directives such as `@GET` and `@post` report source locations and correct spelling.
- Unknown annotations belong to other tools and are ignored. `@Summary` does not generate Swagger.
- Route paths and package prefixes must be one double-quoted string with a leading `/` and a nonempty segment. Empty values, `/`, slash-only paths, and control characters such as CR, LF and NUL are invalid. Even with a package prefix, `@Get("/")` cannot select the prefix itself.
- Dynamic parameters occupy a complete segment and use valid nonempty Go identifiers, not `_` or keywords. Names cannot repeat within a path.
- Excess slashes collapse. Renaming a parameter does not change route structure.

## Eligible functions

| Declaration | Support |
|---|---|
| Ordinary non-generic package function with a body | Supported |
| Unexported main-package function | Supported; generated source shares its package |
| Exported non-main-package function | Supported through generated imports |
| Unexported non-main-package function | Error; export it |
| Receiver method, generic function, bodyless declaration | Error |
| `main`, `init`, `_` | Not accepted as route handlers |
| Function literal, variable, method value/expression | Not an annotatable ordinary function declaration; no manual fallback workflow |
| Route annotations in `_test.go` | Not application routes, even under CLI test |

The CLI checks annotation syntax, placement, handler visibility and basic path format. It rejects multiple return values and variadic handlers. Before listening, `gbl.Run()` checks complete paths, dynamic parameters, route conflicts, handler types and binding. Building or running tests that never call `Run()` can miss a route conflict.

## Automatic discovery

Run the GBL CLI in the directory containing `func main()`. The CLI scans **the entire main package** and recursively discovers importable non-main subpackages under that directory in the same module. No entry annotation, directory name or filename suffix is required.

Routes, declarative HTTP clients, request hooks, consumers, mappers and transaction functions share this scope. A handler can live in a separate file alongside the entry point.

For example, running `gbl run .` from `cmd/server` gives the following results.

| File | Discovery |
|---|---|
| `cmd/server/main.go`, `cmd/server/routes.go` | Both belong to the entry package |
| `cmd/server/orders/store.go`, `cmd/server/orders/http/list.go` | Both belong to subpackages discovered recursively |
| `cmd/worker/main.go`, `controller/user.go` | Outside the entry directory |
| `cmd/server/tools/main.go` | Skipped as a separate main package |
| `cmd/server/orders/store_test.go` | Test files contribute no application registrations |

Go build tags, GOOS, GOARCH and the package rules for `./...` apply. The CLI skips dependencies, nested modules and `internal` packages the entry package cannot import. Test builds reserve main-package test identifiers to avoid generated import alias conflicts.

Legacy directory and filename filters no longer apply. Review previously excluded declarations before upgrading, especially routes and consumers. Give independent services separate entry directories.

## @Group: package path prefixes

Place the annotation above the package declaration:

```go
// @Group("/v1")
package controller
```

Declare `@Group` in **only one active non-test file per package**. The prefix applies to every route in the package. Subpackages do not inherit it. Duplicate declarations fail even with identical prefixes.

It is only a path prefix: no group handle, group middleware, or `@GroupUse`. Inject global policies in main through `gbl.Use` and `gbl.RegisterPanicProcessor`. See [Route Groups](/docs/groups) for complete examples.

## @Consumer message handling

Import `github.com/gblgo/contrib/mq/rocketmq`, configure `gbl.mq.rocketmq` and use `@Consumer("Orders")` on a package function. Supported signatures are `func(T) error` and `func(context.Context, T) error`. Register each topic once. The CLI generates the subscription at build time. Export subpackage handlers and keep HTTP annotations on separate functions.

## Duplicate routes

At startup GBL checks the HTTP method and the full path after prefix expansion across all packages. GET `/users/{id}` conflicts with GET `/users/:name`. GET and POST can share a path.

With [Swagger](/docs/swagger) enabled, the UI path, all its descendants and the exact OpenAPI document path are reserved for every HTTP method. Changing the method or adding `@Hidden` still triggers the startup check.

## Generated files and refresh timing

Every CLI run / test / build rediscovers active annotations and generates temporary source and overlays outside the checkout. It does not edit business source or write `zz_gbl_routes.go` into the repository. Existing conflicting virtual filenames are rejected. Test registration uses `_test.go`, outside production coverage; instrumented build/run uses covertool to exclude generated registration while retaining existing `-toolexec`. See [CLI](/docs/cli).

This is not hot reload or watch. Rerun the command or an initialized IDE launch after route changes; no repeat init is needed. IDE sources are immutable under `~/.gbl/overlays/<checkout-hash>/` with no automatic GC. See [CLI](/docs/cli) for safe cleanup and reconstruction.

Next: [CLI & IDE Usage](/docs/cli), [Deployment & Builds](/docs/deployment), and [Lifecycle](/docs/lifecycle).

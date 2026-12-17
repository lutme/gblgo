# Route Annotations

Annotations are route declarations in ordinary Go function documentation comments. The **GBL CLI converts them at build time** into normal `gbl.Get` / `Post` registration calls. They are not runtime scanning, a Go language extension, or a separate router. Business functions still follow [Handlers & Binding](/docs/handlers).

## Complete example: main and a controller package

In your own new project directory, run these commands. Skip go mod init for an existing module. Use Go 1.27+ and a GBL version containing `cmd/gbl`.

```bash
go mod init example.com/hello
go get github.com/gblgo/gbl
```

`main.go`:

```go
package main

import "github.com/gblgo/gbl"

func main() {
    gbl.Get("/health", func() string { return "ok" })
    gbl.Run()
}
```

`controller/hello.go`, after creating the controller directory yourself:

```go
package controller

import "fmt"

// @Get("/hello")
func Hello(name string) string {
    return fmt.Sprintf("Hello, %s!", name)
}
```

Run from the **main package directory**, without installing anything:

```bash
go run github.com/gblgo/gbl/cmd/gbl run -ldflags="-s=false -w=false"
```

Verify in another terminal, using `curl.exe` in Windows PowerShell:

```bash
curl "http://localhost:9801/hello?name=Ada"
curl http://localhost:9801/health
```

The CLI imports controller and generates temporary init registrations. Main need not import it manually. Manual `/health` and annotated `/hello` coexist. `-s=false -w=false` explicitly retains name metadata, particularly useful with overlays; see [Deployment](/docs/deployment).

**Plain `go run .` does not register `/hello`**, only manual `/health`. Plain go test / go build likewise do not scan annotations. Annotations do not call Run: the application still writes `gbl.Run()`.

## Supported route annotations

Place each in the function's own `//` documentation comment, with one double-quoted absolute path argument.

| Annotation | Registration API | Purpose |
|---|---|---|
| `@Get("/items")` | `gbl.Get` | GET query |
| `@Post("/items")` | `gbl.Post` | POST submission |
| `@Put("/items/{id}")` | `gbl.Put` | PUT update |
| `@Patch("/items/{id}")` | `gbl.Patch` | PATCH update |
| `@Delete("/items/{id}")` | `gbl.Delete` | DELETE removal |
| `@Head("/items")` | `gbl.Head` | Explicit HEAD route |
| `@Options("/items")` | `gbl.Options` | Ordinary OPTIONS route; does not alter outer CORS preflight handling |

A function can declare multiple distinct method/path pairs. Function fragment for the main package:

```go
// Ping serves both explicit routes.
// @Get("/ping")
// @Head("/ping")
func ping() string { return "pong" }
```

Inputs/outputs follow manual registration rules; annotations add no separate input-model system. `{id}` and `:id` share dynamic-segment semantics. See [Routing](/docs/routing) for explicit HEAD and GET fallback behavior.

### Comments and case sensitivity

- Use line comments such as `// @Get(...)` attached to the function's own doc comment. A separating blank line can detach them and prevent discovery.
- Names are strictly case-sensitive: `@GET`, `@post`, and `@scan` report their source location and correct spelling.
- Unknown annotations belong to other tools and are ignored. `@Summary` does not make GBL generate Swagger.
- Paths must be one double-quoted string starting with `/`, not empty, `/`, or only slashes, and contain no CR, LF, or NUL.
- Dynamic markers occupy a complete segment and use valid nonempty Go identifiers, not `_` or keywords. Parameter names cannot repeat within a path. Invalid paths are diagnosed by the CLI.
- Shared route grammar collapses excess slashes. Renaming a parameter does not create a distinct route structure.

## Eligible functions

| Declaration | Support |
|---|---|
| Ordinary non-generic package function with a body | Supported |
| Unexported main-package function | Supported; generated source shares its package |
| Exported non-main-package function | Supported through generated imports |
| Unexported non-main-package function | Error; export it |
| Receiver method, generic function, bodyless declaration | Error; not an ordinary route function |
| `main`, `init`, `_` | Not accepted as route handlers |
| Function literal, function variable, method value | Not a scanned FuncDecl; manual API legality rules apply |
| Annotations in `_test.go` | Not application routes, even under gbl test |

The CLI validates declarations and paths. The kernel still validates handler inputs/outputs during startup route generation. Annotations cannot legalize unsupported handler shapes.

## Default discovery scope

Without `@Scan`: **all active main-package files plus importable non-main descendant packages under the application directory in the same module**. No required api folder or Controller / Handler filename suffix.

| Item | Default selection |
|---|---|
| Active main-package Go / cgo files | All scanned |
| Non-main descendants under the application directory, in the same module | Recursively scanned |
| `_test.go` | No application routes; main-package test identifiers only help avoid generated import-alias collisions |
| Files excluded by build tags / GOOS / GOARCH | Not scanned; selection follows go list active files |
| Dependencies, nested modules, other main packages | Not scanned |
| Internal packages main cannot import | Skipped by default |
| vendor, testdata, hidden/underscore directories | Go ./... package selection applies; not forcibly included |

The application directory is the main package directory where you invoke the CLI. If main lives in `cmd/server`, a sibling controller directory at the module root is not automatically scanned. Scope is not the whole repository, and `../` cannot escape it.

## @Scan: limit additional package files

Use exactly one `@Scan` in the active main package's ordinary `func main()` documentation, with at least one double-quoted rule. Rules are ORed; overlapping matches scan a file once. **The entire main package is always scanned**, regardless of the rules.

Complete replacement for main.go above, requiring the correctly cased controller directory:

```go
package main

import "github.com/gblgo/gbl"

// @Scan("controller", "*Handler.go")
func main() {
    gbl.Get("/health", func() string { return "ok" })
    gbl.Run()
}
```

### Rule table

| Rule | Selection |
|---|---|
| `"controller"` | Active Go files in controller and all descendants |
| `"hello.go"` | Exactly named hello.go files at any depth |
| `"*Handler.go"` | Files ending in Handler.go at any depth |
| `"api_*.go"` | Go files starting with api_ at any depth |
| `"api/*.go"` | Direct Go files inside api, not deeper directories |
| `"api/**/*.go"` | Go files in api and at any descendant depth |
| `"internal/**/*Controller.go"` | Matching files in internal and descendants |
| `"module/*/Bill*.go"` | Bill-prefixed files one directory level below module |
| `"*.go"` or `"."` | All otherwise eligible extra package files, not just the main directory |

`*` matches zero or more characters within a segment. `**` must occupy an entire directory segment and matches zero or more directory levels. This is not full shell glob syntax: `?` and `[abc]` have no special wildcard meaning.

### Cross-platform and failure rules

- Paths are relative to the main package. Use `/` even on Windows, not backslashes, drive letters, absolute paths, empty values, or `..` segments.
- One leading `./` and a trailing `/` are supported. Directory spelling and filename matching are **case-sensitive even on Windows**.
- Fixed directory prefixes must exist with exact spelling: Controller cannot replace controller.
- Filename/wildcard patterns can match zero files; that differs from a missing fixed directory.
- Active-file selection, module boundaries, Go package selection, and internal import rules still apply. Scan rules cannot enable excluded build-tag files.
- Inaccessible internal packages are skipped by default. An explicitly selected annotated handler in one produces an error instead of bypassing Go's rule.
- Only selected files have their annotations validated. A misspelled annotation in an unselected file does not block that invocation.

## Duplicate routes and manual mixing

The CLI detects annotation duplicates by **method plus normalized path structure**, reporting both source locations. GET `/users/{id}` conflicts with GET `/users/:name`; GET and POST on one path do not conflict. Paths equivalent after slash normalization also conflict.

Manual registrations are not statically scanned as annotations. A manual/annotation collision still aborts kernel route generation at startup. Do not register the same method/path through both mechanisms.

Generated calls are package-level registrations, not members of your manually-created group object. `gbl.Use` applies global middleware under the same freeze rules as manual routes. Use manual group registration for group-specific chains; an `/api` path prefix does not automatically join a group.

## Generated files and refresh timing

Every CLI run / test / build rediscovers active annotations and generates source/overlay inputs outside the project. It does not edit business source or write `zz_gbl_routes.go` into your repository. Conflicting existing virtual generated filenames are rejected rather than overwritten.

This is not hot reload or automatic watch. After changing annotations, rerun the command or an already-configured IDE launch; no repeat init is required. The final binary runs without CLI or source.

Next: [CLI & IDE Usage](/docs/cli), [Deployment & Builds](/docs/deployment), and [Lifecycle](/docs/lifecycle).

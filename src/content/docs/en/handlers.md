# Handlers & Parameter Binding

GBL builds a request plan from the annotated handler's **signature and bind names in the generated table**, then binds business parameters, validates them, and serializes the return value. Handlers must be annotatable ordinary package functions with valid signatures and input sources.

This chapter defines the overall contract. See [JSON Binding](/docs/json-binding), [Form & Query Binding](/docs/form-binding), [Validation](/docs/validation) and [File Uploads](/docs/uploads) for the detailed rules.

## Which functions may declare routes

The CLI checks annotation syntax, placement, handler visibility and basic path format. It rejects multiple return values and variadic handlers. Before listening, `gbl.Run()` checks complete paths, dynamic parameters, route conflicts, handler types and binding. Building or running tests that never call `Run()` can miss a route conflict.

| Function shape | Result and conditions |
|---|---|
| Ordinary non-generic package function with a body | Supported, subject to signature and name requirements |
| Unexported function in main | Supported; generated source shares its package |
| Exported function in another package | Supported through CLI-generated imports |
| Unexported function in another package | Error; export it |
| `main`, `init`, `_`, bodyless declarations | Cannot be route handlers |
| Receiver methods, generic functions | Cannot be annotated as routes; forward through an ordinary non-generic package function |
| Literals, variables, method values/expressions, generic instantiation values | Not annotatable ordinary declarations; no manual registration workflow |
| Routes declared in `_test.go` | Not application routes |

```go
package main

import (
    "strconv"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Run()
}

// @Get("/users/:id")
func lookup(id int) string {
    return "user " + strconv.Itoa(id)
}

// @Get("/greeting")
func greeting(name string) string {
    return "hello " + name
}
```

```sh
gbl run
```

Verify in another terminal:

```sh
curl 'http://localhost:9801/users/42?id=99'
# 200: user 42
curl 'http://localhost:9801/greeting?name=Ada'
# 200: hello Ada
```

Applications manage instance state and call methods inside declared ordinary handlers instead of registering anonymous wrappers. Global `gbl.Use` and `gbl.RegisterPanicProcessor` remain code-injected in main.

## Signature constraints

- Variadic handlers such as `func(tags ...string)` are unsupported; use `[]string` for repeated text values.
- At most one return value; `func() (User, error)` fails startup.
- The return type must be a supported concrete type or implement `error`. `any` and ordinary interfaces not implementing `error` are rejected as return types.
- A handler with `gbl.SSEWriter` may only be registered on GET, cannot also declare a response writer, and must not return a value.
- Parameter and return pointer chains have depth limits; recursive pointer types are not expanded indefinitely.

Binding also depends on the HTTP method and route variables. For example, `map[string]int` on GET cannot be bound from text and is rejected at startup; POST can decode it from JSON. “Other parameters are business parameters” does not mean “every Go type works with every source.”

## Injected and business parameters

| Parameter type | Source | Needs a parameter name | Counts toward JSON business parameters |
|---|---|---|---|
| `*gbl.Context` | Current request context | No | No |
| `http.ResponseWriter`, or an interface the public framework writer can satisfy | Wrapped response writer | No | No |
| `gbl.SSEWriter` | GET SSE stream | No | No |
| `multipart.FileHeader`, `*multipart.FileHeader`, `[]multipart.FileHeader`, `[]*multipart.FileHeader` | Same-named multipart file field | Yes | No |
| Other parameters | Business values from path, query or body | Usually; a lone self-describing struct is the exception | Yes |
| `*http.Request` | **Unsupported**, fails startup | — | — |

Not every concrete type implementing `http.ResponseWriter` can receive the injected writer: the actual public view must be assignable to its static type. For example, `*httptest.ResponseRecorder` is unsupported. See [ResponseWriter Control](/docs/response-writer) for standard optional capabilities and runtime support.

Handlers declaring only Context/writer/SSE do not trigger automatic parameter parsing; body methods still have a request-body boundary. File parameters trigger parsing but do not count as business parameters. Access headers, the body or cancellation through Context instead of declaring `*http.Request`:

```go
// @Post("/trace")
func trace(c *gbl.Context) string {
    return c.Header("X-Trace-ID")
}
```

Context and injected writers are valid only for the current request. Do not retain them across requests. See [Context](/docs/context) and [SSE](/docs/sse).

## Binding source matrix

The method is selected first, then the media type. **JSON and form/query are not a cascading fallback chain.**

| Method / Content-Type | Automatic body reading | Non-path business values | Same-named query values |
|---|---|---|---|
| GET / HEAD / DELETE / OPTIONS, any Content-Type | No | Query | Bind normally |
| POST / PUT / PATCH, `application/json` or `application/*+json` | Yes | JSON body | Excluded from automatic business binding |
| POST / PUT / PATCH, `application/x-www-form-urlencoded` | Yes | Body form; query only for absent keys | A body-owned key excludes all same-named query values |
| POST / PUT / PATCH, empty Content-Type | Yes, as urlencoded | Same as above | Same as above |
| POST / PUT / PATCH, `multipart/form-data` | Yes | Text fields and independent file fields | Body text keys win; query cannot create files |
| POST / PUT / PATCH, other valid media types | Not decoded into business values | Query | Bind normally; body size boundaries still apply |

Parameterized media types such as `application/json; charset=utf-8` pass through MIME parsing. Invalid Content-Type on a body method is a parse error; automatic binding on non-body methods does not parse it. An unknown media type is not an automatic 415: known-length bodies are not pre-read, while unknown-length bodies may be buffered and replayed for early size checking.

### Path precedence

- Non-struct business parameters: a same-named path segment wins and bypasses decoding the corresponding body/query value.
- Structs: a whole segment is not assigned to the outer struct; text leaf fields are overridden by **field bind name**.
- JSON structs: JSON is decoded first, then matching path fields are overlaid. Direct nested structs/struct pointers also participate. Custom JSON decoders, upload fields and container elements have separate boundaries; see [JSON Binding](/docs/json-binding).
- A path segment can fill scalars, pointers to them and byte slices, not non-byte slices, arrays, maps or entire structs. A route variable colliding with an incompatible business parameter/leaf field is rejected at startup instead of failing every request.

Path precedence does not waive request checks: with automatic parsing enabled, malformed JSON syntax or invalid form escapes can still prevent the handler from running.

### Counting JSON business parameters

| Business parameters in the signature | JSON shape |
|---|---|
| One, such as `func(input User)` | The whole body decodes into `input`; scalars, slices and maps work too |
| One plus injection, such as `func(c *gbl.Context, input User)` | Still the whole body into `input` |
| Multiple, such as `func(input User, publish bool)` | Exact parameter names select top-level members: `{"input":{"id":7},"publish":true}` |

Missing multi-parameter JSON members supply zero values before validation. The object requirement applies when member decoding actually happens; when every business parameter is supplied by path, only JSON syntax is checked. Repeated members decode in order and may merge structs/maps, rather than simply retaining the last occurrence. See [JSON Binding](/docs/json-binding) for complete examples.

## Bind names and build metadata

### Parameter names come from the CLI table

Go reflection exposes types, not parameter names. The CLI reads selected ordinary function declarations and compiles names with method, path, and handler into `RegisterRoutes([]Route{...})`. `RegisterRoutes` / `Route` are a generated protocol, not a manual API workflow; source outside the checkout participates through an overlay.

| Parameter shape | Name requirement |
|---|---|
| Scalar, slice, map, interface or pointer to one | A usable parameter name is required, even when single-parameter JSON consumes the whole body |
| Struct among multiple business parameters | Name required for JSON top-level member selection |
| File parameter | Name required for file-field lookup |
| Sole business parameter is a struct or pointer chain to a struct | Self-describing: reflection supplies fields without relying on the outer parameter name |
| Context / writer / SSE | Injection does not depend on names |

A required name that is absent or `_` fails startup. **No `arg0`, `arg1` placeholders are invented.** Self-describing structs still follow ordinary package-function and signature rules.

`Run()` needs the CLI table even without routes. Plain `go run .` lacks it and fails at startup; plain `go build` / `go test` do not discover annotations. Use CLI run / test / build. `-trimpath -ldflags="-s -w"` works, and standalone binaries need no source, CLI, or DWARF, with no runtime source fallback or PC checks. See [Deployment & Builds](/docs/deployment).

### Struct field names

Ordinary exported fields bind by default: **no `json` tag is required**. JSON, form/query and path lowercase only the **first rune** of the Go field name: `Name → name`, `UserId → userId`, `Id → id`. Request names match that default bind name exactly. Valid `json` tags remain optional for custom names.

Names match exactly, and unknown fields are generally ignored. Duplicate or unresolved Unicode case-folding conflicts within struct models are checked at startup. Both binding chapters explain anonymous fields, tags and containers.

## Return-value overview

These rules apply to automatic writeback; successful responses default to 200.

| Return type/value | Automatic body | Content-Type |
|---|---|---|
| `string` / `[]byte` | Verbatim text / raw bytes | `text/plain; charset=utf-8` |
| Bool, integers, unsigned numbers, floats, complex numbers | Formatted text | Same as above |
| Struct, map, array, non-byte slice | Compact JSON, using standard JSON output tags/field names | `application/json; charset=utf-8` |
| Non-nil pointer to a supported type | Render the dereferenced value | Corresponding type |
| `error` or another type implementing error | `Error()` text; **does not automatically become 500** | `text/plain; charset=utf-8` |
| Nil pointer or nil error interface | Empty body | Refined to plain text while uncommitted |
| Nil map / nil non-byte slice | `null` | JSON |
| No return value | Empty body | Plain text when no explicit type is set |
| `any` / an interface not implementing error | Unsupported, fails startup | — |

The input lower-first rule does not change standard JSON **output** field names. Untagged structs directly output Go field names such as `Id` and `Name`, with no extra configuration. Tags are optional when custom output names are needed. Composite returns are accepted by kind at startup, but their contents can still fail serialization at request time: channel fields, cycles or invalid custom JSON output produce 500 with `response serialization failed`, with details logged server-side.

The startup plan installs a known provisional media type (`error` is plain text from the start). Runtime serialization can refine it only before headers are committed and when no differing explicit type was chosen.

### Automatic writeback and manual responses

Main-package function fragment requiring `net/http`; GET `/created` returns 201 and `created`:

```go
// @Get("/created")
func created(w http.ResponseWriter) string {
    w.WriteHeader(http.StatusCreated)
    return "created"
}
```

`WriteHeader` alone still allows return-value writeback and preserves the status. `Write`, including a zero-length write, or successful Hijack stops automatic writeback. Body-forbidden statuses suppress automatic bodies too. Flushing only headers is not equivalent to writing a body; see [ResponseWriter Control](/docs/response-writer).

## Failure stages

| Failure | Status/result | Client information |
|---|---|---|
| Unsupported identity, signature, name or impossible source/type combination | Startup failure | No request response |
| JSON syntax/shape or business conversion failure | 400 | Generic `Bad Request`; binding details are logged |
| Blank JSON body, invalid Content-Type, strict form/query syntax failure | 400 | Client-safe parse error text |
| Total body or individual uploaded file over its cap | 413 | `Request Entity Too Large` |
| `Validate()` returns a non-nil error | 400 | Validation error text verbatim; also logged |
| Internal request-read/storage failure | 500 | `Internal Server Error`; internal details hidden |
| Return serialization failure | 500 | `response serialization failed` |

These responses assume an uncommitted response; errors cannot freely replace bytes already sent. A validation panic follows panic handling, not the ordinary 400 validation branch. See [Validation](/docs/validation) and [Error Handling](/docs/errors).

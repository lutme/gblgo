# Handlers & Parameter Binding

GBL builds a request plan from the handler's **function identity, signature and bind names**, then binds business parameters, validates them and serializes the return value. Not every function is a valid handler; a compatible Go type alone does not establish a supported identity.

This chapter defines the overall contract. See [JSON Binding](/docs/json-binding), [Form & Query Binding](/docs/form-binding), [Validation](/docs/validation) and [File Uploads](/docs/uploads) for the detailed rules.

## Which functions can be registered

Registrations are collected first. Identity, signature and binding-plan validation completes during route generation in `Run()`; invalid configuration fails startup.

| Function shape | Result and conditions |
|---|---|
| Ordinary declared function, including one from another package | Supported, subject to signature and parameter-name requirements |
| Variable holding a declared function, such as `alias := lookup` | Works; assignment does not change the underlying runtime function identity |
| Function literal defined within the registration call chain | Supported, including capturing closures |
| Literal defined outside the registration call chain | Rejected; for example, a factory returns a closure and registration happens after the factory exits |
| Method value `service.Lookup` | Rejected; forward through a declared function or an in-scope literal |
| Method expression `(*Service).Lookup` | Rejected, even though it is a function value in Go |
| Generic instantiation `echo[int]` | Rejected, including related instantiated closures; forward through a non-generic function |
| Synthesized functions such as `reflect.MakeFunc`, compiler wrappers | Rejected |
| nil, non-function values, nil functions | Rejected |

Checks use **runtime symbols, type identity and the call chain at registration**, not a strict AST whitelist of registration expressions. A literal's owner must still be in that call chain; being written on the same line as `gbl.Get(...)` is not the sole criterion. Package-level variables holding literals are not universally supported.

```go
package main

import (
    "strconv"

    "github.com/gblgo/gbl"
)

func lookup(id int) string {
    return "user " + strconv.Itoa(id)
}

func registerRoutes(prefix string) {
    alias := lookup
    gbl.Get("/users/:id", alias)
    gbl.Get("/greeting", func(name string) string {
        return prefix + name
    })
}

func main() {
    registerRoutes("hello ")
    gbl.Run()
}
```

```sh
curl 'http://localhost:9801/users/42?id=99'
# 200: user 42
curl 'http://localhost:9801/greeting?name=Ada'
# 200: hello Ada
```

To call a method or generic business function, use an ordinary wrapper function or define the wrapper literal in an active registration scope. Assigning the original method value to another variable does not remove its restriction.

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
// Inside main or a registration function.
gbl.Post("/trace", func(c *gbl.Context) string {
    return c.Header("X-Trace-ID")
})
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

### Recovering parameter names

Go reflection exposes types, not parameter names. GBL **prefers the executable's DWARF**. When suitable metadata is absent, source fallback is attempted only for recognized local `go run` / `go test` environments. Ordinary deployment binaries do not arbitrarily scan source files on disk.

Source fallback requires an absolute `.go` path, a unique signature position, unchanged source since compilation/startup, and no detected `GOFLAGS -overlay`. `-trimpath` and multiple literals on one line can prevent fallback. Conflicting DWARF or an input-count mismatch is never overwritten by a source guess.

| Parameter shape | Name requirement |
|---|---|
| Scalar, slice, map, interface or pointer to one | A usable parameter name must be recovered, even when single-parameter JSON consumes the whole body |
| Struct among multiple business parameters | Name required for JSON top-level member selection |
| File parameter | Name required for file-field lookup |
| Sole business parameter is a struct or pointer chain to a struct | Self-describing: reflection supplies fields; its parameter name need not be recovered |
| Context / writer / SSE | No name needed |

A required name that is absent or `_` fails startup. **No `arg0`, `arg1` placeholders are invented.** A lone self-describing struct avoids name recovery, not handler identity checks; certain ambiguous identities still need DWARF.

Keep debug information for deployment. `-ldflags "-s -w"` may break startup for name-bound handlers; development source fallback is not a guarantee for sourceless deployment. See [Deployment & Builds](/docs/deployment).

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

```go
// Inside a registration function; requires import "net/http".
gbl.Get("/created", func(w http.ResponseWriter) string {
    w.WriteHeader(http.StatusCreated)
    return "created"
})
// GET /created -> 201, body: created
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

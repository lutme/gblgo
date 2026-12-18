# Performance

This chapter describes the current source's optimizations and how to measure your application. GBL does not promise zero allocations for every handler or middleware combination, nor a hardware-independent throughput ranking.

## Separate startup and request work

`Run()` compiles registrations into fixed routes:

| Prepared at startup | Used per request |
| --- | --- |
| Argument classes and writer interface requirements | Execute binding plans; actual writer capabilities still need request-time checks |
| Struct fields, exact JSON names, query keys | Avoid repeated field enumeration and name planning |
| Argument names and route metadata from the CLI table | Use metadata compiled into the program |
| Static result media type | Set provisional Content-Type before middleware and handler execution |
| Global middleware and terminal chain | No per-request middleware assembly |
| Specialized callers for common signatures | Avoid general `reflect.Call` where applicable |

The CLI puts routes and parameter names into the table at build time; `Run()` needs it even without routes. Runtime does not read source or DWARF or perform the old manual-workflow PC checks. `-trimpath -ldflags="-s -w"` is supported. Measure actual benefits under consistent workloads.

## Not every handler uses reflection calls

Two specialized paths exist:

- Common signatures without business binding, including `func()`, `func() string`, `func() []byte`, `func(*Context)`, `func(*Context) string`, `func(http.ResponseWriter)`, and `func(SSEWriter)`.
- Common scalar business signatures, including `func(int) string`, `func(int64) string`, `func(string) string`, `func(int) int`, and `func(int, string) string`.

Other signatures use general reflection calls. Named types, user-defined structs, and signature combinations may take different paths. Specialization never relaxes identity checks, binding, validation, or response ownership.

## Lazy parsing and selective decoding

- Routes without business or file arguments skip automatic parameter parsing; injecting a framework collaborator does not decode a raw body.
- Query binding collects only planned keys, but still checks syntax and parameter-count boundaries. Unselected malformed input is not automatically accepted.
- Small flat query structs may bind directly without a temporary map.
- A single JSON argument may decode the whole body. Multiple arguments select required top-level members and preserve duplicate-member processing order rather than repeatedly decoding the entire object.
- Retained body and response buffers have capacity ceilings; unusually large requests do not grow pooled capacity indefinitely.
- Middleware triggers bounded body recording/replay only when calling `c.Body()` before automatic binding. Raw routes that do not need replay avoid its cost.

Do not read every body merely for logging. Custom JSON decoders must copy input slices they retain: those bytes may come from a buffer that is reused later.

## Route matching

Static routes live in per-verb maps; canonical paths can be looked up directly without creating path parameters. Dynamic trees match segment by segment and retain captures in pooled storage ordered by terminal argument names. They do not necessarily create a map for every dynamic request.

`c.PathParam()` uses a linear lookup for small parameter sets and lazily creates a lookup map for larger ones. Repeated/trailing slashes require normalization, and 404/405 may probe other methods. These costs are not the same as an exact static hit.

## Pools and ownership

Context, writers, argument slices, path captures, form/JSON storage, body/response buffers, and gzip writers are reused as needed. GC may clear `sync.Pool`; neither a stable hit rate nor a particular object identity is guaranteed.

GBL clears references and returns resources after the request. Applications must:

- Not retain Context, a response writer, or the request body beyond the request.
- Copy data needed by background tasks and own their cancellation/lifetime separately.
- Close uploaded file handles and finish saving before request completion; temporary files do not persist indefinitely.
- Not equate pooling with physical secret erasure. Resetting a buffer need not overwrite every underlying byte.

`c.Result()` boxes the handler return as `any` only on the first read and caches it. Middleware that does not read it avoids that extra work, but computation, serialization, reflection, and business allocations may remain.

## Measure your application

Use the CLI test entry point from the application's main package directory so annotation registration participates in the build:

```bash
go run github.com/gblgo/gbl/cmd/gbl test -run='^$' -bench=. -benchmem -count=5 ./...
```

### Make comparisons meaningful

1. Fix the Go version, hardware, build flags, and concurrency.
2. Compare identical routes, payloads, statuses, validation, and middleware.
3. Measure canonical static paths, dynamic paths, query, JSON, multipart, errors, and compression separately.
4. Separate framework invocation, HTTP encoding, network round trips, and storage costs. Request/writer fixtures can also pollute allocations.
5. Record `ns/op`, `B/op`, and `allocs/op`; compare distributions across repeated runs.
6. Isolate different startup configurations in separate processes. The public engine cannot be reset or repeatedly started.

These commands are test entry points, not automatic application benchmarks. Write correct benchmark cases and assertions first. A reduced allocation count that changes JSON, HEAD, or error semantics is not a valid optimization.

## Next

- [Deployment & Builds](/docs/deployment): generated tables, standalone binaries, and build options.
- [Context Reference](/docs/context): request resources and accessors.
- [API Reference](/docs/api-reference): public interface lookup.

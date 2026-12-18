# Errors & Panics

Start examples with `go run github.com/gblgo/gbl/cmd/gbl run` (`gbl run` after init). Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

GBL distinguishes application-written abort responses, fixed/client-safe framework errors and unexpected panics. The outer request boundary protects only the request goroutine; committed or hijacked responses cannot be replaced. A custom `PanicProcessor` handles only panics that actually reach that boundary while still renderable, not every error exit.

## Default response policy

The following defaults assume **no custom processor, no earlier application recovery and a still-replaceable response**:

| Source | Default response and logging |
|---|---|
| Explicit `AbortWithStatusString/JSON` | Application-selected final status and safe body before a response is recorded; otherwise preserve the existing response |
| Request parsing failure | Client format errors: 400 with safe parsing information; overflow: 413 `Request Entity Too Large` |
| Internal body I/O, temporary-file or similar failure | 500 `Internal Server Error`; details in server logs |
| Binding/type conversion failure | 400 `Bad Request`; parameter names, Go types and conversion detail only in logs |
| `Validatable` failure | 400 with application-authored `Validate` error text; validation failure logged |
| Return-value or abort JSON encoding error | 500 `response serialization failed`; original encoding error logged |
| Exact `http.ErrAbortHandler` panic | No framework logging/processor or generated 500; re-panic to net/http to abort the request |
| Other unexpected panic | 500 `Internal Server Error`; recovered value and goroutine stack logged |
| Unmatched path/method | Fixed 404/405; 405 includes Allow; no route middleware |
| Automatic OPTIONS | Known path or `OPTIONS *`: 204 with Allow; unknown paths can still produce 404 |

Missing bound fields normally use zero values and are not necessarily errors themselves; conversion or business validation may subsequently reject them. See [Handlers & Parameter Binding](/docs/handlers), [Validation](/docs/validation) and [File Uploads](/docs/uploads) for input rules.

### Returning error is not a panic

A handler may return one `error`. It follows normal return-value rendering: its `Error()` message becomes plain text, **the default status remains 200**, and `PanicProcessor` is not called. Nil and typed-nil errors render an empty body. Do not expose database errors, connection information or internal faults as ordinary business return values.

```go
// @Get("/message")
func message() error {
    return errors.New("application-authored message") // Ordinary 200 text.
}
```

This fragment needs `errors`. Handlers allow at most one return value, not `func() (Result, error)`. `any` and ordinary interface return types are rejected at startup; interfaces implementing `error` are specially allowed. The processor's `any` payload below **does not mean handlers can return any**.

## Exact explicit-abort boundaries

There are two public methods, not `Abort()` or `Aborted()`:

```go
// @Get("/deny")
func deny(c *gbl.Context) {
    c.AbortWithStatusJSON(http.StatusForbidden,
        map[string]string{"error": "forbidden"})
}
```

- Before any status is recorded, an abort status must be **200–999**. Invalid values panic before writing; the requested response is not guaranteed.
- A new response clears stale representation metadata such as length, encoding and digests before writing text/JSON; 304 may retain Etag, and 416 may retain Content-Range.
- 204, 205 and 304 have no body; JSON aborts do not serialize their payload for these statuses.
- After final WriteHeader, even if still staged, or after Write, Flush or Hijack, the existing response stands and the new status/body are ignored. A staged existing status is committed before termination.
- An internal panic unwinds ordinary post-Next code; defers still run.

A normal explicit abort has committed its response and **does not enter PanicProcessor**. However, invalid statuses and abort JSON serialization failures before commit can still reach the outer processor. Aborts cannot unconditionally replace an existing response or guarantee complete delivery: sink errors can leave a partial body.

## PanicProcessor: outer, uncommitted, unhijacked only

The actual public type name is `HTTPStatus`:

```go
type HTTPStatus int
type PanicProcessor func(err any) (any, HTTPStatus)
```

Call `gbl.RegisterPanicProcessor(p)` before Run. It handles recovered values reaching the outer boundary before Write/final Flush and without Hijack, including genuine crashes and some internal request aborts. A recorded final status alone is still replaceable before commit.

| Situation | Enters the processor? |
|---|---|
| Exact `http.ErrAbortHandler` | No; bypass framework logging/processing and re-panic to net/http |
| Other uncommitted handler/middleware panic | Yes |
| Internal parse, binding or validation abort | Can enter while uncommitted and unhijacked |
| Already-written explicit Context abort | No |
| 404/405 and automatic OPTIONS | No; fixed dispatch exits write directly |
| Unimplemented HTTP method | The current implementation produces 501 through an internal panic; it can enter while replaceable |
| Panic after body Write, including an empty write, final Flush, 101 or successful Hijack | No; preserve response and log unexpected panics |
| Local recovery inside SSE Send serialization/writing | No; return an error and use the stream lifecycle |
| Earlier application recovery or panic on another goroutine | Does not automatically reach this boundary |

Only **exact `http.ErrAbortHandler`** is the sentinel: it bypasses framework logging and processors and re-panics to net/http to abort, without generating 500. A `%w` wrapper or a new error with identical text is not that sentinel and follows ordinary panic handling.

Processor `HTTPStatus` values must be **200–999**. Values below 200 or above 999 become 500. Status correction does not sanitize your payload; sensitive text in a 500 response remains sensitive.

The internal request-abort type is unexported. Application code cannot assume it can assert `responseAbort` and read the original status. A processor always returning 500 also turns a binding 400 that reaches it into 500. For predictable business 4xx responses, use explicit aborts or application-defined identifiable error types. Do not promise a single envelope for every framework exit.

## Custom processors must log the original panic themselves

When a processor takes over, the framework **does not perform its default original-panic logging** within that scope. Rendering, diagnostics and disclosure become your responsibility. This complete program logs server-side detail and returns a fixed safe envelope:

```go
package main

import (
    "net/http"
    "runtime/debug"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.RegisterPanicProcessor(func(recovered any) (any, gbl.HTTPStatus) {
        // Keep original detail server-side, not in the client envelope.
        gbl.Error("request panic", "error", recovered,
            "stack", string(debug.Stack()))
        return map[string]any{
            "ok":      false,
            "message": "internal error",
        }, gbl.HTTPStatus(http.StatusInternalServerError)
    })

    gbl.Run()
}

// @Get("/boom")
func boom() string {
    panic("private diagnostic detail")
}

// @Get("/deny")
func deny(c *gbl.Context) {
    c.AbortWithStatusString(http.StatusForbidden, "forbidden")
}
```

`/boom` receives processor-generated 500 JSON, with original information logged by the example itself. `/deny` stays 403 text without invoking the processor. Sensitive diagnostic logs still require access control, redaction and retention policies; see [Logging](/docs/logging).

### Payload rendering

| Payload | Body and Content-Type |
|---|---|
| `string`, byte slice including named types | Raw text/bytes, `text/plain; charset=utf-8`; bytes are not base64-wrapped |
| `error` | Safely obtained `Error()` text; typed-nil errors produce empty text |
| Struct, map, array, non-byte slice | JSON, `application/json; charset=utf-8` |
| Bool, numbers, complex values | Formatted text |
| Pointer | Bounded unwrapping; pointers to composites use JSON |
| Nil, nil pointer | Empty text body |

Unsupported payloads and ordinary JSON encoding failures use fixed text `Reflection Type Identification Exception`; panicking user `Error()` methods also have a safe fallback. Body-forbidden statuses infer media type without serializing the payload. A panic from the processor itself or elsewhere in rendering is caught by a second boundary, logged as `panic rendering panicked`, and answered with a generic 500 only if the response remains replaceable. A committed response cannot be rewritten.

## After commit, preserve the existing response

Write/WriteString attempts, including `Write(nil)`, own the response. A final header-only Flush also prevents processor replacement; 101 commits immediately, and successful Hijack transfers HTTP ownership. Subsequent ordinary unexpected panics are logged without appending another HTTP error body; exact `http.ErrAbortHandler` still bypasses framework logging and re-panics to net/http.

```go
// @Get("/partial")
func partial(w http.ResponseWriter) {
    w.Header().Set("Content-Type", "text/plain; charset=utf-8")
    if _, err := w.Write([]byte("already sent")); err != nil {
        return
    }
    panic("private failure") // Log only; no replacement 500 or JSON envelope.
}
```

`WriteHeader(202)` alone is normally staged. A panic can let the processor replace it with 500, whereas an explicit Context abort preserves 202. Keep these paths distinct; see [ResponseWriter Control](/docs/response-writer).

## Recovery, logging and SSE responsibilities

Middleware defers execute on unwind, but outer rendering may not have happened yet, so they cannot guarantee observing the eventual 500. Earlier application recovery owns the response. Background goroutines require their own recovery; the framework does not recover across goroutines.

SSE `Send` locally recovers serialization and writer panics and returns errors without invoking the global processor. Ordinary encoding errors leave the stream open; serialization panics and I/O failures terminate it. A panic in the handler itself after stream startup reaches outer recovery, but committed headers mean logging only, not replacement. See [Server-Sent Events](/docs/sse).

Continue with [Validation](/docs/validation), [Middleware](/docs/middleware) and [ResponseWriter Control](/docs/response-writer).

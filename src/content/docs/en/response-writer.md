# ResponseWriter Control

Start examples with `go run github.com/gblgo/gbl/cmd/gbl run` (`gbl run` after init). Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

Declare `http.ResponseWriter` on a handler to control the response. GBL injects an unexported, capability-selected public view over a pooled writer that tracks status and size. You do not construct a framework writer or retrieve one through Context fields. Read requests with [Context accessors](/docs/context).

## A minimal manual response

This complete program explicitly controls status, headers and body:

```go
package main

import (
    "io"
    "net/http"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Run()
}

// @Get("/raw")
func raw(w http.ResponseWriter) {
    w.Header().Set("Content-Type", "text/plain; charset=utf-8")
    w.WriteHeader(http.StatusCreated)
    if _, err := io.WriteString(w, "created"); err != nil {
        gbl.Error("manual response failed", "error", err)
    }
}
```

The application checks manual-write errors. Automatic writeback logs sink errors and short writes, but cannot replace a committed response with another HTTP error.

## Automatic writeback and response ownership

| Operation | Commits final headers? | Automatic return-value writeback |
|---|---|---|
| `Header().Set/Add/Del` | No | Preserved |
| First ordinary final `WriteHeader` | Normally stages the status only | Preserved unless the status forbids a body |
| `Write` / `WriteString`, including empty writes | Yes | Stops |
| Supported `Flush` / `FlushError` | Yes | Still permitted when the status allows a body |
| `WriteHeader(101)` | Immediately | Automatic body stops |
| Successful Hijack | Commits a previously staged status; bare Hijack does not invent 200 | All framework HTTP writeback stops |

**Declaring a writer parameter alone does not take over the body.** A handler can record status and still return a framework-serialized result:

```go
// @Get("/created")
func created(w http.ResponseWriter) map[string]string {
    w.WriteHeader(http.StatusCreated)
    return map[string]string{"state": "created"}
}
```

Results are serialized and staged before being written after normal middleware unwinding. If manual Write happened first, the original value remains available through `c.Result()`, but return-value serialization and its side effects are skipped. Flush alone does not skip serialization; automatic body writeback can still follow, but the media type can no longer be refined.

### Write(nil) also takes ownership

```go
// @Get("/empty")
func empty(w http.ResponseWriter) string {
    w.WriteHeader(http.StatusAccepted)
    if _, err := w.Write(nil); err != nil {
        gbl.Error("empty write failed", "error", err)
    }
    return "not written" // Neither written nor serialized.
}
```

Pre-Hijack Write/WriteString attempts mark the response written, including empty writes, failures and body-policy-rejected writes. `Context.IsWritten()` therefore does not mean successfully writing nonzero bytes. WriteHeader/Flush alone leave it false, and the byte count can remain zero.

## Final statuses and 1xx

- Before a status is recorded, `Context.StatusCode()` returns 200.
- Before a final status is recorded, 100–199 except 101 are forwarded immediately without claiming the final status. Multiple informational responses may precede a final response.
- 101 is a final protocol-switch status and commits immediately, rather than behaving like a staged informational response.
- The first 200–999 status normally stages; later WriteHeader calls are ignored, as are calls after commit or Hijack.
- While status recording is still available, codes outside 100–999 panic. Ignored later calls are not necessarily revalidated.
- The first Write or supported Flush commits the recorded status, defaulting to 200. Normal request completion also commits final status.

```go
// @Get("/hints")
func hints(w http.ResponseWriter) string {
    w.Header().Set("Link", "</app.css>; rel=preload; as=style")
    w.WriteHeader(http.StatusEarlyHints) // 103 is sent immediately.
    w.WriteHeader(http.StatusOK)         // 200 is staged.
    return "ready"
}
```

Staging status does not stage everything: Header is the underlying live map, and byte counts reflect actual n values returned by Write. Adjust headers before final commit, even after ordinary WriteHeader, but a second ordinary WriteHeader cannot replace the recorded status. Panic recovery has a separate uncommitted-status replacement path; explicit Context aborts preserve any recorded status. See [Errors & Panics](/docs/errors).

## Body-forbidden statuses and HEAD

GBL explicitly forbids response bodies for 1xx, 204, 205 and 304:

- Automatic results are neither serialized nor written for these final statuses.
- Nonempty manual Write/WriteString first commits status and marks written, then returns `http.ErrBodyNotAllowed` without passing the data to the sink.
- Empty writes still mark written and are forwarded according to the underlying empty-write rules.
- Before committing 205, an application-provided `Content-Length` is removed.
- `Context.Size()` normally reports zero instead of counting an unsent return value.

HEAD is different from a body-forbidden status. Ordinary HEAD handlers or GET fallback can still compute and write logical results; `net/http` suppresses body bytes on a real connection. `Size()` tracks logical bytes and may be nonzero, not actual network body size. Test recorders do not reproduce every real-server behavior.

## Content-Type and headers

For supported return types, the framework sets a provisional media type before the chain runs:

| Return type | Provisional Content-Type |
|---|---|
| String, byte slice, bool, numbers, complex values and pointers to them | `text/plain; charset=utf-8` |
| Type or interface implementing error | `text/plain; charset=utf-8` |
| Struct, map, array, non-byte slice and pointers to composites | `application/json; charset=utf-8` |
| No return value | None initially; normal completion uses the plain-text default when no explicit media type exists |

Handlers cannot return `any` or ordinary interfaces, so “all interface returns default to JSON” is not a rule. Before commit, runtime serialization refines Content-Type only if it is empty or still equals the provisional type; a different application-selected type survives. For example, a nil pointer to a composite produces empty text, but an early Flush has already committed the provisional JSON type and prevents correction.

```go
// @Get("/page")
func page(w http.ResponseWriter) string {
    w.Header().Set("Content-Type", "text/html; charset=utf-8")
    return "<h1>Hello</h1>"
}
```

Use Header's Set/Add/Del. Direct map keys must use `http.CanonicalHeaderKey` casing. Mutating the live map after commit cannot rewrite headers already sent.

## Optional capabilities and public views

For ordinary `http.ResponseWriter` parameters, the public view exposes `http.Flusher`, `http.Hijacker` and `http.Pusher` only according to actual underlying capabilities, including its Unwrap chain. **Do not assume all three assertions always succeed.** HTTP/1, HTTP/2 and custom test writers differ; an interface being present does not guarantee an operation succeeds.

```go
// @Get("/push")
func push(w http.ResponseWriter) string {
    if pusher, ok := w.(http.Pusher); ok {
        if err := pusher.Push("/app.css", nil); err != nil {
            gbl.Warn("push unavailable", "error", err)
        }
    }
    return "ready"
}
```

### Combined interface parameters

Handlers can declare an interface combining ResponseWriter with supported optional methods. The static shape is checked at startup:

```go
type StreamingWriter interface {
    http.ResponseWriter
    http.Flusher
}

// @Get("/stream")
func stream(w StreamingWriter) {
    w.Header().Set("Content-Type", "text/plain; charset=utf-8")
    if _, err := io.WriteString(w, "connected\n"); err != nil {
        return
    }
    if err := http.NewResponseController(w).Flush(); err != nil {
        gbl.Error("flush failed", "error", err)
    }
}
```

The current implementation unions static requirements into the view's interface shape. This is **not a guarantee of automatic request-time 501 rejection** when the underlying writer lacks a capability. Flush/Hijack/Push can return `http.ErrNotSupported`; errorless `Flush()` cannot report failure. For explicit protocol-aware handling, prefer an ordinary writer parameter, probe capabilities and use error-returning controls. Handlers requiring unsupported extra methods or concrete writer types fail startup.

Public views also support `io.StringWriter` and `io.ReaderFrom`. Their paths preserve status and byte accounting: `ReadFrom` copies through framework `Write`, without bypassing tracking or promising underlying ReaderFrom, sendfile or zero-copy. An empty reader causing no Write does not automatically take ownership and is not equivalent to `Write(nil)`.

## ResponseController and Unwrap

Use `http.NewResponseController(w)` for Flush, Hijack, SetWriteDeadline, SetReadDeadline or EnableFullDuplex. Test unsupported operations with `errors.Is(err, http.ErrNotSupported)`. The controller searches the wrapper chain, but not every protocol supports every operation.

```go
// @Get("/deadline")
func deadline(w http.ResponseWriter) {
    controller := http.NewResponseController(w)
    if err := controller.SetWriteDeadline(time.Now().Add(30 * time.Second)); err != nil {
        gbl.Error("deadline unavailable", "error", err)
        return
    }
    w.Header().Set("Content-Type", "text/plain; charset=utf-8")
    if _, err := io.WriteString(w, "connected\n"); err != nil {
        return
    }
    if err := controller.Flush(); err != nil {
        gbl.Error("flush failed", "error", err)
    }
}
```

This fragment needs `io`, `net/http` and `time`. **Unwrap is for controller capability discovery, not application access to a raw writer.** The current public view unwraps to the framework writer, which unwraps to its underlying writer; the current source has no separate control-only view preventing continued access to the raw sink. Do not manually peel wrappers to write responses or probe intermediate wrappers' apparent “all-capability” interfaces. Doing so bypasses status tracking, ownership, CORS commit policy and connection tracking. Perform response operations through the injected view.

## CORS commit policy

When CORS is configured, its outer writer restores policy-owned headers and Vary dimensions at final WriteHeader/101, Write/WriteString or Flush commit. A handler cannot bypass allowed-origin, credentials or exposed-header policy by changing the live map; disallowed policy headers may be cleared. `ReadFrom` goes through Write to preserve enforcement, and an empty reader does not commit policy early. See [CORS](/docs/cors).

## Hijack and connection lifetime

Successful Hijack transfers the connection to the application. Bare Hijack does not first send an implicit 200; a previously recorded final status is committed first. Failure does not imply transferred ownership: always check the error.

```go
// @Get("/connection")
func connection(w http.ResponseWriter) {
    conn, buffered, err := http.NewResponseController(w).Hijack()
    if err != nil {
        gbl.Warn("hijack unavailable", "error", err)
        return
    }
    defer conn.Close()
    // Implement the full handshake, deadlines and I/O loops here.
    // buffered may already contain client data; do not discard it.
    _ = buffered
}
```

- After success, automatic HTTP writeback stops; later Write/WriteString, Flush or Hijack return `http.ErrHijacked`.
- The application closes the connection, sets deadlines and stops its goroutines/protocol resources.
- GBL tracks successfully hijacked connections, removes them on application Close and closes remaining tracked connections after successful Shutdown. Ordinary `http.Server.Shutdown` does not itself wait for these protocol tasks.
- GBL does not implement WebSocket; integrate an application-selected library using standard Hijacker.

## Compression and pooling

The [compression policy](/docs/compression) installed by `SetCompress` processes only uncommitted staged results. Manual Write, Flush, body-forbidden responses and SSE streams do not use that staged compression; recording status alone still allows result compression. Do not use nonexistent `gbl.Compress` APIs.

Writer views, internal writers and Context are pooled after full request unwinding. Never keep them globally, cache them or capture them in goroutines beyond the request. Ordinary response writing is not safe for concurrent application use. Use [SSEWriter](/docs/sse) for concurrent event sends, not concurrent ordinary writer calls.

Continue with [Errors & Panics](/docs/errors), [Context](/docs/context) and [Server-Sent Events](/docs/sse).

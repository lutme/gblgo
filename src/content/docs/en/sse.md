# Server-Sent Events

Start examples with `go run github.com/gblgo/gbl/cmd/gbl run` (`gbl run` after init). Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

GBL includes Server-Sent Events. Declaring `gbl.SSEWriter` on a GET handler makes the framework manage headers, flushing, automatic heartbeats, per-frame write deadlines and cancellation notifications. Business code generates events, checks Send errors and exits promptly. SSE is a one-way server-to-client text stream, not WebSocket.

## Your first event stream

This complete Go program sends one JSON event per second:

```go
package main

import (
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Run()
}

// @Get("/events/:topic")
func events(s gbl.SSEWriter, topic string) {
    started := time.Now()
    s.OnError(func(err error) {
        gbl.Warn("stream failed", "topic", topic, "error", err)
    })
    s.OnComplete(func() {
        gbl.Info("stream complete", "topic", topic,
            "duration", time.Since(started))
    })

    ticker := time.NewTicker(time.Second)
    defer ticker.Stop()
    for {
        select {
        case <-s.Done():
            return
        case now := <-ticker.C:
            event := map[string]any{
                "topic": topic,
                "at":    now.Format(time.RFC3339),
            }
            if err := s.Send(event); err != nil {
                return
            }
        }
    }
}
```

Browsers use standard `EventSource`:

```javascript
const events = new EventSource("/events/news")
events.onmessage = (event) => {
  console.log(JSON.parse(event.data))
}
// On page/component teardown:
// events.close()
```

EventSource sends GET and cannot freely set headers such as Authorization like fetch. Use validated cookie sessions or application-designed connection credentials; do not put long-lived secrets in queries that may be logged. Cross-origin connections also need correct [CORS and credential policies](/docs/cors).

## Startup constraints and HEAD

- SSEWriter can be registered **only on GET routes**; other methods fail startup.
- The handler **must have no return value**. Returns are rejected, not silently ignored; send every business event through Send.
- **Do not combine SSEWriter with `http.ResponseWriter` or a combined response writer interface**, avoiding competing response ownership.
- `*gbl.Context` and ordinary business parameters are allowed; path/query binding and Validatable checks still apply.
- Binding and validation complete before stream startup. Failures can produce ordinary 400 responses or reach a custom processor while replaceable; the handler has not run.
- GET automatic binding does not read the body, including on SSE routes.
- When all explicit HEAD routes miss, HEAD can borrow a GET SSE route. After binding/validation, the framework sets SSE headers and commits 200, **without invoking the business SSE handler or starting heartbeats**. It does not enter an endless loop and rely on net/http to suppress the body.
- Global middleware injected with `gbl.Use` in main still applies. Package `@Group` is only a path prefix, without group middleware; see [Routing](/docs/routing).

```go
// @Get("/prices/:symbol")
func prices(s gbl.SSEWriter, symbol string) {
    if err := s.Send(map[string]string{"symbol": symbol}); err != nil {
        return
    }
}
```

## The SSEWriter interface

```go
type SSEWriter interface {
    Send(v any) error
    Done() <-chan struct{}
    OnError(func(error))
    OnComplete(func())
}
```

Its implementation is unexported. Do not attempt to obtain `c.Writer` or manually flush SSE. For custom protocol fields, use a separate ordinary writer route.

## Send data and framing

`Send` serializes one value, builds a complete event, writes it and flushes immediately. A successful return does not prove the browser or network consumed the event; it means the framework write/flush reported no error.

| Value | Data content |
|---|---|
| String, byte slice | Text/raw bytes normalized according to SSE text rules |
| Bool, integers, floats, complex values | Text according to ordinary return-value conversion |
| Value implementing error | Error message; nil/typed-nil errors become empty data |
| Struct, map, array, non-byte slice | JSON; nested byte slices still follow JSON encoding rules |
| Nil or nil pointer | Empty data |

Send accepts any values, unlike the restriction against ordinary `any` handler returns; see [Errors & Panics](/docs/errors).

### Multiline data, UTF-8 and trailing newlines

Text and byte frames replace invalid UTF-8 with the Unicode replacement character, normalize CRLF and bare CR to LF, and prefix every line with `data:`. A trailing newline becomes a final empty data line:

```go
if err := s.Send("first\r\nsecond\r"); err != nil {
    return
}
```

The frame below shows newlines as `\n`; the final data line is empty:

```text
data: first\ndata: second\ndata: \n\n
```

Each Send emits one data event without `event:`, `id:` or `retry:`. Sending `"id: 42"` produces data, not a protocol field. The framework does not provide event IDs, Last-Event-ID replay or business catch-up after disconnection. Design application storage/recovery semantics, or construct custom SSE frames through an [ordinary ResponseWriter](/docs/response-writer).

## Startup, heartbeats and write deadlines

After terminal binding/validation, the framework:

1. Sets `Content-Type: text/event-stream` and `Cache-Control: no-cache`.
2. Sets a finite write deadline.
3. Commits and flushes final headers, normally with default status 200.
4. Starts the automatic heartbeat goroutine.
5. Invokes the business handler.

The browser therefore need not wait for the first business event to connect. Middleware that already recorded or committed a response changes this clean default startup; do not preemptively write an SSE route's response.

### Automatic heartbeats are not idle-only

The default heartbeat is the comment `: ping\n\n`, which does not trigger browser onmessage. It runs **periodically even while business events are flowing**. Heartbeats and business frames share a write lock and do not interleave.

| WriteTimeout | Heartbeat interval | Deadline for each write |
|---|---|---|
| Positive | `max(100ms, min(WriteTimeout/2, 15s))` | Current time + WriteTimeout |
| Zero or nonpositive | 15s | Current time + the 30s SSE default |

See [Configuration](/docs/configuration) for configuration validation. The 100ms floor avoids heartbeat busy loops for extremely short timeouts; WriteTimeout below 200ms may expire before the next heartbeat and is unsuitable for long-lived connections.

Startup Flush, each business frame and each heartbeat renew the deadline before writing. This bounds an individual write/flush, not the entire stream lifetime, and does not bound application serialization functions or business-code execution.

**The underlying writer must support Flush and SetWriteDeadline.** Unsupported deadlines are not silently ignored: startup fails. Ordinary httptest.ResponseRecorder supports Flusher but lacks deadline support and is not a complete SSE test sink by itself; a test wrapper must implement the required controller capabilities.

### Startup failures

| Phase | Behavior |
|---|---|
| Binding/validation failure | No stream startup or handler invocation; ordinary request error policy |
| Deadline/Flush failure before commit | Logs `SSE startup failed`; default ordinary 500, with custom processing possible for a still-replaceable panic |
| Failure after Flush committed headers | Preserve the committed response and finish processing; it cannot become an ordinary 500 |
| Cancellation or Shutdown before startup | Exit as cancellation and skip the handler, not as a runtime stream fault |

Without handler invocation, business code cannot register OnError/OnComplete; callbacks do not replace startup HTTP errors. Partial commit does not guarantee immediate TCP closure or delivery of a complete frame. Applications and proxies should handle stream termination accordingly.

## Error paths and local recovery

Check every Send error, particularly in loops and concurrent goroutines:

| Situation | Stream and callbacks |
|---|---|
| Ordinary serialization error, such as a channel or invalid JSON value | Return error without writing that event; keep stream open; no OnError |
| Exact `http.ErrAbortHandler` panic | Bypass local error conversion, framework logging and processors; re-panic. Use this sentinel only on the request goroutine to reach net/http's abort boundary |
| Other panic in user Error/MarshalJSON or serialization code, including panic(nil) | Locally recover as `SSE value serialization panicked`, terminate the stream, log failure and notify OnError |
| Deadline, Write, short write, Flush error or writer panic | Terminate, retaining the first failure for OnError; already-written bytes cannot be rolled back |
| Already-observed request cancellation or Shutdown | Return cancellation cause; do not treat normal cancellation as an OnError fault |
| Send after closing starts | Return cancellation/terminal error without further writes |

Local Send recovery **does not call RegisterPanicProcessor**, even when Send runs on another goroutine. An ordinary serialization-panic error is a fixed marker, not the original panic detail. Exact `http.ErrAbortHandler` re-panics rather than becoming this error; do not use it on a sending goroutine. Wrapped or same-text errors follow ordinary panic handling.

Disconnect and I/O can race. If cancellation has already been observed, it takes precedence without OnError. If I/O is first classified as a fault, OnError can run. Do not use OnError alone to detect disconnects. A panic in the handler itself after startup reaches the outer request boundary, but committed headers mean logging only, not a second HTTP response.

## Concurrent Send and complete frames

SSEWriter supports concurrent Send. Each call serializes independently, then writes serially with other business frames and heartbeats. Complete frames do not interleave, but **goroutine start order does not determine send order**. Use a single sending loop or application ordering when business sequence matters.

```go
// @Get("/batch")
func batch(s gbl.SSEWriter) {
    var wg sync.WaitGroup
    for i := 0; i < 3; i++ {
        wg.Add(1)
        go func(index int) {
            defer wg.Done()
            if err := s.Send(map[string]int{"index": index}); err != nil {
                gbl.Warn("batch send failed", "error", err)
            }
        }(i)
    }
    wg.Wait() // Do not exit early or pass Context to send goroutines.
}
```

This fragment needs `sync`. Callers must still protect mutable maps, slices and custom payload objects. Concurrent Send safety does not make concurrent payload mutation safe. Cleanup rejects new sends and drains in-flight Send before recycling the writer; indefinitely blocked application serialization can still block cleanup.

## Done and business termination

Done closes on request cancellation/disconnect, stream faults, handler exit including panic unwinding, or framework Shutdown. It is a notification, not a goroutine killer, database cancellation mechanism or ticker stopper.

- Long-lived loops must observe Done and inspect Send errors.
- The handler must return promptly. A handler remaining blocked after Done closes obstructs request cleanup and Shutdown.
- The application manages tickers, subscriptions, workers and resources; pass appropriate cancellation contexts to external operations.
- `c.Context()` is the incoming request context, not the SSE lifetime merged with engine shutdown. Use Done to observe stream shutdown.
- Do not keep writing after handler return or use SSEWriter as a cross-request broadcast object.

## Lifecycle callbacks

### OnError

The **first stream fault** is retained and reported at most once when a callback exists. Notification runs asynchronously after termination and in-flight Send drain; handler exit is not required. Late registration can also receive the retained fault after drain. Ordinary serialization errors, normal completion and already-observed cancellation do not trigger it. Faults after successful startup are logged even without a callback.

### OnComplete

Runs asynchronously once **after the handler exits and in-flight sends drain**, for normal completion, cancellation or failure. A fault alone does not complete a handler that has not exited. Late registration supports the retained completion state.

### Concurrency and safety

- The callbacks are not mutually exclusive, but asynchronous scheduling **does not guarantee their execution order**.
- Registration stores the current callback; registering again after notification does not repeat that callback kind.
- Callbacks can run concurrently. Logging and shared data must be concurrency-safe, and callbacks should return promptly.
- Callbacks **must not call Send**, capture ordinary writers or retain pooled Context. Capture copied application values such as topic, ID and start time instead.
- User callback panics are locally recovered and logged, without the global processor. Failures in custom loggers follow the logging component's separate policy.

## Shutdown, compression and proxies

Shutdown cancels SSE lifetime before waiting for active requests. Handlers observing Done can stop and return. A Shutdown timeout bounds waiting; it does not forcibly stop business code ignoring Done. See [Lifecycle](/docs/lifecycle).

SSE flushes at startup and writes frames directly. `SetCompress` skips this staged-response compression path rather than accumulating the whole stream in memory. Deferred access logging covers unwind failures and measures the whole stream lifetime; first-frame latency and per-event metrics need application instrumentation. See [Middleware](/docs/middleware).

Proxies may still buffer events, apply short idle timeouts or limit connections. Validate prompt headers, passing heartbeats, cancellation and shutdown drain against a real server and proxy before deployment. Browser reconnection does not imply automatic business replay. Call EventSource.close when the connection is no longer needed.

Continue with [ResponseWriter Control](/docs/response-writer), [Errors & Panics](/docs/errors) and [File Uploads](/docs/uploads).

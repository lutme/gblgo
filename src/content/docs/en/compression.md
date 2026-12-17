# Compression

Configure one engine-wide gzip policy with `SetCompress(level int)`. Internally it joins the global route middleware chain and checks/replaces the staged body while unwinding `c.Next()` after the handler returns. It is not a compression middleware you install through `Use` or `GroupUse`; there is no group-scoped or stacked policy API.

## Installation and levels

Configuration fragment inside `main`, before `Run`:

```go
gbl.SetCompress(gbl.DefaultCompression)
```

Without this call there is no automatic gzip. Call at most once: the first call claims its slot before validation, including invalid levels. Invalid levels, a second call, and calls after the `Run` claim log an error and panic, rather than silently ignoring invalid configuration.

| Constant | Value | Meaning |
|---|---|---|
| `HuffmanOnly` | -2 | Huffman coding only |
| `DefaultCompression` | -1 | Standard-library gzip's balanced default, recommended |
| `NoCompression` | 0 | **Still emits gzip framing**, store-only without deflate compression |
| `BestSpeed` | 1 | Favor speed |
| `BestCompression` | 9 | Favor compression ratio at a higher CPU cost |

Every integer from -2 through 9 is valid, including 2–8. GBL re-exports these constants, so importing `compress/gzip` is unnecessary. `NoCompression` does not disable the policy: eligible responses retain store-only gzip even when it is larger.

## Conditions for actual body replacement

Checks prioritize response ownership and body size before negotiation and MIME parsing. All of these conditions must hold:

| Condition | Meaning |
|---|---|
| The compression layer executes | The request reaches the route's global middleware chain without an outer layer bypassing it |
| A normal result is staged | The handler produced a result and the chain is not stopped |
| Nothing has been written or flushed | Body replacement remains safe |
| Status allows a body | Bodyless statuses are skipped; 206 Partial Content is skipped |
| At least 1024 body bytes | Bytes, not characters; smaller bodies avoid negotiation/MIME parsing |
| Client accepts gzip | `gzip` / `x-gzip`, or a valid positive wildcard fallback |
| Final Content-Type is compressible | Uses the response header after the handler, not a provisional MIME type |
| No Content-Encoding | Already-encoded responses are skipped, even for another encoding or identity |
| gzip succeeds and is smaller | Ordinary levels require strictly smaller output; `NoCompression` is the exception |

Direct body writes through an injected `http.ResponseWriter`, Abort rejections, SSE / Flush, handlers without a returned result, stopped chains, binary MIME types, and small bodies are not transformed by this staged-body mechanism. Setting headers and returning a string is not itself a direct body write.

### Supported Content-Type values

All `text/*`, plus `application/json`, `application/xml`, `application/javascript`, `application/x-javascript`, `application/xhtml+xml`, `application/rss+xml`, `application/atom+xml`, `application/svg+xml`, and `image/svg+xml`.

MIME comparisons ignore case and parameters. Empty types, JPEG/PNG, audio/video, PDF, and `application/octet-stream` are skipped. Arbitrary `application/*+json` / `+xml` types are not automatically included.

### Accept-Encoding negotiation

Repeated field lines are supported; tokens are case-insensitive. q values must be 0–1 with at most three fractional digits. Negatives, values above 1, NaN, duplicate q parameters, and malformed values refuse compression. Explicit gzip / x-gzip entries override wildcards; any explicit refusal conservatively refuses gzip.

| Request header | Result if otherwise eligible |
|---|---|
| `gzip` / `X-GZIP` | Accepted |
| `*;q=0.5` | Accepted without an explicit gzip entry |
| `gzip;q=0, *;q=1` | Refused |
| `*;q=0, gzip;q=1` | Accepted |
| `gzip;q=1, x-gzip;q=0` | Refused |
| `gzip;q=NaN` / `gzip;q=1.001` | Refused |
| Header absent, or only `br` | Not compressed |

## Response headers and caches

Every response that **actually passes through the compression layer** gains `Vary: Accept-Encoding`, compressed or not, preserving other Vary tokens. Requests bypassing the route chain or stopped by an outer layer do not necessarily gain it, including CORS preflights and some routing errors.

Successful replacement:

- Sets `Content-Encoding: gzip`.
- Removes length, digest, and range metadata tied to the original bytes, including Content-Length; existing Content-Range is specially preserved for 416.
- Weakens a strong ETag; existing weak ETags remain weak.
- Uses pooled writers/buffers to reduce repeated allocations, without promising allocation-free compression.

## Complete runnable example

Save as `main.go` in a module depending on GBL, then run `go run .`.

```go
package main

import (
    "strings"
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Use(func(c *gbl.Context) {
        start := time.Now()
        c.Next()
        gbl.Info("access", "path", c.Path(), "size", c.Size(),
            "cost", time.Since(start))
    })
    gbl.SetCompress(gbl.DefaultCompression)
    gbl.Get("/large", func() string { return strings.Repeat("hello gbl\n", 512) })
    gbl.Get("/small", func() string { return "ok" })
    gbl.Run()
}
```

Verify, using `curl.exe` in Windows PowerShell:

```bash
curl -i --compressed http://localhost:9801/large
curl -i --compressed http://localhost:9801/small
curl -i http://localhost:9801/large -H "Accept-Encoding: gzip;q=0, *;q=1"
```

The first response should advertise gzip; curl decodes the displayed body. The second is not compressed but still varies on encoding. The third refuses gzip.

## Middleware order and operations

`SetCompress` appends global middleware at its call position and follows onion ordering. Register an access logger with `Use` before setting compression to observe the post-compression logical size during response unwinding. `c.Size()` does not measure network bytes; HEAD's logical size need not equal its transmitted body.

Authentication that terminates outside compression bypasses the compression layer. Directly-written rejection bodies are not staged replacements anyway. CORS always wraps the engine outside this chain, and preflights bypass compression. If a reverse proxy also compresses, choose the responsible layer and verify cache keys and existing encodings. This API is not a streaming compressor.

Related: [CORS](/docs/cors), [Middleware](/docs/middleware), [Logging](/docs/logging), [Lifecycle](/docs/lifecycle), and [Deployment](/docs/deployment).

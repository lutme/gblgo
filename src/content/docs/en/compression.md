# Compression

Start examples with `go run github.com/gblgo/gbl/cmd/gbl run` (`gbl run` after init). Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

Configure one engine-wide gzip policy with `SetCompress(level int)`. Internally it joins the global route middleware chain and checks/replaces the staged body while unwinding `c.Next()` after the handler returns. It is not a standalone compression middleware to pass to `Use`; there is no group-scoped or stacked policy API.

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

First determine whether the framework still owns an automatic response. Without these ownership conditions, negotiation does not take it over or turn it into 406:

| Condition | Meaning |
|---|---|
| The compression layer executes | The request reaches the route's global middleware chain without an outer layer bypassing it |
| A normal result is staged | The handler produced a result and the chain is not stopped |
| Uncommitted, unhijacked, non-streaming | No body Write or Flush; replacement remains safe |
| Status allows a body and is not partial | Skip body-forbidden statuses and 206 Partial Content |
| No Content-Encoding | Already-encoded responses are skipped, even for another encoding or identity |

**When identity is acceptable**, also require at least 1024 body bytes, acceptable gzip, a compressible final Content-Type, and successful gzip output strictly smaller than the body. `NoCompression` does not require smaller output. Size means bytes, not characters; MIME uses the header after the handler. Small, noncompressible or non-beneficial bodies normally stay identity.

**When identity is refused**, acceptable gzip must be used even for small bodies, MIME types outside the compressible list or larger compressed output. If neither identity nor gzip is acceptable, or required gzip generation fails, the framework-owned automatic response becomes **406 with an empty body**.

Direct writes through an injected `http.ResponseWriter`, committed Abort responses, SSE / Flush, handlers without returned results, stopped chains, already-encoded, hijacked, partial and body-forbidden responses retain ownership. Not every response becomes 406. Setting headers and returning a string is not itself a direct body write.

### Supported Content-Type values

All `text/*`, plus `application/json`, `application/xml`, `application/javascript`, `application/x-javascript`, `application/xhtml+xml`, `application/rss+xml`, `application/atom+xml`, `application/svg+xml`, and `image/svg+xml`.

MIME comparisons ignore case and parameters. When identity is acceptable, empty types, JPEG/PNG, audio/video, PDF and `application/octet-stream` skip optional compression. Arbitrary `application/*+json` / `+xml` types are not automatically included. When identity is refused, acceptable gzip bypasses this MIME list.

### Accept-Encoding negotiation

Repeated field lines are supported; tokens are case-insensitive. q values must be 0–1 with at most three fractional digits. Negatives, values above 1, NaN, duplicate q parameters, and malformed values refuse compression. Explicit gzip / x-gzip entries override wildcards; any explicit refusal conservatively refuses gzip.

Identity is acceptable by default; explicit `identity;q=0` or a malformed identity weight refuses it. Without explicit identity, a refusing `*` can also refuse identity. Negotiation does not select other encodings such as br.

| Request header | Result while the framework owns an automatic response |
|---|---|
| `gzip` / `X-GZIP` | Accept gzip; identity remains available and optional compression conditions apply |
| `*;q=0.5` | Accept gzip without an explicit entry; identity remains available |
| `gzip;q=0, *;q=1` | Refuse gzip; retain identity |
| `*;q=0, gzip;q=1` | Refuse identity; force gzip |
| `identity;q=0, gzip;q=1` | Force gzip regardless of size/MIME/benefit |
| `identity;q=0, gzip;q=0` / `*;q=0` | Empty 406 |
| `gzip;q=1, x-gzip;q=0` | Refuse gzip; retain identity by default |
| `gzip;q=NaN` / `gzip;q=1.001` | Refuse gzip; retain identity by default |
| Header absent, or only `br` | Retain identity without compression |

## Response headers and caches

Every response that **actually passes through the compression layer** gains `Vary: Accept-Encoding`, compressed or not, preserving other Vary tokens. Requests bypassing the route chain or stopped by an outer layer do not necessarily gain it, including CORS preflights and some routing errors.

Successful replacement:

- Sets `Content-Encoding: gzip`.
- Removes length, digest, and range metadata tied to the original bytes, including Content-Length; existing Content-Range is specially preserved for 416.
- Weakens a strong ETag; existing weak ETags remain weak.
- Uses pooled writers/buffers to reduce repeated allocations, without promising allocation-free compression.

## Complete runnable example

Save as `main.go` in a module depending on GBL, then run `go run github.com/gblgo/gbl/cmd/gbl run`.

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
    gbl.Run()
}

// @Get("/large")
func large() string { return strings.Repeat("hello gbl\n", 512) }

// @Get("/small")
func small() string { return "ok" }
```

Verify, using `curl.exe` in Windows PowerShell:

```bash
curl -i --compressed http://localhost:9801/large
curl -i --compressed http://localhost:9801/small
curl -i http://localhost:9801/large -H "Accept-Encoding: gzip;q=0, *;q=1"
curl -i --compressed http://localhost:9801/small -H "Accept-Encoding: identity;q=0, gzip;q=1"
curl -i http://localhost:9801/small -H "Accept-Encoding: identity;q=0, gzip;q=0"
```

The first response should advertise gzip; curl decodes the displayed body. The second is not compressed but still varies on encoding. The third refuses gzip and retains identity. The fourth forces gzip even for the small body. The fifth is an empty 406.

## Middleware order and operations

`SetCompress` appends global middleware at its call position and follows onion ordering. Register an access logger with `Use` before setting compression to observe the post-compression logical size during response unwinding. `c.Size()` does not measure network bytes; HEAD's logical size need not equal its transmitted body.

Authentication that terminates outside compression bypasses the compression layer. Directly-written rejection bodies are not staged replacements anyway. CORS always wraps the engine outside this chain, and preflights bypass compression. If a reverse proxy also compresses, choose the responsible layer and verify cache keys and existing encodings. This API is not a streaming compressor.

Related: [CORS](/docs/cors), [Middleware](/docs/middleware), [Logging](/docs/logging), [Lifecycle](/docs/lifecycle), and [Deployment](/docs/deployment).

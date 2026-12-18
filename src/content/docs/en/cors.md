# CORS

Start examples with `go run github.com/gblgo/gbl/cmd/gbl run` (`gbl run` after init). Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

CORS grants browsers permission to read cross-origin responses. It is **not authentication, authorization, or CSRF protection**. A disallowed ordinary cross-origin request can still execute a handler and cause side effects. Protect business operations with your own authentication, authorization, and anti-forgery policy.

## One configuration for the whole engine

API signature:

```go
func SetCorsConfig(cc *CorsConfig)
```

CORS is disabled if you never call it. A first `nil` call also disables it, but consumes the slot: you cannot subsequently enable it. A non-nil policy wraps the entire routing engine at `Run`. It is not a `HandlerFunc`, cannot be passed to `Use`, and has no group-scoped or stacked policy API.

- Install at most once, before the first `Run` claim.
- Invalid first calls claim the slot before validation. Invalid, repeated, and frozen-state calls log an error and panic.
- The engine keeps a private deep copy, including all four slices. Caller mutations do not change policy.
- List entries are trimmed; methods are also uppercased, then validated.

## CorsConfig fields and zero values

| Field | Type | Zero value and meaning |
|---|---|---|
| `AllowedOrigins` | `[]string` | An empty list permits no nonempty Origin; `"*"` permits unrestricted origins |
| `AllowedMethods` | `[]string` | An empty list permits no cross-origin methods; GET / POST defaults are not added |
| `AllowedHeaders` | `[]string` | Preflight request-header allow-list; an empty list accepts no nonempty requested header names |
| `ExposedHeaders` | `[]string` | Additional browser-readable response headers; empty omits Expose-Headers |
| `AllowCredentials` | `bool` | False by default; controls `Access-Control-Allow-Credentials: true` |
| `MaxAge` | `time.Duration` | Zero omits Max-Age; positive durations round up to seconds; negative is invalid |

`&gbl.CorsConfig{}` is not an allow-all policy. Browser-safelisted response headers do not require `ExposedHeaders`.

### Origin and HTTP token validation

After trimming, each allowed origin must be nonempty and contain no internal whitespace, ASCII control bytes, DEL, or commas. The implementation **does not fully parse URLs** or normalize paths, default ports, or schemes.

Use the origin browsers actually send, such as `https://app.example.com` or `http://localhost:5173`, without a path or trailing slash. Only the complete value `"*"` is a wildcard: `https://*.example.com` does not match subdomains. `"null"` is an ordinary matching value; allow it only after considering its risks.

Methods and header names must be nonempty HTTP tokens, without invalid characters such as spaces or colons. Origin/method/header allow-list matching is case-insensitive but whole-value-based, with no URL-equivalence conversion.

### Credentials and wildcards

| Combination | Result |
|---|---|
| `AllowCredentials=true`, Origins contains `"*"` | Startup error |
| `AllowCredentials=true`, Methods contains `"*"` | Startup error |
| `AllowCredentials=true`, Headers contains `"*"` | Startup error |
| `AllowCredentials=false`, those lists use `"*"` | Supported, with an Authorization request-header exception |
| `AllowCredentials=true`, ExposedHeaders contains `"*"` | Accepted with WARN; browsers treat it as a literal header name in credentialed mode, so list headers explicitly |

Even without credentials, `AllowedHeaders: []string{"*"}` does **not automatically permit `Authorization`**: list it explicitly. `AllowCredentials` does not validate cookies or tokens. Frontend credentials mode and cookie SameSite/Secure behavior remain browser/application concerns.

## Complete example: a credentialed frontend

Save as `main.go` in a module depending on GBL and run `go run github.com/gblgo/gbl/cmd/gbl run`. This demonstrates CORS only, not authentication.

```go
package main

import (
    "net/http"
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.SetCorsConfig(&gbl.CorsConfig{
        AllowedOrigins:   []string{"http://localhost:5173", "https://app.example.com"},
        AllowedMethods:   []string{http.MethodGet, http.MethodPost},
        AllowedHeaders:   []string{"Content-Type", "Authorization"},
        ExposedHeaders:   []string{"X-Request-Id"},
        AllowCredentials: true,
        MaxAge:           time.Hour,
    })
    gbl.Run()
}

// @Get("/health")
func health(w http.ResponseWriter) string {
    w.Header().Set("X-Request-Id", "demo")
    return "ok"
}
```

### Independent alternative: a public credential-free API

This fragment **replaces the previous SetCorsConfig call**, not a second call:

```go
gbl.SetCorsConfig(&gbl.CorsConfig{
    AllowedOrigins: []string{"*"},
    AllowedMethods: []string{http.MethodGet},
})
```

## Preflights versus ordinary requests

The outer layer first checks `Origin`. With a nonempty Origin, `OPTIONS` plus a nonempty `Access-Control-Request-Method` is handled as a CORS preflight.

| Request | Behavior | Reaches routing and user middleware? |
|---|---|---|
| No Origin | No CORS permission to evaluate; delegate to the engine, even with preflight-related fields | Yes, subject to normal routing |
| Preflight, origin denied | 403, `CORS origin not allowed` | No |
| Preflight, method denied | 403, `CORS method not allowed` | No |
| Preflight, header denied | 403, `CORS header not allowed` | No |
| Preflight, permitted | 204 with allowed methods and optional allowed headers / Max-Age | No |
| Ordinary request, origin and method permitted | Set Allow-Origin and optional Credentials / Expose-Headers, then delegate | Yes |
| Ordinary request, origin or method denied | Still delegate; clear application-supplied CORS policy headers at commitment | Yes |
| Ordinary OPTIONS without Request-Method | Not a CORS preflight; route normally | Yes, subject to normal routing |

Preflights do not require a registered route at that path and do not invoke its handler, authentication middleware, access logger, or compression. Delegation to the engine does not guarantee middleware execution: routing errors can return first.

**Do not exempt all business OPTIONS requests from authentication just because CORS preflights bypass middleware.** Cross-origin permission proves no user authorization. Disallowed ordinary requests still execute; the browser only restricts JavaScript reading the response.

Preflight header checks support repeated field lines and comma lists, with at most 128 tokens, including empty tokens in the count. Exceeding this returns 403. `AllowedHeaders` primarily governs preflights, not server-side filtering of ordinary request headers.

## Response headers and caching

- A matching explicit origin is echoed back; unrestricted origins return literal `*`.
- Every request through the CORS wrapper gains `Vary: Origin`; preflight-related responses additionally vary on `Access-Control-Request-Method` and `Access-Control-Request-Headers`, including denials.
- `MaxAge=500*time.Millisecond` emits `1`; zero omits it. Browsers retain their own cache limits.
- Permitted ordinary responses restore policy-owned Origin / Credentials / Expose-Headers at final WriteHeader / Write / Flush boundaries, even after middleware changes.
- Ordinary responses with a denied origin or method clear canonical CORS policy headers at commitment.
- Use `Header.Set` / `Add` / `Del`. Direct map keys must use `http.CanonicalHeaderKey` casing; noncanonical keys are outside this guarantee.

## Verify with curl

Keep the example server running and execute these in another terminal:

```bash
curl -i -X OPTIONS http://localhost:9801/health -H "Origin: http://localhost:5173" -H "Access-Control-Request-Method: GET" -H "Access-Control-Request-Headers: Authorization"
curl -i http://localhost:9801/health -H "Origin: http://localhost:5173"
curl -i http://localhost:9801/health -H "Origin: https://denied.example"
```

Use `curl.exe` in Windows PowerShell. The first returns 204; the second includes origin and credentials permission; the third can still return `ok`, without cross-origin permission. curl is not a browser and does not enforce browser CORS reading restrictions.

Related: [Configuration](/docs/configuration), [Middleware](/docs/middleware), [Compression](/docs/compression), and [Lifecycle](/docs/lifecycle).

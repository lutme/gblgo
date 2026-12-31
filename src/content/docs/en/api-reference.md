# API Reference

This page lists the current public interfaces of `github.com/gblgo/gbl`. The internal engine, binders, routing trees, writer implementations, and CLI internal packages are not application APIs. Go 1.27+ is required.

Optional modules have separate guides for [Zap](/docs/zap), [JWT and Casbin](/docs/security), [OSS and MinIO](/docs/storage) and [Swagger UI](/docs/swagger). See the [official examples](/docs/examples) for runnable projects.

[Nacos discovery and config](/docs/nacos) · [Sentinel traffic control](/docs/sentinel) · [Redis caching](/docs/redis) · [Seata transactions](/docs/seata) · [RocketMQ messaging](/docs/rocketmq) · [OpenTelemetry tracing](/docs/opentelemetry) · [Prometheus metrics](/docs/prometheus)

Route handlers support `@Operation`, `@Description`, `@Tag`, `@Param`, `@Response` and `@Hidden`. Struct fields accept `doc` and `example` tags directly. See [Swagger UI and OpenAPI](/docs/swagger).

Use `@Async` on a custom task submitter and `@Worker` on a long-lived worker loop. See [async tasks and request context](/docs/async) for automatic propagation, task isolation and a runnable example.

Adding an integration to an existing service? See [Add dependencies to a project](/docs/dependencies) for install commands, Go imports and YAML switches.

When splitting code out of `main`, check the [annotation export rules](/docs/annotations). Export route handlers, `@BeforeRequest` hooks and `@Consumer` functions in subpackages. For `@Client` also check the target variable, method names and signature types in the [client and hook example](/docs/microservices).

## Seata transaction API

See [Seata configuration and examples](/docs/seata).

| Mode | API |
| --- | --- |
| AT / XA | `@GlobalTransactional`, `seata.Global`, `seata.Branch`, `seata.DB`, `seata.XId` |
| TCC | `@TCC("name")`, `seata.RegisterTCC`, `seata.Try`, `seata.CurrentAction` |
| Saga | `seata.RegisterSagaService`, `seata.StartSaga`, `seata.ForwardSaga`, `seata.CompensateSaga` |

## Route annotations: the only user registration interface

| Annotation | Meaning |
| --- | --- |
| `@Get("/items")` | GET |
| `@Head("/items")` | Explicit HEAD |
| `@Post("/items")` | POST |
| `@Put("/items/{id}")` | PUT |
| `@Patch("/items/{id}")` | PATCH |
| `@Delete("/items/{id}")` | DELETE |
| `@Options("/items")` | Ordinary OPTIONS, not outer CORS preflight |
| `@Group("/v1")` | Package path prefix above the package declaration |

Run the CLI from the package containing `func main()`. It automatically scans the entry package and its importable non-main subpackages in the same module. No naming convention is required. Route annotations are case-sensitive and belong on ordinary non-generic package functions. Export handlers outside main. The CLI rejects routes on `main`, `init`, methods and anonymous functions. Paths and prefixes require a nonempty segment, so `/` is unsupported.

Only one active non-test file per package may declare `@Group`. All routes in that package share its prefix. Subpackages do not inherit it. There is no group handle, group middleware or `@GroupUse`.

The CLI generates `RegisterRoutes([]Route{...})` containing method, path, handler, and parameter names outside the checkout. **`RegisterRoutes` / `Route` are only a generated protocol, not a manual API workflow.** Use CLI run / test / build; plain Go commands do not scan annotations. There is no manual verb-registration workflow or public New, Reset, Static, or multi-engine constructor.

See [Routing](/docs/routing), [Annotations & Scanning](/docs/annotations), and [Route Groups](/docs/groups).

## Middleware and lifecycle

```go
type HandlerFunc func(c *Context)

func Use(middleware ...HandlerFunc)
func Run()
func Shutdown(ctx context.Context) error
```

| API | Contract |
| --- | --- |
| `Use` | Appends global middleware; a batch containing nil fails |
| `Run` | Starts the only engine from the CLI table and blocks; a table is required even without routes; only its first claim is allowed, even after failure |
| `Shutdown` | May run in another goroutine; waits for publication during startup; before startup returns `http.ErrServerClosed`; failed drains can retry, successful repeats are no-ops |

The CLI registers annotations at build time. Inject global middleware, panic processing, and setters in main before the first `Run()` claim. Plain `go run .` lacks the table and fails. `-trimpath -ldflags="-s -w"` works; standalone binaries need no source, CLI, or DWARF. The signal shutdown window defaults to five seconds. Boot can override it with `gbl.shutdown.timeout`. Explicit `Shutdown` uses the caller's context.

For applications with `@BeforeRequest`, the CLI calls `gbl.EnableClientHeaders()` automatically to capture incoming headers before middleware. See [Microservices and Nacos](/docs/microservices).

See [Middleware](/docs/middleware) and [Server Lifecycle](/docs/lifecycle).

## Context: all public methods

Context has no exported request or writer fields. It is pooled, must not be retained across requests, and normally belongs to the request goroutine.

### Request information

| Signature | Meaning |
| --- | --- |
| `Method() string` | Current HTTP method; HEAD fallback still reports HEAD |
| `Path() string` | Normalized request path, not the registration pattern |
| `RoutePattern() string` | Matched registration template, e.g. `/users/{id}` |
| `RequestURI() string` | Original request target, including query |
| `Host() string` | Request Host |
| `RemoteAddr() string` | Network peer address; proxy headers are not automatically trusted |
| `Header(name string) string` | First request header value |
| `HeaderValues(name string) []string` | Copy of request header values |
| `Cookie(name string) (string, bool)` | Cookie value and whether lookup succeeded |
| `Query(name string) string` | First query value; tolerant accessor, not strict automatic binding |
| `QueryValues(name string) []string` | Copy of query values |
| `FormValue(name string) string` | Parsed body first, then query; does not parse the body |
| `PostFormValue(name string) string` | Parsed body form only; does not trigger parsing |
| `ContentType() string` | Original request Content-Type header |
| `ContentLength() int64` | Body length, or -1 when unknown |
| `Body() io.ReadCloser` | Bounded body stream; can record/replay before automatic binding |
| `Context() context.Context` | Request cancellation/deadline context |
| `WithContext(ctx context.Context)` | Set a context derived from `c.Context()` for downstream middleware and handlers |
| `PathParam(name string) string` | One matched path parameter |

### Chain, data, and response observations

| Signature | Meaning |
| --- | --- |
| `Next()` | Executes the remaining chain; omitting it is not rejection |
| `Set(key string, value any)` | Stores request-scoped data |
| `Get[T any](key string) (T, bool)` | Typed lookup; missing/wrong type yields zero and false |
| `Value[T any](key string) T` | Value-only Get |
| `Result() any` | Lazily boxed handler result; does not replace it |
| `IsWritten() bool` | Whether Write was attempted, including zero-length writes |
| `StatusCode() int` | Recorded status, default 200 |
| `Size() int` | Written or staged logical body size; HEAD may be nonzero |
| `AbortWithStatusString(status int, body string)` | Writes text when no response status exists, then unwinds |
| `AbortWithStatusJSON(status int, body any)` | Writes JSON when no response status exists, then unwinds |

Explicit rejection statuses must be 200–999. A recorded status, Write, Flush, or Hijack preserves the existing response. Ordinary upstream return-phase code is skipped; defers still run. There is no `Abort()`, `Aborted()`, `JSON()`, `String()`, or `Writer` field.

`Get` and `Value` are Go 1.27 generic methods. Nil Context reads are safe. Stored nil is `(nil, true)` with `Get[any]`; typed nil retains its dynamic type. See [Context Reference](/docs/context) and [Request-scoped Values](/docs/values).

## Handler inputs and outputs

| Category | Supported scope |
| --- | --- |
| Framework injection | `*Context`, `http.ResponseWriter` or compatible writer interface, `SSEWriter` |
| Upload arguments | `multipart.FileHeader`, `*multipart.FileHeader`, `[]multipart.FileHeader`, `[]*multipart.FileHeader` |
| Business data | Depends on method/source; valid scalars, pointers, structs, and appropriate containers |
| Automatic results | Zero or one result; concrete text/numeric/composite types, dereferenceable pointers, and error implementations |
| Unsupported | `*http.Request` injection, variadic handlers, two results, ordinary `any` or non-error interface results, chan/func/unsafe.Pointer results |

The CLI compiles parameter names into the table, without DWARF, runtime source fallback, or PC checks. No `arg0` placeholders are generated. Required business/file names cannot be absent or `_`. A lone self-describing struct uses field names without relying on its outer parameter name.

See [Handlers & Binding](/docs/handlers), [JSON Binding](/docs/json-binding), and [Query & Form Binding](/docs/form-binding).

## Response writers

Declare `http.ResponseWriter` as a handler argument; the raw writer is not exported.

- `Header`, `WriteHeader`, and `Write` control the response. Zero-length Write also owns automatic result writeback.
- `http.Flusher`, `http.Hijacker`, and `http.Pusher` are exposed only when supported underneath; assertions do not always succeed.
- Stronger combined writer interfaces may be declared; views combine declared requirements with underlying capabilities. Missing support does not guarantee an automatic request-time 501; check operation errors.
- `http.NewResponseController(w)` handles Flush, Hijack, read/write deadlines, and full-duplex control. Missing support usually yields `http.ErrNotSupported`.
- `Unwrap` supports controller capability discovery. Current wrappers can be unwrapped down to the raw sink; do not manually write through it, which bypasses framework tracking and policy.

See [ResponseWriter Control](/docs/response-writer).

## Validation and errors

```go
type Validatable interface {
    Validate() error
}

type HTTPStatus int
type PanicProcessor func(err any) (any, HTTPStatus)
func RegisterPanicProcessor(p PanicProcessor)
```

`Validatable` runs after business binding and before the handler. Pointer receivers on value arguments can be invoked; nil pointers are skipped. Error messages are logged and returned verbatim with 400.

PanicProcessor handles only panics reaching the outer request recovery boundary while uncommitted and unhijacked. Explicit rejection usually already commits; 404/405 and automatic OPTIONS are direct responses. SSE local send failures have their own handling. Processor statuses outside 200–999 become 500. Custom processors own logging and disclosure. Nil removes the processor, but only during assembly.

See [Validation](/docs/validation) and [Errors & Panics](/docs/errors).

## SSE

```go
type SSEWriter interface {
    Send(any) error
    Done() <-chan struct{}
    OnError(func(error))
    OnComplete(func())
}
```

GET only; no return value or simultaneous response-writer argument. Binding and validation precede stream commitment. Send supports concurrency, but applications must finish their sending work before the handler returns. `Done()` signals cancellation; it does not forcibly stop a business handler.

See [Server-Sent Events](/docs/sse).

## Configuration, sizes, and compression

```go
type Config struct {
    Port string
    CertFile string
    KeyFile string
    ReadTimeout time.Duration
    ReadHeaderTimeout time.Duration
    WriteTimeout time.Duration
    IdleTimeout time.Duration
}

func SetConfig(cfg *Config)
type ByteSize int
func SetMaxBodySize(size ByteSize)
func SetMaxFileSize(size ByteSize)
func SetMaxUploadFileSize(size ByteSize)
func SetCompress(level int)
```

`SetConfig` copies a full replacement; nil is invalid. Port is mandatory, both TLS paths must be present or absent, and timeouts must be nonnegative. Size setters require positive values and control total body, multipart file-memory threshold, and per-file size respectively.

Compression constants match `compress/gzip`: `HuffmanOnly=-2`, `DefaultCompression=-1`, `NoCompression=0`, `BestSpeed=1`, `BestCompression=9`. Levels 2–8 are also valid. Without `SetCompress`, compression is disabled. `NoCompression` is store-only gzip, not a disabled policy.

All listed setters are single-use, and an invalid first call still consumes its slot. See [Configuration](/docs/configuration), [File Uploads](/docs/uploads), and [Compression](/docs/compression).

## CORS and logging

```go
type CorsConfig struct {
    AllowedOrigins []string
    AllowedMethods []string
    AllowedHeaders []string
    ExposedHeaders []string
    AllowCredentials bool
    MaxAge time.Duration
}
func SetCorsConfig(cc *CorsConfig)

type Logger interface {
    Info(msg string, keysAndValues ...any)
    Warn(msg string, keysAndValues ...any)
    Error(msg string, keysAndValues ...any)
    Print(msg string, keysAndValues ...any)
}
func SetLogger(l Logger)
func Info(msg string, keysAndValues ...any)
func Warn(msg string, keysAndValues ...any)
func Error(msg string, keysAndValues ...any)
func Print(msg string, keysAndValues ...any)
```

`SetCorsConfig` is single-use; nil keeps it disabled but consumes the slot. It copies slices and validates the policy. `SetLogger` accepts one custom sink implementing all four methods; nil is not a valid substitute. Print handles preformatted text without timestamp or level.

A custom Logger panic enters emergency diagnostics and exits the process, rather than behaving like an ordinary business panic. Logger methods must return promptly and avoid recursive calls to package logging. See [CORS](/docs/cors) and [Logging](/docs/logging).

## Defaults

| Setting | Without a setter |
| --- | --- |
| Port | 9801 |
| Read / ReadHeader / Write / IdleTimeout | 10s / 5s / 10s / 60s |
| Total body | 5 MiB |
| Multipart file-memory setting | 2 MiB; effective threshold is the smaller value of this and the per-file cap |
| Per file | 1 MiB |
| TLS / CORS / gzip | Disabled |
| Signal drain window | 5s |
| Ordinary logger | Standard-error console; custom-sink failures have emergency diagnostics |

## Replacing older usage

| Older usage | Current replacement/behavior |
| --- | --- |
| `Configure(func(*Config))` | `SetConfig(&Config{...})`, full replacement, once |
| `Use(Compress(level))` / group Compress | `SetCompress(level)`, one global policy |
| `Context.Request` / `*http.Request` argument | Context request accessors and `Body()` |
| `HttpStatus` | `HTTPStatus` |
| Optional `BannerLogger` | Required `Logger.Print` in the four-method interface |
| `Abort()` / `Aborted()` | No counterpart; use the two explicit response rejection methods |
| Manual verbs and group handles | Route annotations on ordinary package functions; `@Group` is only a package prefix |
| Group middleware | No group chain; inject global policies through `Use` in main |
| Runtime argument-name recovery | CLI table retains names without DWARF or source |
| Case-insensitive JSON struct binding | Exact automatic field matching; custom decoders choose their own semantics |

## CLI entry point

Run `go install github.com/gblgo/cli/cmd/gbl@v0.2.1` to install or update the CLI, then verify the version with `gbl -v`. The `@Consumer` generator supports both [Contrib RocketMQ](/docs/rocketmq) and the original Cloud Alibaba adapter.

Use `gbl run`, `gbl test` or `gbl build` in the main package directory. Optionally generate debug configurations with `gbl init --vscode` or `gbl init --goland`. See [CLI & IDE](/docs/cli).

Test `_test.go` registration stays outside production profiles; instrumented build/run uses covertool to exclude generated registration and retain original `-toolexec`. Immutable IDE caches live at `~/.gbl/overlays/<checkout-hash>/`, with no automatic GC. Stop all Go/IDE/debug readers for this checkout before manually deleting only its hash. prepare/prepare-test, debug preparation, or IDE launch recreates inputs; init restores integration but does not fill caches. See [Annotations & Scanning](/docs/annotations) and [CLI & IDE Integration](/docs/cli) for details.

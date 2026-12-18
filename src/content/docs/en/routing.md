# Routing

GBL declares routes through seven annotations on ordinary package functions. The CLI generates a table including parameter names at build time; `Run()` validates, compiles, and freezes routes from that table. There is no manual verb or group-handle registration workflow.

## Verbs and automatic input sources

| Route annotation | HTTP method | Automatic binding sources |
| --- | --- | --- |
| `@Get("/items")` | GET | Path and query |
| `@Head("/items")` | HEAD | Path and query |
| `@Post("/items")` | POST | Path, plus body/query according to Content-Type |
| `@Put("/items")` | PUT | Same as POST |
| `@Patch("/items")` | PATCH | Same as POST |
| `@Delete("/items")` | DELETE | Path and query |
| `@Options("/items")` | OPTIONS | Path and query |

One ordinary function may declare multiple distinct verbs:

```go
package main

import "github.com/gblgo/gbl"

func main() {
    gbl.Run()
}

// @Get("/status")
// @Post("/status")
func status() string { return "ok" }
```

Save as `main.go` and run `go run github.com/gblgo/gbl/cmd/gbl run` from main's directory. `Run()` needs a CLI-generated table even without routes. Plain `go run .` lacks it and fails at startup; plain `go build` / `go test` do not scan annotations. Handlers are ordinary non-generic package functions, exported outside main; do not annotate main/init/methods. See [Handlers & Binding](/docs/handlers).

## Path syntax

A path consists of nonempty slash-separated segments. Two dynamic forms are equivalent:

```go
// @Get("/users/:id")
func user(id int) string { return strconv.Itoa(id) }

// @Get("/articles/{slug}")
func article(slug string) string { return slug }
```

This fragment requires `strconv`. Do not register `/users/:id` and `/users/{id}` for the same verb: they conflict structurally.

### Validation rules

- Annotation paths must be double-quoted strings with a leading `/` and no CR, LF, or NUL.
- Repeated and trailing slashes produce empty segments that are removed. `/users//list/` becomes `/users/list`.
- Routes and package prefixes need a nonempty segment. Empty strings, slash-only paths, and `/` are invalid, even `@Get("/")` under `@Group`.
- A `:name` marker must start its segment, with no further colon or braces in that segment.
- `{name}` must wrap the entire segment with exactly one brace pair.
- Names must be valid Go identifiers, not keywords, empty strings, or `_`; names cannot repeat within one path.
- Registration paths may contain at most 1024 nonempty segments.

| Path | Meaning or result |
| --- | --- |
| `/v1:beta` | Valid literal; a noninitial colon is not a marker |
| `/users/:userId` | Single-segment parameter `userId` |
| `/users/{id}` | Single-segment parameter `id` |
| `/:`, `/::id`, `/:id:id` | Invalid colon parameters |
| `/{} `, `/{id`, `/{{id}}`, `/v1{id}` | Invalid braces |
| `/:_`, `/:type`, `/:a/:a` | Invalid or repeated names |
| `/files/*path` | Literal `*path`, not a catch-all |

A dynamic parameter matches **exactly one nonempty segment**. `/files/:name` does not match `/files/a/b`. There is no multisegment wildcard, regular-expression parameter, or optional-parameter syntax.

## Request normalization and limits

Repeated and trailing slashes are normalized internally without 301/308 redirects. Middleware sees the normalized path through `c.Path()`; `c.RequestURI()` retains the original request target and query.

For example, `/users//42/` and `/users/42` reach the same route. GBL does not automatically clean `.` and `..` as filesystem segments; applications serving files need their own safe-path checks.

Requests with `%2F` or `%2f` in `RawPath` receive 400 to reject ambiguous escaped separators. More than 1024 nonempty request segments yields 414. Matching is case-sensitive: `/Users` differs from `/users`.

## Matching order

Each verb owns a static map and a dynamic tree:

1. Probe that verb's static map with the original path.
2. On a miss, check and perform any necessary normalization, then probe the static map again.
3. Match the dynamic tree segment by segment, trying literal children before variable children.
4. For HEAD only, fall back to GET after both HEAD static and dynamic routes miss.

```go
// @Get("/users/:id")
func userByID(id string) string { return "id=" + id }

// @Get("/users/new")
func newUser() string { return "new user" }
```

`GET /users/new` returns `new user` regardless of registration order. `GET /users/42` returns `id=42`.

### Dynamic backtracking

```go
// @Get("/a/:x/end")
func end(x string) string { return "x=" + x }

// @Get("/a/b/other/:y")
func other(y string) string { return "other=" + y }
```

| Request | Match |
| --- | --- |
| `/a/b/other/demo` | Literal `b` branch succeeds with `y=demo` |
| `/a/b/end` | Literal branch fails, variable branch succeeds with `x=b` |

The terminal handler owns the parameter names. Sharing a variable node does not leak another route's names into the request.

## Conflicts

These fail startup for the same verb:

- Identical normalized static paths, such as `/a/b` and `/a//b/`.
- Structurally identical dynamic paths, such as `/users/:id` and `/users/{name}`.
- Registering the same route twice, even with the same handler.

Literal and variable routes may overlap; static-first matching resolves them. Different verbs may use the same path. The CLI detects annotation duplicates by method and normalized path structure including package prefixes, reporting both source locations. Separate packages cannot bypass global conflicts.

## HEAD fallback

When no explicit HEAD route matches, GBL tries GET. An ordinary GET handler runs, but the actual `net/http` server suppresses the wire body. Context `Size()` may still report its logical length.

```go
// @Get("/health")
func health() string { return "ok" }
```

When a GET static route and HEAD dynamic route overlap, the **matching HEAD dynamic route wins**. GET is a fallback, not a combined HEAD/GET priority list.

For an SSE route, HEAD fallback binds and validates inputs and sets headers without running the event-sending handler; see [Server-Sent Events](/docs/sse). Do not assume every HEAD response has a particular `Content-Length`; underlying server write behavior also affects it.

## OPTIONS and Allow

When no explicit OPTIONS handler matches:

| Target | Result |
| --- | --- |
| Path reachable through another supported verb | `204 No Content` and `Allow` |
| Entirely unknown path | `404 Not Found` |
| Request target `*` | `204 No Content`, advertising all supported verbs |

`Allow` includes reachable methods, implicit HEAD when GET exists, and implicit OPTIONS for reachable paths. Ordering is GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS.

```go
// @Post("/items")
func createItem() string { return "created" }
```

An explicit handler owns OPTIONS on an ordinary path:

```go
// @Options("/items")
func itemOptions(w http.ResponseWriter) {
    w.Header().Set("Allow", "POST, OPTIONS")
    w.WriteHeader(http.StatusNoContent)
}
```

When CORS is enabled, browser **preflight OPTIONS** is handled by the outer CORS layer and may not enter routing or middleware. Do not confuse it with ordinary OPTIONS fallback; see [CORS](/docs/cors).

## Unmatched requests and error boundaries

| Situation | Default response | Route middleware runs? |
| --- | --- | --- |
| No verb has a matching path | 404 `Not Found` | No |
| Supported verb misses a reachable path | 405 `Method Not Allowed` and `Allow` | No |
| Automatic OPTIONS | 204 and `Allow` | No |
| TRACE, CONNECT, custom verbs, wrong method casing | 501 `Not Implemented` | No |
| Encoded slash / excessive path segments | 400 / 414 | No |

With only GET and POST `/res`, `PUT /res` advertises `GET, HEAD, POST, OPTIONS`. Missing routes do not automatically use your application JSON envelope: 404/405 and automatic OPTIONS are direct fixed responses. Unsupported-method 501 and path-check failures use the framework panic boundary and may reach a registered PanicProcessor. See [Errors & Panics](/docs/errors).

## Next

- [Route Groups](/docs/groups): package prefixes and subpackage boundaries.
- [Annotated Routes & Scanning](/docs/annotations): declaring routes in comments.
- [Handlers & Binding](/docs/handlers): path-value conversion and signature checks.

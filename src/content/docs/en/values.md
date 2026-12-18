# Request-scoped Values

Start examples with `go run github.com/gblgo/gbl/cmd/gbl run` (`gbl run` after init). Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

Middleware can store computed user, tenant or request IDs with `c.Set`; later middleware and handlers read them with `c.Get[T]` / `c.Value[T]`. The bag belongs to the request. It is not a path/query/body binding source, and its entries are not automatically injected by handler parameter name.

## Set, Get and Value

| API | Behavior |
|---|---|
| `Set(key string, value any)` | Store a value; overwrite an existing key; create the internal map on first use |
| `Get[T any](key string) (T, bool)` | Read through a Go type assertion; missing or mismatched values return T's zero value and false |
| `Value[T any](key string) T` | Ignore the bool from `Get`; missing or mismatched values return only the zero value |

The current module requires **Go 1.27**. `Get` and `Value` are methods with their own type parameters. Call `c.Get[int64](key)` directly rather than using older package-level helpers. `Get` and `Value` safely return a miss/zero value on a nil Context; `Set` does not protect a nil receiver.

This is a complete Go program. The fixed user ID is demonstration data; a real application must validate a session before storing an identity:

```go
package main

import (
    "fmt"

    "github.com/gblgo/gbl"
)

const userIDKey = "app.user_id"

func main() {
    gbl.Use(func(c *gbl.Context) {
        c.Set(userIDKey, int64(7))
        c.Next()
    })

    gbl.Run()
}

// @Get("/me")
func me(c *gbl.Context) string {
    id, ok := c.Get[int64](userIDKey)
    if !ok {
        return "anonymous"
    }
    return fmt.Sprintf("user %d", id)
}
```

`Value` is appropriate for optional data, such as `c.Value[string]("app.display_name")`. Authentication, authorization and other cases requiring a distinction between absence and a valid zero value should use `Get` and inspect the bool. A zero value is not automatically a trusted identity.

## Type assertion, not conversion

Retrieval follows ordinary Go type assertion rules:

```go
c.Set("count", int64(7))

n, ok := c.Get[int64]("count") // 7, true
_, wrong := c.Get[int]("count") // 0, false: no int64 -> int conversion
v, exists := c.Get[any]("count") // dynamic value int64(7), true
_, missing := c.Get[string]("missing") // "", false

_ = n
_ = ok
_ = wrong
_ = v
_ = exists
_ = missing
```

- `int`, `int64` and user-defined named types differ; retrieval performs no numeric conversion or string parsing.
- For an interface target, the stored dynamic type must implement that interface. It need not have originally been stored through the same interface variable.
- `Get[any]` reads any stored value without restricting its dynamic type.
- `Set` accepts any value, including nil; overwriting may change both the value and its dynamic type.

## Nil, typed nil and absence

Nil does not delete a key. An explicit nil and a nil pointer with a dynamic type have different semantics:

| Stored state | Retrieval | Result |
|---|---|---|
| Absent key | `Get[any]` | `nil, false` |
| `Set("x", nil)` | `Get[any]` or another empty interface | `nil, true` |
| `Set("x", nil)` | `Get[string]`, `Get[*User]` or a nonempty interface | Zero value, false |
| `Set("x", (*User)(nil))` | `Get[*User]` | `nil, true` |
| `Set("x", (*User)(nil))` | `Get[any]` | Interface containing dynamic type `*User`, true; the interface itself is not nil |

```go
type User struct {
    Id int64
}

c.Set("empty", nil)
c.Set("user", (*User)(nil))

empty, emptyOK := c.Get[any]("empty") // nil, true
user, userOK := c.Get[*User]("user") // nil, true
boxed := c.Value[any]("user") // boxed != nil, but its underlying pointer is nil

_ = empty
_ = emptyOK
_ = user
_ = userOK
_ = boxed
```

A typed-nil dynamic type implementing a nonempty interface can also be retrieved through that interface. Success does not mean the underlying pointer is non-nil. Follow the application's contract before calling methods to avoid nil dereferences. `Value` discards presence information and cannot distinguish absence, a type mismatch and a valid zero value.

## Working with middleware and automatic binding

Define keys centrally as constants, with an application prefix to prevent accidental overwrites. Trusted middleware validates identity before storing it; handlers retrieve it explicitly:

```go
// @Get("/account")
func account(c *gbl.Context) map[string]int64 {
    id, ok := c.Get[int64](userIDKey)
    if !ok {
        c.AbortWithStatusString(http.StatusUnauthorized, "unauthorized")
    }
    return map[string]int64{"id": id}
}
```

This fragment also requires `net/http`. Aborting unwinds the chain and skips ordinary post-Next code, so put logging and cleanup in defers; see [Middleware](/docs/middleware). Declaring an ordinary `id int64` parameter still binds request input, not `userIDKey`. Do not confuse client-controlled input with authenticated identity.

## Ownership, concurrency and pooling

The bag is created lazily, cleared at request completion and reused; unusually large maps are not retained indefinitely. Pooling reduces common-path allocations, but initial creation, map growth and boxing may still allocate. It is not a blanket zero-allocation guarantee for every `Set/Get` operation.

- `Set/Get/Value` have no concurrency locks; use them on the request goroutine.
- Clearing the map does not destroy application-owned objects, but `Get` does not copy pointer, slice or map contents.
- Do not retain Context or retrieve values from it in asynchronous callbacks. Extract needed data first, then deep-copy or synchronize shared objects as necessary.
- Use `c.Context()` for cancellation and deadlines; the bag does not replace standard `context.Context` cancellation.

Continue with [Context](/docs/context), [Errors & Panics](/docs/errors) and [Server-Sent Events](/docs/sse).

# JSON Binding

Start examples with `go run github.com/gblgo/gbl/cmd/gbl run` (`gbl run` after init). Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

POST, PUT and PATCH enable automatic JSON binding for `application/json` and `application/*+json`, such as `application/problem+json`. Valid media-type parameters, including `charset=utf-8`, are accepted. Automatic binding on GET, HEAD, DELETE and OPTIONS uses only path/query, even when the request declares JSON.

See [Handlers & Parameter Binding](/docs/handlers) for signature and identity requirements. JSON mode **neither fills missing business values from query nor strictly parses an unused malformed query**. The global query parameter-count limit can still reject a request; `Query`/`QueryValues` remain tolerant accessors. See [Form & Query Binding](/docs/form-binding) for the other mode.

## One business parameter consumes the whole body

Context, response writer, SSEWriter and the four FileHeader injection shapes are not business parameters. With one business parameter, the entire JSON value decodes directly into it; its parameter name does not select a wrapper object.

```go
package main

import (
    "fmt"

    "github.com/gblgo/gbl"
)

type User struct {
    Id   int
    Name string
}

func main() {
    gbl.Run()
}

// @Post("/users")
func users(c *gbl.Context, input User) User {
    return input
}

// @Post("/sum")
func sum(nums []int) int {
    total := 0
    for _, n := range nums {
        total += n
    }
    return total
}

// @Post("/twice")
func twice(n int) int { return n * 2 }

// @Post("/label")
func label(label string) string { return label }

// @Post("/preferences")
func preferences(values map[string]int) map[string]int {
    return values
}

// @Post("/publish")
func publish(input User, publish bool) string {
    return fmt.Sprintf("%d:%s publish=%v", input.Id, input.Name, publish)
}
```

```sh
curl -H 'Content-Type: application/json' -d '{"id":7,"name":"Ada"}' http://localhost:9801/users
# 200: {"Id":7,"Name":"Ada"}
curl -H 'Content-Type: application/json' -d '[1,2,3]' http://localhost:9801/sum
# 200: 6
curl -H 'Content-Type: application/json' -d '21' http://localhost:9801/twice
# 200: 42
curl -H 'Content-Type: application/json' -d '"Ada"' http://localhost:9801/label
# 200: Ada
curl -H 'Content-Type: application/json' -d '{"dark":1}' http://localhost:9801/preferences
# 200: {"dark":1}
```

Sending `{"input":{"id":7}}` to `/users` does not unwrap `input`; it is unknown to `User`, which stays zero-valued. String input must be a JSON string, not bare text such as `Ada`.

The CLI compiles parameter names into generated route metadata; binding never reads source or recovers names at runtime. Non-self-describing scalars, slices and maps still need valid names. A sole business struct/struct pointer chain can bind by field names alone. `-trimpath` and `-ldflags="-s -w"` are supported without DWARF. See [Bind Names and Build Metadata](/docs/handlers).

## Multiple business parameters select exact top-level members

Multiple business parameters share a JSON object. Each parameter needing decoding reads a top-level member whose name **exactly equals its parameter name**. Injected parameters neither consume members nor increase the business-parameter count.

```sh
curl -H 'Content-Type: application/json' \
  -d '{"input":{"id":7,"name":"Ada"},"publish":true}' http://localhost:9801/publish
# 200: 7:Ada publish=true
curl -H 'Content-Type: application/json' \
  -d '{"publish":true}' http://localhost:9801/publish
# 200: 0: publish=true
curl -H 'Content-Type: application/json' \
  -d '{"Input":{"id":7},"publish":true}' http://localhost:9801/publish
# 200: 0: publish=true
```

| Input | Result |
|---|---|
| Exact same-named member exists | Decode into the parameter type |
| Member absent, or only a differently cased name exists | Parameter zero value; absence alone is not a 400 |
| Extra top-level member | Ignore its value, but still validate JSON syntax |
| Array, scalar or `null` body when member decoding is needed | 400, `Bad Request` |
| Wrong value type or numeric range | 400, `Bad Request` |

A missing value parameter can still run pointer-receiver `Validate`. A missing pointer starts nil and skips validation if it remains nil. Path overlays can allocate struct pointers, so nil behavior depends on the **fully bound value**. See [Validation](/docs/validation).

When one of several business parameters comes from path and another from JSON, the handler still uses the multiple-parameter rule. The remaining parameter does not suddenly consume the whole body.

## Struct fields use exact names, not case-insensitive matching

Ordinary exported fields bind by default: **no `json` tag is required**. Tags remain optional for custom names or options. Automatic JSON struct binding applies GBL's exact-field policy, rather than directly adopting `encoding/json`'s case-insensitive fallback. Untagged struct responses use the original Go field names, such as `Id` and `Name`.

| Go field/tag | Accepted member name | Notes |
|---|---|---|
| `Name string` | `name` | Lowercase only the first rune |
| `UserId int` | `userId` | Remaining characters are unchanged |
| `Id int` | `id` | Default binding; no tag required |
| `Name string` tagged `json:"user_name"` | `user_name` | Neither `name` nor `User_Name` matches |
| `json:",omitempty"` | Lower-first field name | No explicit name; `omitempty` does not require or filter input values |
| `json:"-"` | None | Ignore the field only when the complete tag is a single hyphen |
| `json:"-,"` | `-` | A field named `-`, not an ignore tag |
| Invalid tag name | Lower-first field name | The invalid name is not an explicit bind name |

Exact comparison uses decoded JSON strings: `"\u006eame"` and `"name"` are the same name. Ordinary unexported fields are excluded. Unknown names, including differently cased names, are generally ignored rather than producing an “unknown field” error.

This is a separate runnable example:

```go
package main

import (
    "fmt"

    "github.com/gblgo/gbl"
)

type Details struct {
    City string
}

type Input struct {
    Id      int
    Name    string
    Details Details
    Rows    []Details
}

func main() {
    gbl.Run()
}

// @Post("/exact")
func exact(input Input) string {
    return fmt.Sprintf("%d:%s:%s:%d", input.Id, input.Name, input.Details.City, len(input.Rows))
}
```

```sh
curl -H 'Content-Type: application/json' \
  -d '{"id":7,"Name":"ignored","name":"Ada","details":{"City":"ignored","city":"Paris"},"rows":[]}' \
  http://localhost:9801/exact
# 200: 7:Ada:Paris:0
```

### Nested structs and containers

Exact names apply recursively to direct structs, struct pointers, array/slice elements and structs inside map values. Map keys are not struct field names and are not lowercased. Supported map keys follow standard JSON decoding: strings, integers and types satisfying the TextUnmarshaler rules.

| Target | JSON semantics |
|---|---|
| Number/bool/string | Standard JSON type and range checks, not form-style string conversion |
| `[]byte` | Base64 decoding of a JSON string; a valid numeric byte array also works, unlike raw text bytes |
| Fixed array | Ignore excess elements; zero remaining slots when short, unlike exact-count form binding |
| `map[string]any` / `any` business parameter | Dynamic numbers normally become `float64`; objects are maps, not struct-field-filtered values |
| `json.Number` | Preserve standard JSON number representation to avoid dynamic float64 precision loss |

Types such as complex numbers are not automatically parsed from ordinary JSON numbers using form-style conversion. Use an explicit JSON model or custom decoder. An `any` business input does not make an `any` return type valid; see [Handlers](/docs/handlers).

### Anonymous fields and conflicts

- Anonymous structs without an explicit tag name generally promote their fields; explicitly named anonymous structs become nested objects under that name.
- For one exact name, shallower fields dominate deeper ones. At equal depth, a uniquely explicitly named field can dominate untagged fields.
- Registration also checks direct duplicate bind names, unresolved equal-depth promotion conflicts and Unicode simple case-folding conflicts. These are **startup errors**, not arbitrary request-time field selection. Shallow dominance can resolve some deeper conflicts.
- An unexported anonymous value struct can promote exported fields; an unexported anonymous struct pointer requiring allocation is rejected at startup.
- Exact JSON and flat form field views can differ. Do not depend on standard `encoding/json` case fallback to choose anonymous fields.

Use ordinary exported fields and clear default bind names; there is no need to add a `json` tag to every DTO field.

## Custom decoding and `,string`

### `UnmarshalJSON` retains its own semantics

When a type or its pointer implements `json.Unmarshaler`, it owns its JSON representation; GBL does not impose exact-field filtering inside it. If its method calls standard `json.Unmarshal`, its internals can use standard case-insensitive matching. That is explicit custom behavior, not a rule for all JSON fields.

```go
package main

import (
    "encoding/json"

    "github.com/gblgo/gbl"
)

type Flexible struct {
    Name string
}

func (v *Flexible) UnmarshalJSON(data []byte) error {
    type plain Flexible
    var decoded plain
    if err := json.Unmarshal(data, &decoded); err != nil {
        return err
    }
    *v = Flexible(decoded)
    return nil
}

func main() {
    gbl.Run()
}

// @Post("/flexible")
func flexible(v Flexible) string { return v.Name }
```

```sh
curl -H 'Content-Type: application/json' -d '{"NAME":"Ada"}' http://localhost:9801/flexible
# 200: Ada
```

Method promotion through anonymous fields may also make the outer type implement `UnmarshalJSON`, changing ownership of the entire outer value. Invocation follows standard JSON addressability/null rules: an addressable value's UnmarshalJSON can receive `null`, while null into a pointer that can be set nil may clear it without calling its method. Custom decoders must explicitly handle errors and null they receive. They do not bypass whole-request JSON syntax checks or registration-time model validation.

### TextUnmarshaler and tag options

Standard JSON semantics still apply: `UnmarshalJSON` takes precedence. Without it, `encoding.TextUnmarshaler` normally receives decoded JSON string text, not arbitrary objects/numbers converted to strings. Types such as `time.Time` retain their own custom JSON representation. Form/query text binding does not automatically invoke these interfaces.

`,string` applies to standard-library-supported bool, numeric and string fields. For example, `Count int` tagged `json:"count,string"` expects `{"count":"12"}`; `{"count":12}` is a binding error. String fields with `,string` need an additional JSON string encoding. Do not assume the option converts every composite or custom type.

> Bytes passed to custom `UnmarshalJSON` / `UnmarshalText` can alias a framework request buffer that is released before the handler runs. Copy retained input before returning, for example `saved = append([]byte(nil), data...)`; never simply retain `data`.

## Repeated members decode in order

“Only the last occurrence matters” is not the contract. Same-named members are applied in order to the same target using standard JSON replacement/merge behavior, including repeated top-level members for multi-parameter handlers.

| Target | Effect of repeated values |
|---|---|
| Scalar | Later valid non-null value overwrites the earlier value |
| Struct / non-nil struct pointer | Later objects update supplied fields and may preserve omitted fields |
| Map | Objects merge keys; a later value for the same map key replaces that entry, without guaranteeing recursive merging of its struct fields |
| Slice | Later arrays reset length/content, not append automatically; backing elements may be reused and struct elements may retain omitted fields |
| `null` for pointer/map/slice | Can clear the value to nil; a later object/array may recreate it |
| A decoding failure in an occurrence | Request fails; a later correct value does not repair the earlier error |

Using the earlier `/publish` endpoint:

```sh
curl -H 'Content-Type: application/json' \
  -d '{"input":{"id":7},"input":{"name":"Ada"},"publish":true}' http://localhost:9801/publish
# 200: 7:Ada publish=true
curl -H 'Content-Type: application/json' \
  -d '{"input":{"id":"bad"},"input":{"id":7},"publish":true}' http://localhost:9801/publish
# 400: Bad Request
```

Multi-parameter member extraction shares a budget of at most 1024 **additional occurrences of selected top-level keys**; first occurrences do not count. Exceeding it returns generic 400. This is not a universal “1024 fields per JSON object” limit. Also bound input size with the total body cap.

## Missing values, `null` and empty bodies

This table describes ordinary automatic decoding; custom decoders can define different null behavior.

| Input | Result |
|---|---|
| Member missing from a multi-parameter object | Parameter zero value |
| `null` into ordinary scalar/struct/array | Leave the existing value unchanged; fresh targets usually remain zero-valued |
| `null` into pointer/map/slice/interface | Set nil |
| Empty JSON array into a slice | Non-nil slice of length zero |
| `{}` into a struct pointer | Allocate a zero-valued struct, unlike `null` |
| Empty body or only spaces/tabs/newlines | Automatic parser returns 400, `JSON body is empty`, without query fallback |
| Root `null` when multi-parameter member decoding is needed | 400, rather than setting every parameter nil |

`{"n":5,"n":null}` preserves 5 for a value-typed `n`; null is not a universal “reset to zero.” The retained value still participates in validation.

Normal empty HTTP requests use a non-nil empty body reader and get the empty-JSON error above. Manually constructing a request with truly nil `Request.Body` is a different boundary: the current parser may skip JSON mode. Do not treat it as normal empty HTTP JSON behavior or design fallback around it.

## Path overlays JSON

Non-struct scalar parameters retain same-named path-first lookup. Structs must complete JSON decoding and field-type checks before overlaying matching fields. Path cannot hide a JSON field-type error and is not assembled from JSON/query. This fragment omits existing imports/main; add its package-level declarations to the first program.

```go
// @Post("/users/:id")
func userByID(input User) User { return input }

// @Post("/publish/:id")
func publishByID(id int, input User) string {
    return fmt.Sprintf("%d/%d:%s", id, input.Id, input.Name)
}
```

```sh
curl -H 'Content-Type: application/json' -d '{"id":99,"name":"Ada"}' http://localhost:9801/users/7
# 200: {"Id":7,"Name":"Ada"}
curl -H 'Content-Type: application/json' -d '{"id":"bad","name":"Ada"}' http://localhost:9801/users/7
# 400: Bad Request; path does not hide a JSON field-type error
curl -H 'Content-Type: application/json' \
  -d '{"id":99,"input":{"id":88,"name":"Ada"}}' http://localhost:9801/publish/7
# 200: 7/7:Ada
```

### Overlay boundaries

- Matching leaf fields in directly nested structs/struct pointers can be overlaid. Null/missing JSON can still lead to pointer allocation when a descendant path matches.
- Slice/array/map elements are not traversed for path filling. Adding `:city` to the earlier `/exact` model would affect direct `Details.City`, not traverse `Rows`.
- Struct subtrees owned by custom `UnmarshalJSON` do not get post-JSON field overlays. Upload fields are excluded too.
- Invalid same-named path conversion fails instead of falling back to JSON. Non-byte slices, arrays and maps cannot receive one segment; impossible route combinations fail startup.
- The body must be valid JSON first; path cannot repair malformed syntax. A struct decoding type error is not repaired by a later overlay either.
- When all business parameters come from path, or only file parameters trigger JSON parsing, unused body bytes still receive syntax validation. Without member decoding, a valid array/`null` is allowed and object shape is not required.
- Raw routes declaring only Context/writer do not trigger automatic JSON validation; application code handles `c.Body()` itself.

JSON containers have a 10000-level nesting limit and pointer chains a 64-level limit. Path struct traversal and allocation have separate budgets that can fail binding. These theoretical limits are not recommended model depths.

## Errors and safety boundaries

| Problem | Response while uncommitted |
|---|---|
| Syntax/type error, overflow, non-object with member decoding, duplicate budget exceeded | 400, `Bad Request`; binding detail logged |
| Blank JSON body, invalid Content-Type | 400, client-safe parse error text |
| Total body over its cap | 413, `Request Entity Too Large` |
| Internal body-read failure | 500, `Internal Server Error` |
| `Validate` returns an error | 400, validation error text verbatim |

JSON binding does not enforce required fields or reject every unknown member. Implement [Validatable](/docs/validation) for required values, cross-field constraints and business safety checks. See [Uploads and Request Body Limits](/docs/uploads) for size settings and [Error Handling](/docs/errors) for panic handling.

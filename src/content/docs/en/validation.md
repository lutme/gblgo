# Validation

Start examples with `go run github.com/gblgo/gbl/cmd/gbl run` (`gbl run` after init). Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

GBL provides a zero-dependency validation convention, not a built-in tag validator. A business parameter type or its applicable pointer can implement `Validate() error` to run **after binding and before the handler**.

```go
type Validatable interface {
    Validate() error
}
```

Optional `json` tags can select bind names; they do not enforce required values or ranges. Tags such as `validate:"required"` and `binding:"required"` are not automatically executed. Write ordinary Go rules or call an application-owned validation library from `Validate`.

## Execution order and scope

1. Parse the request according to the route, HTTP method and Content-Type.
2. Bind all parameters, including JSON decoding and path field overlays.
3. Check **top-level business parameters** implementing `Validatable`, in signature order.
4. Invoke the handler only when every validation succeeds. The first non-nil error stops execution.

A binding failure prevents validation of partially bound data. Business values from JSON, query, forms and path all use the same convention.

| Parameter | Automatic validation |
|---|---|
| Business value `T`, with `T` implementing the interface | Yes |
| Business value `T`, with `*T` implementing the interface | Yes, taking the address of the actual addressable bound value |
| Non-nil business pointer `*T` whose method set implements it | Yes |
| Business pointer that remains nil | Skip; pass nil to the handler |
| Ordinary business type without Validate | Skip |
| Context / response writer / SSEWriter | Skip; not business parameters |
| Four directly injected FileHeader shapes | Skip; application checks required files and contents |
| Nested fields inside a business DTO | No automatic recursive Validate calls; the DTO must organize them explicitly |

`*http.Request` is not injectable and is rejected at registration. A method deep inside a nested type or pointer chain is not automatically discovered; the handler parameter's actual method set controls participation. Go's anonymous method promotion can still make an outer type implement the interface.

## Complete example: value arguments, pointer receivers and optional inputs

This program uses only the standard library and GBL. Name normalization in Validate changes the actual bound value, so the handler sees it. Whether validation should mutate input is an application decision.

```go
package main

import (
    "errors"
    "fmt"
    "strings"
    "unicode/utf8"

    "github.com/gblgo/gbl"
)

type Signup struct {
    Email string
    Age   int
    Name  string
}

func (s *Signup) Validate() error {
    s.Name = strings.TrimSpace(s.Name)
    if s.Email == "" {
        return errors.New("email is required")
    }
    if s.Age < 18 {
        return errors.New("must be 18 or older")
    }
    if utf8.RuneCountInString(s.Name) > 32 {
        return errors.New("name is too long")
    }
    return nil
}

type Draft struct {
    Title string
}

func (d *Draft) Validate() error {
    if strings.TrimSpace(d.Title) == "" {
        return errors.New("title is required")
    }
    return nil
}

func main() {
    gbl.Run()
}

// @Post("/signup")
func signup(s Signup) string {
    return "signed up: " + s.Email + " name=" + s.Name
}

// @Get("/signup-check")
func signupCheck(s Signup) string {
    return "valid: " + s.Email
}

// @Post("/draft")
func draft(draft Draft, publish bool) string {
    return fmt.Sprintf("%s publish=%v", draft.Title, publish)
}

// @Post("/optional")
func optional(s *Signup) string {
    if s == nil {
        return "absent"
    }
    return "valid: " + s.Email
}
```

```sh
curl -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","age":20,"name":" Ada "}' http://localhost:9801/signup
# 200: signed up: ada@example.com name=Ada
curl -H 'Content-Type: application/json' -d '{"age":20}' http://localhost:9801/signup
# 400: email is required
curl -H 'Content-Type: application/json' -d '{"publish":true}' http://localhost:9801/draft
# 400: title is required
curl -H 'Content-Type: application/json' -d 'null' http://localhost:9801/optional
# 200: absent
curl -H 'Content-Type: application/json' -d '{}' http://localhost:9801/optional
# 400: email is required
curl http://localhost:9801/signup-check
# 400: email is required
```

`Signup` is passed by value, but its pointer-receiver Validate still runs; it is not attempted on an unaddressable temporary copy. Fields must be bindable: ordinary fields exported and names exact. The email rule here checks only non-emptiness; real formatting/account policy is application-owned.

## Zero values, absence and nil

### Absence is not automatically a required-field error

A missing member in multi-parameter JSON first creates an **addressable zero value**, not an immediate binding error. Missing `draft` on `/draft` therefore validates `Draft{}` through its pointer receiver and returns 400. Without Validate, the zero value reaches the handler.

Missing form/query scalars also become zero values, and zero-valued struct fields still participate in Validate. Text binding generally allocates non-recursive `*struct` parameters even without input, so missing fields do not necessarily mean a nil pointer.

| Fully bound situation | Validation behavior |
|---|---|
| Zero value whose type/pointer implements Validate | Call Validate; the application decides whether zero is valid |
| Missing multi-parameter JSON `*Draft`, with no allocating path overlay | Nil; skip Validate |
| Single-parameter JSON `null` into `*Signup` | Nil; skip Validate |
| JSON `{}` into `*Signup` | Non-nil zero struct; call Validate |
| JSON `null` into ordinary `Signup` value | Zero struct; still call Validate |
| Missing/null struct pointer allocated by a matching path leaf | Non-nil; validate the final bound value |
| Named nil slice/map implementing Validate itself | Not universally skipped; the nil-pointer rule does not apply to every nil kind |

For a required object, a value DTO with zero-value checks is often simpler. Optional pointer handlers must still handle nil. To require a pointer, check it from an outer value DTO's Validate rather than expecting a nil pointer method to be called.

### Nested validation should be explicit

An outer DTO's Validate can check Address, file pointers and collection lengths, then call selected child methods. GBL does not traverse all struct fields to validate them or aggregate every failure.

See [JSON Binding](/docs/json-binding) and [Form & Query Binding](/docs/form-binding) for binding details. A business DTO can contain file fields, but its Validate must explicitly check required files, sizes and contents. See [File Uploads](/docs/uploads).

## Returned errors: verbatim 400 disclosure

When Validate returns a non-nil error:

- The handler is not called and remaining parameters are not validated.
- GBL logs `request validation failed`.
- An uncommitted response becomes **400 with `err.Error()` verbatim**, without JSON wrapping or a standard error prefix.

The application authors the message and owns its disclosure. Keep database errors, SQL, absolute filesystem paths, passwords, tokens and internal debugging details out of it. Log internal causes separately and return stable client-safe text.

Go error-interface semantics apply: an error interface holding a typed-nil pointer may still be non-nil. Return actual `nil` for success. Validate is not a boundary that safely swallows every exception.

## Validate panics are not validation 400s

GBL does not specially recover around Validate and turn panics into 400. An ordinary panic reaches the outer request boundary. By default, an uncommitted response logs the cause/stack and returns **500 `Internal Server Error`**. A configured PanicProcessor can change handling; committed or hijacked responses cannot be freely rewritten. Exact `http.ErrAbortHandler` is the exception: it bypasses framework logging/processing and re-panics to net/http to abort. Wrapped or same-text errors are not that sentinel.

Add these package-level declarations to the program above, omitting existing imports/main. No registration function call is needed; start through the CLI.

```go
type Broken struct{}

func (Broken) Validate() error {
    panic("unexpected validation bug")
}

// @Post("/broken")
func broken(v Broken) string { return "unreachable" }
```

```sh
curl -H 'Content-Type: application/json' -d '{}' http://localhost:9801/broken
# Default panic handling: 500: Internal Server Error
```

Expected invalid input should return an error, not panic. Define failure policy explicitly when validation depends on external services. See [Error Handling](/docs/errors) for panic configuration.

## Parsing, binding, validation and responses differ

| Stage | Example | Client result while uncommitted |
|---|---|---|
| Parsing | Empty JSON body, invalid Content-Type, bad form escape | 400, client-safe parse text |
| Binding | Numeric overflow, wrong JSON value type, array instead of required multi-parameter object | 400, `Bad Request`; details logged |
| Binding | Missing multi-parameter JSON member | Zero value, continue validation, no immediate abort |
| Validation | Validate returns non-nil error | 400, validation text verbatim; also logged |
| Panic | Validate panics | Default generic 500; configurable panic handling |
| Handler return | Handler returns `error` | Error text serialization, still 200 by default; not the Validate branch |

Validation does not change response ownership. Already written middleware responses cannot be arbitrarily replaced by validation errors. See [ResponseWriter Control](/docs/response-writer).

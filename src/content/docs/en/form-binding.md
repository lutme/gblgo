# Form & Query Binding

Start examples with `go run github.com/gblgo/gbl/cmd/gbl run` (`gbl run` after init). Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

Path, query, urlencoded forms and multipart text fields are text sources. GBL looks up exact parameter or struct field bind names, then converts values to their Go target types. See [JSON Binding](/docs/json-binding) for JSON decoding and [File Uploads](/docs/uploads) for file contents.

## Methods and media types select the source

| Request | Automatic binding sources |
|---|---|
| GET / HEAD / DELETE / OPTIONS | Path + query; no body reading/parsing or body Content-Type checks |
| POST / PUT / PATCH, urlencoded | Path + body form + query keys not owned by the body |
| POST / PUT / PATCH, empty Content-Type | Same as urlencoded, not “no body binding” |
| POST / PUT / PATCH, multipart | Path + text fields + query keys not owned by the body; files injected separately |
| POST / PUT / PATCH, JSON / `application/*+json` | Path + JSON; query excluded from automatic business binding |
| POST / PUT / PATCH, other valid media types | Path + query; body is not decoded as a form |

Unknown media types are not an automatic 415. Body methods retain the total body cap: known-length unknown-type bodies are not pre-read, while unknown lengths may be buffered and replayed. “No automatic body reading” on a non-body method does not prohibit manual `c.Body()` reads or make that body a bound form.

Only business/file parameters trigger automatic parameter parsing. Context injection does not parse forms by itself. See [Handlers](/docs/handlers) for overall signature requirements.

## Runnable example

```go
package main

import (
    "fmt"

    "github.com/gblgo/gbl"
)

type Filter struct {
    Id    int
    Name  string
    Tags  []string
    Limit *int
}

func main() {
    gbl.Run()
}

// @Get("/filter/:id")
func filter(q Filter) string {
    limit := "absent"
    if q.Limit != nil {
        limit = fmt.Sprint(*q.Limit)
    }
    return fmt.Sprintf("%d:%s tags=%v limit=%s", q.Id, q.Name, q.Tags, limit)
}

// @Post("/text")
func text(name string, tags []string) string {
    return fmt.Sprintf("%s tags=%v", name, tags)
}

// @Get("/pair")
func pair(pair [2]int) string {
    return fmt.Sprint(pair)
}

// @Get("/complex")
func complexValue(z complex128) string {
    return fmt.Sprint(z)
}
```

```sh
curl 'http://localhost:9801/filter/7?id=99&name=Ada&tags=go&tags=web&limit=0'
# 200: 7:Ada tags=[go web] limit=0
curl 'http://localhost:9801/filter/7?name=Ada'
# 200: 7:Ada tags=[] limit=absent
curl -d 'name=Ada&tags=go&tags=web' 'http://localhost:9801/text?name=query&tags=ignored'
# 200: Ada tags=[go web]
curl -H 'Content-Type:' -d 'name=Ada' http://localhost:9801/text
# 200: Ada tags=[]
curl 'http://localhost:9801/pair?pair=3&pair=4'
# 200: [3 4]
curl 'http://localhost:9801/pair?pair=3'
# 400: Bad Request
curl 'http://localhost:9801/complex?z=1%2B2i'
# 200: (1+2i)
```

Query/urlencoded decoding turns `+` into a space, so the plus sign in a complex number must be `%2B`. Path matching and escaping are handled by the router; see [Routing](/docs/routing).

## Exact bind names

### Ordinary parameters

`func(name string, tags []string)` reads `name` and `tags`, not `Name` or `TAGS`, and never guesses keys by type. Ordinary and file parameters need valid names; a parameter requiring a name is rejected during generation/startup if missing or `_`, and no `arg0` is invented. The CLI includes names in the generated route table, without runtime source reading or name recovery. Production builds support `-trimpath` and symbol/DWARF stripping. See [Handlers](/docs/handlers) for names and build requirements.

### Struct fields

| Field or tag | Bind name |
|---|---|
| `Name string` | `name` |
| `UserId int` | `userId` |
| `Id int` | `id`; only the first rune is lowercased |
| `Name string` tagged `json:"user_name"` | `user_name` |
| `json:",omitempty"` | Lower-first field name; options do not validate input |
| `json:"-"` | Ignore the entire field |
| `json:"-,"` | Field named `-` |
| Invalid explicit json tag name | Fall back to lower-first field name |

Ordinary exported fields bind by default: **no tag is required**. Optional `json` tags support custom bind names; `form`, `query`, `binding` and `validate` tags do not. `json:",string"` is not a form conversion switch: forms are already text, and its extra JSON-string requirement applies only during JSON decoding.

Ordinary unexported fields are excluded. Request keys receive normal URL decoding, not case folding or request-data case conversion.

### Anonymous fields and nested structs

Anonymous structs without explicit tag names promote exported fields. Explicitly named anonymous structs remain fields, but text binding still recurses into their leaves. Named nested structs also bind by leaf name, without outer parameter names, dotted prefixes or bracket paths.

```go
package main

import (
    "fmt"

    "github.com/gblgo/gbl"
)

type Address struct {
    City string
}

type Profile struct {
    Id      int
    Address *Address
}

func main() {
    gbl.Run()
}

// @Get("/profile/:id")
func profile(p Profile) string {
    return fmt.Sprintf("%d:%s", p.Id, p.Address.City)
}
```

```sh
curl 'http://localhost:9801/profile/7?city=Paris'
# 200: 7:Paris
curl 'http://localhost:9801/profile/7?address.city=Paris'
# 200: 7:
```

Same-named leaves in different named nested structs can read the same flat key; they do not automatically acquire separate namespaces. Use [JSON Binding](/docs/json-binding) for grouped objects, maps or containers of complex records.

Startup checks direct duplicate names, unresolved equal-depth anonymous-field conflicts and Unicode simple case-folding conflicts in every reachable struct. Shallower fields win, and a uniquely explicit tag can resolve certain equal-depth conflicts on one exact name. This does not make request lookup case-insensitive. Unexported anonymous value structs may promote exported fields, but unexported anonymous struct pointers that cannot be allocated are rejected.

## Path, body and query precedence

Same-named text values follow **path > body key > query key**.

- A path hit directly converts a scalar/byte slice or its pointer; structs match by leaf field name.
- When the body **contains a key**, automatic binding uses all body values for it, without appending same-named query values to slices/arrays.
- If the body does not contain the key, use all query values for that key.
- An empty body string still owns the key and does not fall back to query.
- File lookup is independent: neither text nor path can create FileHeaders.

Using the first example:

```sh
curl -d 'name=&tags=body' 'http://localhost:9801/text?name=query&tags=query'
# 200:  tags=[body]
curl -d 'name=Ada' 'http://localhost:9801/text?tags=go&tags=web'
# 200: Ada tags=[go web]
```

### Native form views differ from binding selection

After parsing, internal `Request.PostForm` retains all body text fields, while `Request.Form` orders same-named values body-first, query-last. **Automatic business binding** uses an independent selection containing only body values for body-owned keys. The full Form list does not imply that a slice parameter receives query values too.

Context observation APIs do not trigger body parsing:

| API | Semantics |
|---|---|
| `c.Query(name)` / `c.QueryValues(name)` | Query only; Values returns a copy; with no error channel, malformed pairs are skipped tolerantly |
| `c.FormValue(name)` | First body-first value of the parsed form; before parsing, only query is available |
| `c.PostFormValue(name)` | First parsed body value; empty string when unparsed or absent |

Automatic binding paths that actually parse query/forms still reject malformed pairs strictly. Tolerant `c.Query()` access does not itself return 400 or exempt those binding paths. JSON binding does not parse an unused malformed query; the global query parameter-count limit still applies. Use `c.Body()` for reads before terminal parsing: binding routes support bounded recording/replay. Do not pre-parse multipart yourself. See [Context](/docs/context).

## Text conversion table

No automatic trimming, JSON decoding of text, or calls to `UnmarshalText` / `UnmarshalJSON`. Named scalars convert by their underlying kind.

| Target type | When present | When absent |
|---|---|---|
| `string` | First value verbatim | `""` |
| `bool` | `strconv.ParseBool`: `1/0`, `t/f`, `T/F`, `true/false`, `TRUE/FALSE`, `True/False` | `false` |
| Signed integers | Decimal, overflow checked against bit width | 0 |
| Unsigned integers, `uintptr` | Decimal; negative values/overflow fail | 0 |
| `float32` / `float64` | `strconv.ParseFloat`, checked for target width | 0 |
| `complex64` / `complex128` | `strconv.ParseComplex`, such as `1+2i` | 0 |
| Scalar pointer | Allocate and convert; `p=0` differs from absence | nil |
| `[]byte` (byte slice) | Raw bytes of the first value, not base64 | Nil slice |
| Other supported slices | Convert each repeated value into one element, preserving order | Nil slice, length zero |
| Supported arrays | Present value count must exactly equal array length | Zero array |
| Struct / struct pointer | Recursively bind leaves | Zero fields; non-recursive struct pointers generally still allocate |
| Map, ordinary interface, complex container | Cannot fill directly from text | Missing body-method sources can leave zero values; non-body methods may reject at startup |

Slice/array elements must be fillable from one text value, such as scalars, scalar pointers or byte slices. Arbitrary `[]struct` or `[]map` is not supported. Outer collection pointers such as `*[]int` remain nil when the key is absent and allocate with the same collection rules when present. A path provides only one value and cannot manufacture repetitions for a non-byte slice/array.

Scalars convert only the first repeated value: `limit=1&limit=bad` gives scalar 1, but malformed syntax in the second pair, such as `%zz`, is still rejected. `tags=a,b` is one value, not automatic comma splitting; send `tags=a&tags=b` for two elements.

### Missing versus explicitly empty

| Request | `*int` parameter `limit` | `string` parameter `name` |
|---|---|---|
| No key | nil | `""` |
| `limit=0` / `name=` | Pointer to 0 | `""`, a present body/query value |
| `limit=` | Conversion failure, 400 | — |
| `limit=abc` | Conversion failure, 400 | — |

A pair without `=`, such as `name`, is equivalent to `name=`. Use `*string` to distinguish absence from an empty string, then decide whether empty is valid in business validation.

## Pointers, recursion and source capabilities

Non-recursive `*struct` values generally allocate even without input. Recursive pointers differ: allocation requires a reachable leaf source, and back-edges on the active binding branch remain nil. A lone self-describing struct can bind by field names alone, without bypassing field-name/type validation; the CLI still generates parameter-name metadata.

Automatic text binding has a 64-level pointer/struct-branch limit and a shared 4096-node construction budget. Startup also bounds pointer-tree expansion and anonymous-field candidates. Empty forms cannot construct unbounded recursive models.

| Impossible combination | Handling |
|---|---|
| Map, ordinary interface, unfillable container/leaf on GET / HEAD / DELETE / OPTIONS | Reject at startup; use POST/PUT/PATCH JSON |
| Same-named path segment colliding with a non-byte slice, array, map or similar parameter/struct leaf | Reject at startup even on POST |
| Outer path name corresponding to a struct | Do not decode the whole segment into the struct; bind fields individually |
| POST using a form that supplies an unsupported text target | Request-time binding failure; body-method registration permits JSON, not every media type |

Custom JSON decoding on structs such as `time.Time` does not become form text decoding. Bind a date string first and explicitly parse/validate it when using text sources.

## Strict syntax and error responses

Query and urlencoded forms split on `&` and use normal percent decoding. `+` means space; `%2B` means a literal plus.

- Unescaped `;` is not a valid separator. Use `%3B` for a literal semicolon.
- On binding paths that actually parse query/forms, invalid percent escapes such as `%` or `%zz` cause parse errors even for unselected or path-shadowed keys. JSON does not parse unused query input.
- Empty `&` segments are skipped. The parameter-segment limit is 10000, counting empty segments during the count check. Query count is checked before route dispatch; urlencoded bodies also have a parameter-count limit.
- Routes without automatic parameter parsing do not necessarily validate every query pair. The count boundary still applies, while `c.Query()` uses tolerant skipping.

| Failure | Uncommitted response |
|---|---|
| Malformed form/query syntax or body-method Content-Type | 400, client-safe parse error text |
| Numeric overflow, invalid bool/complex, wrong array count, unsupported field type | 400, `Bad Request`; details logged |
| Total body over its cap | 413, `Request Entity Too Large` |
| Internal read/storage failure | 500, `Internal Server Error` |
| `Validate` returns a non-nil error | 400, error text verbatim; handler does not run |

Binding does not perform required/tag validation. Use [Validatable](/docs/validation) for missing values, ranges, collection counts and cross-field rules. See [File Uploads](/docs/uploads) for size settings.

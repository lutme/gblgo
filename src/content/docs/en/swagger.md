# Swagger UI and OpenAPI

The CLI extracts routes and documentation annotations. At startup the adapter generates OpenAPI 3.0.3 from signatures and field tags. The binary includes Swagger UI scripts and styles. Rebuild or restart through the CLI after editing annotations.

## Add to your project

Use Go 1.27+ and [GBL CLI v0.2.1](/docs/cli). Run these commands beside your application’s `go.mod`. For a new project, [initialize the module](/docs/dependencies) first.

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/swagger@v0.2.0
```

Import `_ "github.com/gblgo/contrib/swagger"` in the entry package and enable `gbl.swagger.enabled`. Existing routes produce a spec without a separate generator or manual UI routes. Start with the configuration in the complete example and then add field and operation descriptions.

In an existing application merge the imports and routes into your entry package, keep one `gbl.Run()` and merge the settings under the existing `gbl` key in `application.yaml`.

## Six optional annotations

All six annotations follow the [route handler export rules](/docs/annotations). Use `getUser` in `main` or export it as `GetUser` in a subpackage. `@Hidden` hides the route from the documentation only. The CLI still registers and checks the handler. Parameter names such as `id` can stay lowercase. Export request and response fields for binding and documentation. Adding `doc` or `example` cannot expose a private field.

Put these line comments in the same block as the handler's `@Get`, `@Post` or other route. A route alone still generates basic documentation.

| Syntax | Effect |
| --- | --- |
| `@Operation("Find user")` | Set the operation summary |
| `@Description("Look up a user by number.")` | Set the full description |
| `@Tag("Users")` | Group operations by topic. Repeat for different groups |
| `@Param("id", "User number", "1001")` | Document an input by its actual name. The third quoted argument is optional |
| `@Response(200, "Found")` | Document a status. Repeat for different codes |
| `@Hidden` | Omit the operation from the document. The route stays accessible. Use [guards](/docs/security) for access control |

`@Response` changes documentation only. Without an explicit success code the inferred 200 remains. Declaring a 2xx response replaces the default success status. Set the actual HTTP status in the handler. Error descriptions do not inherit the successful response model.

## Field descriptions and examples

Use `doc:"User number" example:"1001"` directly on a field. Both tags are optional. No `json` tag is required. By default, `Id` binds from `id` on input and standard Go JSON encoding emits `Id` on output. Explicit `json` names still apply and `json:"-"` excludes a field. Separate input and output schemas reflect actual binding and serialization.

Numeric and boolean examples keep their types. Strings preserve leading zeros. Use valid JSON for arrays or objects, for example `example:"[1,2]"`. Tags apply to request, response and query structs. Use `@Param` to override a path, query, form or body field on one operation. For a single struct body, match the top-level input key. Omitting the third argument preserves the field example. Overrides leave shared types unchanged on other routes.

## Complete example

For a new service, save the code below as `main.go`. The [official example](https://github.com/gblgo/examples/tree/main/microservices/swagger) provides the same routes.

```go
package main

import (
	_ "github.com/gblgo/contrib/swagger"
	"github.com/gblgo/gbl"
)

type Quote struct {
	Sku      string `doc:"Product code" example:"tea"`
	Quantity int    `doc:"Quantity" example:"2"`
}

type User struct {
	Id       int64  `doc:"User number" example:"1001"`
	Username string `doc:"Username" example:"Alex"`
	Active   bool   `doc:"Active account" example:"true"`
}

// @Operation("Find a product")
// @Description("Find a product by number and locale.")
// @Tag("Products")
// @Param("id", "Product number", "42")
// @Param("locale", "Locale", "en")
// @Response(200, "Product found")
// @Get("/products/:id")
func product(id int64, locale string) map[string]any {
	return map[string]any{"id": id, "locale": locale}
}

// @Operation("Preview a quote")
// @Tag("Products")
// @Param("quantity", "Quantity for this quote")
// @Response(400, "Invalid request body")
// @Post("/quotes")
func quote(input Quote) map[string]any {
	return map[string]any{"sku": input.Sku, "quantity": input.Quantity}
}

// @Operation("Preview a user")
// @Tag("Users")
// @Post("/users/preview")
func preview(input User) User {
	return input
}

type UserPage struct {
	Items []User `doc:"Users on this page"`
	Total int64  `doc:"Total users" example:"1"`
}

// @Operation("List users")
// @Tag("Users")
// @Get("/users")
func listUsers() UserPage {
	return UserPage{Items: []User{{Id: 1001, Username: "Alex", Active: true}}, Total: 1}
}

// @Hidden
// @Get("/health")
func health() string { return "ok" }

func main() { gbl.Run() }
```

Enable the adapter in `application.yaml` in the same directory. Only `enabled` is required. The title and paths are optional. Choose distinct literal paths that do not conflict with existing routes.

```yaml
gbl:
  server:
    port: 9824
  swagger:
    enabled: true
    title: Shop API
    version: "1.0.0"
    path: /swagger
    document-path: /openapi.json
```

## Reserved routes

When Swagger is enabled, the adapter checks the full application paths after `@Group` expansion, before generating the document or opening the listener. This applies to every HTTP method and to routes marked `@Hidden`.

| Setting | Default reservation | Conflict | Allowed |
| --- | --- | --- | --- |
| `gbl.swagger.path` | `/swagger` and all descendants | `POST /swagger/health` | `/swagger-v2` |
| `gbl.swagger.document-path` | Exactly `/openapi.json` | `DELETE /openapi.json` | `/openapi.json/history` |

Both `:id` and `{id}` match a single segment. For example, `GET /{id}` could match `/swagger` and will prevent startup. A business prefix such as `/users/{id}` avoids the overlap.

Temporarily replace `@Get("/health")` in the example with `@Post("/swagger/health")` and restart to see the following error. Restore the original route afterwards.

```text
gbl: route [POST /swagger/health] conflicts with a reserved Swagger endpoint (gbl.swagger.path=/swagger)
```

The reservations follow the configuration. For example, setting `path` to `/docs/ui` and `document-path` to `/docs/spec.json` frees `/swagger` and `/openapi.json` for application routes. Setting `gbl.swagger.enabled: false` releases both reservations.

## Inspect and verify

[kin-openapi](https://github.com/getkin/kin-openapi) generates schemas from Go types, resolves local references and validates the OpenAPI 3.0.3 document before Boot serves Swagger UI. GBL maps route annotations, binding names, `doc` and `example` tags. A field without a JSON tag can appear as `id` in `UserInput` and `Id` in `User`. An operation's `@Param` override stays local to that operation. A malformed document aborts startup. On success the log reports path and schema counts.

Open `/openapi.json` in the [Swagger example](https://github.com/gblgo/examples/tree/main/microservices/swagger). The response for `GET /users` references `UserPage`, whose `Items.items` points to `#/components/schemas/User`. Compare it with `POST /users/preview`, which uses the same response model.

After saving the imports and configuration, tidy and verify the module, then start from the entry directory.

```bash
go mod tidy
go mod verify
gbl run .
```

Open [Swagger UI](http://127.0.0.1:9824/swagger). Select **Try it out** or send these requests from a second Bash terminal.

```bash
curl -fsS http://127.0.0.1:9824/openapi.json
curl -fsS "http://127.0.0.1:9824/products/42?locale=en"
curl -fsS -H "Content-Type: application/json" -d '{"sku":"tea","quantity":2}' http://127.0.0.1:9824/quotes
curl -fsS -H "Content-Type: application/json" -d '{"id":1001,"username":"Alex","active":true}' http://127.0.0.1:9824/users/preview
curl -fsS http://127.0.0.1:9824/health
```

- `GET /products/{id}` shows 42 as the path example and `en` as the example for `locale`.
- `POST /quotes` overrides the field description with “Quantity for this quote”, retains the field example 2 and lists both 200 and 400.
- `POST /users/preview` uses no `json` tags. Requests use `id`, `username` and `active`. Responses use `Id`, `Username` and `Active`.
- `GET /health` returns `ok` and stays out of the [OpenAPI JSON](http://127.0.0.1:9824/openapi.json).

When Swagger is enabled, unknown parameter names or invalid typed field examples cause startup errors. The CLI reports duplicate parameter names, repeated status codes and documentation annotations without HTTP routes.

## Protect the documentation

With [JWT and Casbin](/docs/security) enabled, JWT-protected operations advertise Bearer authentication. Access checks also apply to the page, assets and JSON document. To open the page before using **Authorize** in development, merge the following entries into the `exclude` list of each enabled guard. Preserve existing entries such as the login route.

```yaml
exclude:
  - /swagger
  - /swagger/swagger-ui.css
  - /swagger/swagger-ui-bundle.js
  - /openapi.json
```

Update these entries if you customize the paths. Keep the adapter disabled where the API inventory should remain private.

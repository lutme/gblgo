# Swagger UI and OpenAPI

The [product API example](https://github.com/gblgo/examples/tree/main/microservices/swagger) uses one adapter, `github.com/gblgo/contrib/swagger`. At startup it generates an OpenAPI 3.0.3 document from routes registered by the CLI. Swagger UI reads that document and lets you send requests. Scripts and styles are embedded in the executable for offline use.

## Declare the API

[Prepare the local CLI](/docs/examples). The relevant code in `examples/microservices/swagger/main.go` is below.

```go
package main

import (
	_ "github.com/gblgo/contrib/swagger"
	"github.com/gblgo/gbl"
)

type Quote struct {
	SKU      string `json:"sku"`
	Quantity int    `json:"quantity"`
}

// @Get("/products/:id")
func product(id int64, locale string) map[string]any {
	return map[string]any{"id": id, "locale": locale}
}

// @Post("/quotes")
func quote(input Quote) Quote { return input }

func main() { gbl.Run() }
```

Enable the adapter in `application.yaml` in the same directory.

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

Only `enabled: true` is required. The title defaults to the application name or `GBL API`. Use distinct literal paths for the page and document, avoiding conflicts with application routes.

## Explore the API

Run `gbl run .` and open [Swagger UI](http://127.0.0.1:9824/swagger) or the [OpenAPI JSON](http://127.0.0.1:9824/openapi.json).

1. Expand `GET /products/{id}` and select **Try it out**. Enter `id=42` and `locale=zh`, then click **Execute**. Expect `{"id":42,"locale":"zh"}`. The annotation's `:id` becomes a path parameter and `locale` is a query parameter.
2. Expand `POST /quotes` and send `{"sku":"tea","quantity":2}` as the JSON request body. The response echoes that data. The schema uses the Go JSON field tags.

You can also verify the endpoints in a second Bash terminal.

```bash
curl -fsS http://127.0.0.1:9824/openapi.json
curl -fsS "http://127.0.0.1:9824/products/42?locale=zh"
curl -fsS -H "Content-Type: application/json" -d '{"sku":"tea","quantity":2}' http://127.0.0.1:9824/quotes
```

The generator infers requests and responses from signatures. Document custom validation, dynamic status codes and bodies written directly to `http.ResponseWriter` separately. Run `gbl run .` or `gbl build .` again after changing routes or types.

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

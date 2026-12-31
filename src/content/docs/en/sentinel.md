# Sentinel rate limits and circuit breakers

Use inbound limits to control traffic to one process and outbound breakers to pause calls to a failing service. You can use either rule independently. Start with local rules and add [Nacos](/docs/nacos) for live updates.

## Add to your project

Use Go 1.27+ and [GBL CLI v0.2.1](/docs/cli). Run these commands beside your application’s `go.mod`. For a new project, [initialize the module](/docs/dependencies) first.

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/cloud-alibaba/sentinel@v0.2.0
```

Add `_ "github.com/gblgo/cloud-alibaba/sentinel"` and enable `gbl.cloud.sentinel.enabled`. Inbound limiting works on its own. For outbound circuit breaking also run `go get github.com/gblgo/cloud/client@v0.2.0` in the caller and configure the [HTTP client](/docs/microservices). Match `service` to the `@Client` name.

In an existing application merge the imports and routes into your entry package, keep one `gbl.Run()` and merge the settings under the existing `gbl` key in `application.yaml`.

## Limit one route

Save `main.go` and `application.yaml` in an application with the Sentinel module. This example uses the Go SDK in the application process and requires no dashboard.

```go
package main

import (
    _ "github.com/gblgo/cloud-alibaba/sentinel"
    "github.com/gblgo/gbl"
)

// @Get("/limited/{id}")
func limited(id int64) int64 { return id }

func main() { gbl.Run() }
```

```yaml
gbl:
  server:
    port: 9811
  cloud:
    sentinel:
      enabled: true
      inbound:
        - {method: GET, route: "/limited/{id}", qps: 1}
```

After saving the imports and configuration, tidy and verify the module, then start from the entry directory.

```bash
go mod tidy
go mod verify
gbl run .
```

Make the following requests in quick succession from a second terminal. Expect `200` for the first request and `429` for the excess request within the same one-second window. A rejected request skips the handler. Each replica counts independently.

```bash
curl -i http://127.0.0.1:9811/limited/101
curl -i http://127.0.0.1:9811/limited/102
```

To reproduce outbound circuit breaking locally, use the [two service entry points and YAML](/docs/microservices). Add the Sentinel dependency and blank import to `order-service`. Merge the next `sentinel` block into `gbl.cloud`. The provider already simulates slow calls and the caller handles timeouts and open circuits.

## Protect a downstream service

Stop the single-service demo. In the [governance example](https://github.com/gblgo/examples/tree/main/microservices/governance), `order-service` calls `user-service` through [`@Client`](/docs/microservices). This fragment matches the order service rules. Keep its existing `client` settings.

```yaml
gbl:
  cloud:
    sentinel:
      enabled: true
      inbound:
        - {method: GET, route: "/limited/{id}", qps: 1}
      outbound:
        - {service: user-service, errors: 2, window: 10s, open: 1s}
```

| Setting | Rule |
| --- | --- |
| `enabled` | Off by default. Components are selected at startup |
| `inbound[].method`, `route` | Unique uppercase HTTP method and exact registered template including any `@Group` prefix. `/limited/:id` and `/limited/{id}` have different rule keys |
| `inbound[].qps` | Positive integer limit per second |
| `outbound[].service` | One rule per client service name. Whitespace and slashes are invalid |
| `errors`, `window` | Positive error count threshold over the window. Also sets the minimum request count |
| `open` | Cooldown before one probe is allowed. Both `open` and `window` must be positive whole milliseconds |

Retries count as one logical call. Transport errors after an attempt, timeouts and final 5xx responses count as failures. Caller cancellation, pre-send validation errors and ordinary 4xx responses do not. An open breaker returns `client.ErrCircuitOpen` before sending. This fallback uses `users` and `User` from the order service.

```go
func lookupWithFallback(id int64) (*User, error) {
    u, err := users.GetUser(id)
    if errors.Is(err, client.ErrCircuitOpen) {
        return &User{Id: id, Degraded: true}, nil
    }
    return u, err
}
```

## Observe the breaker opening and recovering

In two terminals, run `gbl run .` in `user-service` and then `order-service`. Without a trace receiver, set `GBL_OBSERVABILITY_OTEL_ENABLED=false` in both terminals before startup. Run the following commands together.

```bash
curl -i http://127.0.0.1:9811/orders/0/user
curl -i http://127.0.0.1:9811/orders/0/user
curl -i http://127.0.0.1:9811/orders/44/user
sleep 2
curl -i http://127.0.0.1:9811/orders/45/user
```

User `0` delays for two seconds, beyond the order client's `300ms` timeout. Expect two `504` responses. During cooldown the third call returns the application's `200` fallback with `degraded` set to `true`. The final successful probe restores normal service. Use [Prometheus](/docs/prometheus) and `gbl_http_blocked_total` to distinguish blocked calls from downstream failures.

## Change rules and diagnose problems

Before enabling `gbl.cloud.nacos.config.enabled` locally in the order service, publish `order-governance.yaml` in group `GBL_DEMO`. Use the rules above with `qps` set to `10`. Later valid changes take effect live. Lists replace prior lists in full. Use `inbound: []` or `outbound: []` to clear rules. Invalid updates keep the previous version.

If you never see `429`, check the template, method and time between requests. If fallback never runs, verify the service name, that the failures fall in the same window and that the next call arrives before cooldown ends.
